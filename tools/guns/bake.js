// Turns the detailed gun models (guns.js, attachments.js; from the user's
// game "trigger") into the light meshes the game loads, render/gun_data.js.
// Runs in the page tools/guns/bake.html, driven by tools/bake_guns.cjs.
//
// Each gun is split into the parts that move or can be fitted: body, bolt
// (or slide, or pump), mag, magExt, supp, comp, optic, and for the shotgun
// a shell. A part's points are pulled together on a grid of `cell` metres
// (small steps and grooves vanish), what is left gets fresh normals and a
// colour per point, packed as base64.
const Bake = (() => {
    const GUNS = {
        pistol: { base: { muzzle: 'none', optic: 'iron', mag: 'std' }, full: { muzzle: 'supp', optic: 'rmr', mag: 'ext' }, comp: 'comp' },
        mp5: { base: { muzzle: 'none', optic: 'iron', under: 'none', mag: 'std', stock: 'a2' }, full: { muzzle: 'supp', mag: 'ext' }, comp: 'hider' },
        m4a1: { base: { muzzle: 'a2', optic: 'iron', under: 'none', mag: 'std' }, full: { muzzle: 'supp', mag: 'ext' }, comp: 'brake' },
        akm: { base: { muzzle: 'slant', optic: 'iron', mag: 'std', stock: 'wood' }, full: { muzzle: 'supp', mag: 'ext' }, comp: 'brake' },
        shotgun: { base: { muzzle: 'none', optic: 'ghost', mag: 'std' }, full: { muzzle: 'choke', mag: 'ext' }, comp: 'choke' },
        m700: { base: { muzzle: 'brake', optic: 'scope3', mag: 'std' }, full: { muzzle: 'supp', optic: 'scope6', mag: 'ext' }, comp: 'brake' }
    };
    const palette = [], colour = hex => { let i = palette.indexOf(hex); if (i < 0) i = palette.push(hex) - 1; return i; };

    // The triangles under `root` (not going into `skip` names), as [x, y, z] x 3 and a colour each, relative to `origin`.
    function collect(root, skip, origin) {
        const tris = [], v = new THREE.Vector3();
        const walk = o => {
            if (o !== root && skip.includes(o.name)) return;
            if (o.isMesh && !o.material.transparent) {
                const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, c = colour(o.material.color.getHex());
                for (let i = 0; i < n; i += 3) {
                    const t = [];
                    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld).sub(origin); t.push([v.x, v.y, v.z]); }
                    tris.push([t, c]);
                }
            }
            for (const ch of o.children) walk(ch);
        };
        walk(root);
        return tris;
    }
    // Points on one grid cell become one (their mean); triangles that collapse or double up go.
    function simplify(tris, cell) {
        const cells = new Map(), id = p => {
            const k = p.map(x => Math.round(x / cell)).join();
            let c = cells.get(k);
            if (!c) cells.set(k, c = { i: cells.size, n: 0, s: [0, 0, 0] });
            c.n++; for (let a = 0; a < 3; a++) c.s[a] += p[a];
            return c;
        };
        const seen = new Set(), out = [];
        for (const [t, c] of tris) {
            const q = t.map(id);
            if (q[0] === q[1] || q[1] === q[2] || q[0] === q[2]) continue;
            // The same corners in the same turning sense: a double.
            const m = q.map(x => x.i), lo = m.indexOf(Math.min(...m)), key = [m[lo], m[(lo + 1) % 3], m[(lo + 2) % 3]].join();
            if (seen.has(key)) continue;
            seen.add(key); out.push([q, c]);
        }
        return out.map(([q, c]) => [q.map(x => x.s.map(s => s / x.n)), c]);
    }
    const b64 = arr => { const u = new Uint8Array(arr.buffer); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
    // { n (points), v: int16 x 3 (1/20 mm), a: int8 x 3 normal + uint8 colour, i: uint16 }
    function pack(tris) {
        const pos = new Float32Array(tris.length * 9);
        tris.forEach(([t], i) => t.forEach((p, k) => pos.set(p, i * 9 + k * 3)));
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        Procgen.creaseNormals(g, 42);
        const nor = g.attributes.normal.array, map = new Map(), V = [], A = [], I = [];
        for (let i = 0; i < pos.length / 3; i++) {
            const p = [0, 1, 2].map(k => Math.round(pos[i * 3 + k] * 20000)), n = [0, 1, 2].map(k => Math.round(nor[i * 3 + k] * 100)), c = tris[Math.floor(i / 3)][1];
            const key = [...p, ...n, c].join();
            let j = map.get(key);
            if (j === undefined) { j = map.size; map.set(key, j); V.push(...p); A.push(...n.map(x => x & 255), c); }
            I.push(j);
        }
        return { n: map.size, v: b64(new Int16Array(V)), a: b64(new Uint8Array(A)), i: b64(new Uint16Array(I)) };
    }

    const r4 = x => Math.round(x * 1e4) / 1e4, vec = v => [r4(v.x), r4(v.y), r4(v.z)];
    const MOVING = ['mag', 'boltPart', 'shellItem', 'muzzleDevice'];
    function gun(kind, cell) {
        const G = GUNS[kind], make = parts => { const g = Guns.make(kind, parts); g.updateMatrixWorld(true); return g; };
        const base = make(G.base), full = make({ ...G.base, ...G.full }), comp = make({ ...G.base, muzzle: G.comp });
        const at = (g, n) => { const o = g.getObjectByName(n); return o ? o.getWorldPosition(new THREE.Vector3()) : null; };
        const zero = new THREE.Vector3(), parts = {}, stats = {};
        const add = (name, g, obj, skip, origin = zero) => {
            const o = obj && (obj === g ? g : g.getObjectByName(obj));
            if (!o) return;
            const raw = collect(o, skip, origin), t = simplify(raw, cell);
            if (!t.length) return;
            parts[name] = pack(t); stats[name] = [raw.length, t.length, parts[name].n];
        };
        // A marksman rifle's own scope is a part of its own (a bigger one replaces it).
        const own = kind === 'm700' ? ['optic'] : [];
        add('body', base, base, [...MOVING, ...own]);
        const bolt = base.getObjectByName('boltPart');
        if (bolt) add('bolt', base, 'boltPart', [], at(base, 'boltPart'));
        add('mag', base, 'mag', []); add('magExt', full, 'mag', []);
        add('supp', full, 'muzzleDevice', []); add('comp', comp, 'muzzleDevice', []);
        if (own.length) add('scope', base, 'optic', []);
        if (own.length || kind === 'pistol') add('optic', full, 'optic', [], kind === 'pistol' ? at(full, 'boltPart') : zero);
        if (base.getObjectByName('shellItem')) add('shell', base, 'shellItem', [], at(base, 'shellItem'));
        const anchors = {};
        // An anchor on a moving part is given with the part it rides on: [x, y, z, 1].
        for (const n of ['gripR', 'gripL', 'magwell', 'bolt', 'eject', 'sight', 'port', 'release', 'mountMuzzle', 'mountOptic', 'mountUnder']) {
            const p = at(base, n);
            if (!p) continue;
            let o = base.getObjectByName(n), rides = false;
            while ((o = o.parent)) if (o.name === 'boltPart') rides = true;
            anchors[n] = rides ? [...vec(p.sub(at(base, 'boltPart'))), 1] : vec(p);
        }
        // Where the bore ends: bare, suppressed, compensated.
        const muzzle = { none: vec(kind === 'm700' ? at(base, 'mountMuzzle') : at(base, 'muzzle')), supp: vec(at(full, 'muzzle')), comp: vec(at(comp, 'muzzle')) };
        const u = base.userData, bu = bolt ? bolt.userData : {};
        return {
            data: { parts, anchors, muzzle, style: strip(u.style || {}), hip: u.hip, hipRot: u.hipRot, adsDist: r4(u.adsDist), boltAt: bolt ? vec(at(base, 'boltPart')) : null,
                travel: bu.travel || 0, lift: bu.lift || 0, liftPart: bu.liftPart || 0, boltOnFire: !!u.boltOnFire, manualEject: !!u.manualEject, caseColor: u.caseColor || 0, caseScale: u.caseScale || 1 },
            stats
        };
    }
    // The modelled first-person hands are not used here.
    const strip = ({ hands, ...style }) => style;
    function all(cells) {
        const guns = {}, stats = {};
        for (const k in GUNS) { const r = gun(k, cells[k] || cells.all); guns[k] = r.data; stats[k] = r.stats; }
        return { data: { palette, guns }, stats };
    }
    return { all };
})();
