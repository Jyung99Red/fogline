// The arena: a square grid of 1 m tiles built from one quarter turned four
// times about the centre. Answers the questions the rest of the game asks
// of it: what blocks what, ray casts, circle collision, paths and flow
// fields. No DOM, no three.js.
const GameMap = (() => {
    const FLOOR = 0, WALL = 1, COVER = 2, BUSH = 3, INDOOR = 4;
    const CHARS = { '#': WALL, '=': COVER, '"': BUSH, ',': INDOOR, '.': FLOOR, S: FLOOR, L: FLOOR };
    const moveBlock = t => t === WALL || t === COVER;
    const shotBlock = moveBlock;
    const sightBlock = t => t === WALL;
    const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];

    function build(quadrant) {
        const q = quadrant.length, n = q * 2;
        const tiles = new Uint8Array(n * n);
        const spawns = [], loot = [];
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
                // Turn the cell about the centre until it lies in the top-left quarter.
                let cx = x + 0.5 - q, cy = y + 0.5 - q;
                while (!(cx < 0 && cy < 0)) { const t = cx; cx = -cy; cy = t; }
                const ch = (quadrant[Math.floor(cy + q)] || '')[Math.floor(cx + q)] || '#';
                tiles[y * n + x] = CHARS[ch] ?? FLOOR;
                if (ch === 'S') spawns.push({ x: x + 0.5, z: y + 0.5 });
                if (ch === 'L') loot.push({ x: x + 0.5, z: y + 0.5, tier: 0 });
            }
        }
        // Corners in the order top-left, top-right, bottom-right, bottom-left.
        spawns.sort((a, b) => Math.atan2(a.z - q, a.x - q) - Math.atan2(b.z - q, b.x - q));
        loot.push({ x: q, z: q, tier: 1 });
        const map = { n, tiles, spawns, loot, center: { x: q, z: q } };
        // Tiles next to a wall cost a little more to walk, so paths keep off walls.
        map.edgeCost = new Float32Array(n * n);
        map.walkCells = [];
        for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
            if (moveBlock(tiles[z * n + x])) continue;
            map.walkCells.push(z * n + x);
            for (let k = 0; k < 8; k++) if (moveBlock(at(map, x + DX[k], z + DZ[k]))) { map.edgeCost[z * n + x] = 0.6; break; }
        }
        return map;
    }

    const at = (map, ix, iz) => (ix < 0 || iz < 0 || ix >= map.n || iz >= map.n ? WALL : map.tiles[iz * map.n + ix]);
    const tileAt = (map, x, z) => at(map, Math.floor(x), Math.floor(z));
    const isBush = (map, x, z) => tileAt(map, x, z) === BUSH;
    const walkable = (map, ix, iz) => !moveBlock(at(map, ix, iz));

    // The last blocking hit of `raycast`: the cell and the face normal.
    const hit = { ix: 0, iz: 0, nx: 0, nz: 0 };
    // Distance along the unit vector (dx, dz) to the first tile `block`
    // accepts, or maxD if none comes first (grid DDA).
    function raycast(map, x0, z0, dx, dz, maxD, block) {
        let ix = Math.floor(x0), iz = Math.floor(z0);
        if (block(at(map, ix, iz))) { hit.ix = ix; hit.iz = iz; hit.nx = -dx; hit.nz = -dz; return 0; }
        const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
        const tdx = dx !== 0 ? Math.abs(1 / dx) : Infinity, tdz = dz !== 0 ? Math.abs(1 / dz) : Infinity;
        let tmx = dx !== 0 ? (dx > 0 ? ix + 1 - x0 : x0 - ix) * tdx : Infinity;
        let tmz = dz !== 0 ? (dz > 0 ? iz + 1 - z0 : z0 - iz) * tdz : Infinity;
        for (let guard = 0; guard < 400; guard++) {
            if (tmx < tmz) {
                const t = tmx; tmx += tdx; ix += sx;
                if (t > maxD) return maxD;
                if (block(at(map, ix, iz))) { hit.ix = ix; hit.iz = iz; hit.nx = -sx; hit.nz = 0; return t; }
            } else {
                const t = tmz; tmz += tdz; iz += sz;
                if (t > maxD) return maxD;
                if (block(at(map, ix, iz))) { hit.ix = ix; hit.iz = iz; hit.nx = 0; hit.nz = -sz; return t; }
            }
        }
        return maxD;
    }
    function clear(map, x0, z0, x1, z1, block) {
        const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
        if (d < 1e-6) return !block(tileAt(map, x0, z0));
        return raycast(map, x0, z0, dx / d, dz / d, d, block) >= d - 1e-6;
    }
    // A body of radius r could walk the straight line (three parallel rays).
    function lineWalkable(map, x0, z0, x1, z1, r) {
        const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz);
        if (d < 1e-6) return true;
        const px = -dz / d * r, pz = dx / d * r;
        return clear(map, x0, z0, x1, z1, moveBlock) &&
            clear(map, x0 + px, z0 + pz, x1 + px, z1 + pz, moveBlock) &&
            clear(map, x0 - px, z0 - pz, x1 - px, z1 - pz, moveBlock);
    }

    // Push a circle body {x, z, r, vx, vz} out of every blocking tile and
    // drop the part of its velocity that runs into them.
    function collide(map, u) {
        const r = u.r;
        for (let pass = 0; pass < 3; pass++) {
            let moved = false;
            const x0 = Math.floor(u.x - r), x1 = Math.floor(u.x + r), z0 = Math.floor(u.z - r), z1 = Math.floor(u.z + r);
            for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
                if (!moveBlock(at(map, ix, iz))) continue;
                const cx = M.clamp(u.x, ix, ix + 1), cz = M.clamp(u.z, iz, iz + 1);
                let nx = u.x - cx, nz = u.z - cz, d = Math.hypot(nx, nz);
                if (d >= r) continue;
                if (d < 1e-6) {
                    // The centre is inside the tile: leave by the nearest side.
                    const l = u.x - ix, rt = ix + 1 - u.x, t = u.z - iz, b = iz + 1 - u.z, m = Math.min(l, rt, t, b);
                    if (m === l) { nx = -1; nz = 0; } else if (m === rt) { nx = 1; nz = 0; } else if (m === t) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
                    d = -m;
                } else { nx /= d; nz /= d; }
                u.x += nx * (r - d); u.z += nz * (r - d);
                const vn = (u.vx || 0) * nx + (u.vz || 0) * nz;
                if (vn < 0 && u.vx !== undefined) { u.vx -= vn * nx; u.vz -= vn * nz; }
                moved = true;
            }
            if (!moved) break;
        }
    }

    function nearestWalkableCell(map, x, z) {
        const ix = Math.floor(x), iz = Math.floor(z);
        if (walkable(map, ix, iz)) return { ix, iz };
        for (let rad = 1; rad < 6; rad++) {
            let best = null, bd = Infinity;
            for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad || !walkable(map, ix + dx, iz + dz)) continue;
                const d = M.dist2(x, z, ix + dx + 0.5, iz + dz + 0.5);
                if (d < bd) { bd = d; best = { ix: ix + dx, iz: iz + dz }; }
            }
            if (best) return best;
        }
        return null;
    }
    function randomWalkable(map, rng) {
        const i = map.walkCells[Math.floor(rng.next() * map.walkCells.length)];
        return { x: (i % map.n) + 0.5, z: Math.floor(i / map.n) + 0.5 };
    }

    // Binary min-heap of cell indices keyed by cost, duplicates allowed.
    function heap() {
        const ids = [], keys = [];
        return {
            get size() { return ids.length; },
            push(id, key) {
                let i = ids.length; ids.push(id); keys.push(key);
                while (i > 0) {
                    const p = (i - 1) >> 1; if (keys[p] <= key) break;
                    ids[i] = ids[p]; keys[i] = keys[p]; i = p;
                }
                ids[i] = id; keys[i] = key;
            },
            pop() {
                const top = ids[0], topKey = keys[0], lastId = ids.pop(), lastKey = keys.pop();
                if (ids.length) {
                    let i = 0; const len = ids.length;
                    for (;;) {
                        let c = 2 * i + 1; if (c >= len) break;
                        if (c + 1 < len && keys[c + 1] < keys[c]) c++;
                        if (keys[c] >= lastKey) break;
                        ids[i] = ids[c]; keys[i] = keys[c]; i = c;
                    }
                    ids[i] = lastId; keys[i] = lastKey;
                }
                this.key = topKey; return top;
            },
            key: 0
        };
    }
    // Visit the walkable neighbours of a cell, never cutting a corner.
    function neighbours(map, i, fn) {
        const n = map.n, cx = i % n, cz = (i / n) | 0;
        for (let k = 0; k < 8; k++) {
            const dx = DX[k], dz = DZ[k], nx = cx + dx, nz = cz + dz;
            if (!walkable(map, nx, nz)) continue;
            if (dx && dz && (!walkable(map, cx + dx, cz) || !walkable(map, cx, cz + dz))) continue;
            fn(nz * n + nx, dx && dz ? 1.4142 : 1, dx, dz);
        }
    }

    // A* from one point to another; smoothed waypoints, or null.
    function findPath(map, sx, sz, tx, tz) {
        const n = map.n, s = nearestWalkableCell(map, sx, sz), t = nearestWalkableCell(map, tx, tz);
        if (!s || !t) return null;
        const start = s.iz * n + s.ix, goal = t.iz * n + t.ix;
        const exact = Math.floor(tx) === t.ix && Math.floor(tz) === t.iz;
        const end = exact ? { x: tx, z: tz } : { x: t.ix + 0.5, z: t.iz + 0.5 };
        if (start === goal) return [end];
        const g = map._g || (map._g = new Float32Array(n * n)), from = map._from || (map._from = new Int32Array(n * n));
        const closed = map._closed || (map._closed = new Uint8Array(n * n));
        g.fill(Infinity); closed.fill(0);
        const h = i => { const dx = Math.abs((i % n) - t.ix), dz = Math.abs(((i / n) | 0) - t.iz); return dx + dz - 0.5858 * Math.min(dx, dz); };
        const open = heap(); g[start] = 0; open.push(start, h(start));
        let found = false, guard = 0;
        while (open.size && guard++ < 6000) {
            const cur = open.pop();
            if (cur === goal) { found = true; break; }
            if (closed[cur]) continue; closed[cur] = 1;
            neighbours(map, cur, (ni, cost) => {
                if (closed[ni]) return;
                const ng = g[cur] + cost + map.edgeCost[ni];
                if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; open.push(ni, ng + h(ni)); }
            });
        }
        if (!found) return null;
        const pts = [];
        for (let i = goal; i !== start; i = from[i]) pts.push({ x: (i % n) + 0.5, z: ((i / n) | 0) + 0.5 });
        pts.reverse(); pts[pts.length - 1] = end;
        // Skip waypoints a body can walk straight past.
        const out = []; let cx = sx, cz = sz, i = 0;
        while (i < pts.length) {
            let j = Math.min(pts.length - 1, i + 14);
            while (j > i && !lineWalkable(map, cx, cz, pts[j].x, pts[j].z, 0.45)) j--;
            out.push(pts[j]); cx = pts[j].x; cz = pts[j].z; i = j + 1;
        }
        return out;
    }

    // Walking distance from every cell to the nearest source (Dijkstra).
    function flowField(map, sources, out) {
        const n = map.n, d = out || new Float32Array(n * n);
        d.fill(Infinity);
        const open = heap();
        for (const p of sources) {
            const c = nearestWalkableCell(map, p.x, p.z);
            if (c) { const i = c.iz * n + c.ix; d[i] = 0; open.push(i, 0); }
        }
        while (open.size) {
            const cur = open.pop(), base = open.key;
            if (base > d[cur]) continue;
            neighbours(map, cur, (ni, cost) => {
                const nd = base + cost + map.edgeCost[ni] * 0.5;
                // Push the stored (float32) value, so the check on pop matches exactly.
                if (nd < d[ni]) { d[ni] = nd; open.push(ni, d[ni]); }
            });
        }
        return d;
    }
    // Unit direction downhill on a flow field from (x, z), or null.
    function flowDir(map, d, x, z) {
        const n = map.n, i = Math.floor(z) * n + Math.floor(x);
        let best = d[i], bi = -1;
        if (!(best < Infinity)) best = Infinity;
        neighbours(map, i, ni => { if (d[ni] < best) { best = d[ni]; bi = ni; } });
        if (bi < 0) return null;
        const tx = (bi % n) + 0.5 - x, tz = ((bi / n) | 0) + 0.5 - z, l = Math.hypot(tx, tz) || 1;
        return { x: tx / l, z: tz / l };
    }

    return {
        FLOOR, WALL, COVER, BUSH, INDOOR, moveBlock, shotBlock, sightBlock, hit,
        build, at, tileAt, isBush, walkable, raycast, clear, lineWalkable, collide,
        nearestWalkableCell, randomWalkable, findPath, flowField, flowDir
    };
})();
