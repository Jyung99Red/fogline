// Grenades: thrown from the hand in an arc, bouncing off walls (and off
// crates when low), rolling to a stop, going off when the fuse runs out.
// A frag hurts everyone in the open round it but the thrower's team (the
// thrower less than enemies); smoke leaves a cloud that hides (see
// Perception). Each soldier has a few from the start (u.nades: { frag,
// smoke }); there are none on the floor. No DOM, no three.js.
//
// A guest of an online match runs `fly` on the same throws for drawing
// only; what they do when they go off comes from the host.
const Nades = (() => {
    const C = () => gameConfig.nades;
    const KINDS = ['frag', 'smoke'];

    // The kit for a mode: 'pvp' | 'zombie' | 'range'.
    const kit = mode => ({ frag: 0, smoke: 0, ...C().start[mode] });
    function give(u, extra) { for (const k of KINDS) if (extra[k]) u.nades[k] = Math.min(Math.max(u.nades[k], C().max[k]), u.nades[k] + extra[k]); }

    // Begin the throw of a `kind` to end up `dist` metres out along the aim (which may still turn until it leaves the hand).
    function start(w, u, kind, dist) {
        if (!KINDS.includes(kind) || !(u.nades[kind] > 0) || u.throwT > 0 || u.swapT > 0) return false;
        Weapons.stop(u.weapons[u.cur]);
        u.throwT = C().throwTime; u.throwKind = kind;
        u.throwD = M.clamp(Number.isFinite(dist) ? dist : C().range * 0.6, C().min, C().range);
        w.events.push({ t: 'throwing', id: u.id, kind });
        return true;
    }
    // One step of a throw under way.
    function stepArm(w, u, dt) {
        if (!(u.throwT > 0)) return;
        const N = C(), out = N.throwTime * (1 - N.release), before = u.throwT;
        u.throwT = Math.max(0, u.throwT - dt);
        if (before > out && u.throwT <= out && u.nades[u.throwKind] > 0) { u.nades[u.throwKind]--; release(w, u, u.throwKind, u.throwD); }
    }
    // The arc that first touches the ground `d` metres away: { vh (level speed), vy, t (flight time) }.
    function arc(d, y0 = 1.45) {
        const N = C(), t = Math.max(0.35, d / N.speed);
        return { vh: d / t, vy: (N.radius - y0) / t + N.gravity * t / 2, t, y0 };
    }
    // The arc that comes to rest `d` metres away on open ground, bounces and roll included.
    const arcs = new Map(); // (kept: the aiming line asks for one every frame)
    function arcTo(d, y0) {
        const key = Math.round(d * 25);
        if (arcs.has(key)) return arcs.get(key);
        d = key / 25;
        const rest = l => {
            const a = arc(l, y0), n = { x: 0, y: y0, vx: a.vh, vz: 0, vy: a.vy }, dt = 1 / 60;
            for (let t = 0; t < a.t + 2 && (n.vx > 0 || n.vy); t += dt) { n.x += n.vx * dt; n.vy -= C().gravity * dt; n.y += n.vy * dt; ground(n, C().radius, dt); }
            return n.x;
        };
        let lo = 0.2, hi = Math.max(0.3, d);
        for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (rest(mid) < d) lo = mid; else hi = mid; }
        const a = arc((lo + hi) / 2, y0);
        arcs.set(key, a);
        return a;
    }
    // A grenade leaving the hand of someone at (x, z), to come to rest `d` metres out along `aim`.
    function launch(map, x, z, aim, d) {
        const cx = Math.cos(aim), cz = Math.sin(aim), y = 1.45;
        // From in front of the hand, unless a wall is right there.
        const f = Math.min(0.45, Math.max(0, GameMap.raycast(map, x, z, cx, cz, 0.6, GameMap.sightBlock) - 0.15));
        const a = arcTo(d - f, y), n = { x: x + cx * f, z: z + cz * f, y, vx: cx * a.vh, vz: cz * a.vh, vy: a.vy };
        n.px = n.x; n.pz = n.z; n.py = n.y;
        return n;
    }
    // Where a throw would go, for the aiming line: fills `out` with [x, y, z] points up to where
    // it goes off (bounces and the last roll included) and returns that spot.
    function predict(map, x, z, aim, d, kind, out) {
        const n = launch(map, x, z, aim, M.clamp(d, C().min, C().range)), dt = 1 / 60;
        out.length = 0; out.push([n.x, n.y, n.z]);
        for (let t = 0, i = 0; t < C()[kind].fuse; t += dt, i++) { fly(map, n, dt); if (i % 3 === 2) out.push([n.x, n.y, n.z]); }
        return { x: n.x, z: n.z };
    }
    function release(w, u, kind, d) {
        const n = { id: w.nextId++, kind, owner: u.id, team: u.team, ...launch(w.map, u.x, u.z, u.aim, d), t: C()[kind].fuse };
        w.nades.push(n);
        w.events.push({ t: 'throw', id: u.id, n: { ...n } });
        return n;
    }

    // Move one grenade by dt. onBounce(speed) when it knocks against something.
    function fly(map, n, dt, onBounce) {
        const N = C(), M0 = gameConfig.map;
        n.px = n.x; n.pz = n.z; n.py = n.y;
        const sp = Math.hypot(n.vx, n.vz), y = n.y;
        const block = t => t === GameMap.WALL || (t === GameMap.COVER && y < M0.coverHeight + N.radius * 0.5);
        if (sp > 1e-3) {
            const dx = n.vx / sp, dz = n.vz / sp, move = sp * dt, hit = GameMap.raycast(map, n.x, n.z, dx, dz, move + N.radius, block);
            if (hit < move + N.radius) {
                const go = Math.max(0, hit - N.radius);
                n.x += dx * go; n.z += dz * go;
                const { nx, nz } = GameMap.hit, vn = n.vx * nx + n.vz * nz;
                if (vn < 0) { n.vx -= (1 + N.bounce) * vn * nx; n.vz -= (1 + N.bounce) * vn * nz; if (onBounce) onBounce(-vn); }
                n.vx *= 0.75; n.vz *= 0.75;
            } else { n.x += dx * move; n.z += dz * move; }
        }
        n.vy -= N.gravity * dt; n.y += n.vy * dt;
        ground(n, (GameMap.tileAt(map, n.x, n.z) === GameMap.COVER ? M0.coverHeight : 0) + N.radius, dt, onBounce);
    }
    // Bounce off, or roll to a stop on, a floor at height `floor`.
    function ground(n, floor, dt, onBounce) {
        const N = C();
        if (n.y > floor) return;
        n.y = floor;
        if (n.vy < -1.2) { if (onBounce) onBounce(-n.vy); n.vy *= -N.bounce; n.vx *= N.land; n.vz *= N.land; } else n.vy = 0;
        const s = Math.hypot(n.vx, n.vz), k = s > 0 ? Math.max(0, s - N.roll * dt) / s : 0;
        n.vx *= k; n.vz *= k;
    }

    function step(w, dt) {
        for (let i = w.nades.length - 1; i >= 0; i--) {
            const n = w.nades[i];
            fly(w.map, n, dt, v => { if (v > 1.5) w.events.push({ t: 'clink', x: n.x, z: n.z, v: Math.round(v * 10) / 10 }); });
            n.t -= dt;
            if (n.t > 0) continue;
            w.nades.splice(i, 1);
            const K = C()[n.kind];
            if (n.kind === 'smoke') {
                w.smokes.push({ id: n.id, x: n.x, z: n.z, t: 0 });
                w.events.push({ t: 'smoke', x: n.x, z: n.z, nid: n.id });
                Perception.noise(w, null, 'pop', 12, { x: n.x, z: n.z });
            } else Sim.explode(w, n.x, n.z, K.blastRadius, K.dmg, K.knock, n.owner, { weapon: 'frag', team: n.team, self: K.self, nid: n.id });
        }
        stepSmoke(w, dt);
    }
    function stepSmoke(w, dt) {
        for (let i = w.smokes.length - 1; i >= 0; i--) if ((w.smokes[i].t += dt) >= C().smoke.last) w.smokes.splice(i, 1);
    }

    return { KINDS, kit, give, start, stepArm, predict, fly, step, stepSmoke };
})();
