// The guns as three.js objects, put together from the light meshes in
// render/gun_data.js (made by tools/bake_guns.cjs): body, bolt, magazine and
// whatever attachments are fitted. A gun lies along -z with the right
// hand's grip at the origin. Geometry is made once per part and shared.
//
// Guns.make(type, mods, material) -> { group, type, data, mag, bolt, shell,
//   anchors: { name: [x, y, z, rides] }, muzzle: [x, y, z] }
//   type, mods as in gameConfig.weapons / mods; material takes vertex
//   colours; `rides`: the anchor moves with the bolt (given from its rest).
const Guns = (() => {
    const cache = new Map();
    const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const colours = GUN_DATA.palette.map(h => new THREE.Color(h));

    function geometry(model, part) {
        const key = model + '/' + part;
        if (cache.has(key)) return cache.get(key);
        const d = GUN_DATA.guns[model].parts[part];
        if (!d) return null;
        const v = new Int16Array(bytes(d.v).buffer), a = bytes(d.a), n = d.n;
        const pos = new Float32Array(n * 3), nor = new Int8Array(n * 3), col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            for (let k = 0; k < 3; k++) { pos[i * 3 + k] = v[i * 3 + k] / 20000; nor[i * 3 + k] = (a[i * 4 + k] << 24) >> 24; }
            colours[a[i * 4 + 3]].toArray(col, i * 3);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(d.i).buffer), 1));
        cache.set(key, g);
        return g;
    }
    // A few plain shapes in one colour, for what trigger's guns do not have.
    function plain(key, colour, make) {
        if (!cache.has(key)) {
            const g = make(), n = g.attributes.position.count, c = new THREE.Color(colour), col = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) c.toArray(col, i * 3);
            g.setAttribute('color', new THREE.BufferAttribute(col, 3));
            cache.set(key, g);
        }
        return cache.get(key);
    }

    function make(type, mods, material) {
        const model = gameConfig.weapons[type].model, D = GUN_DATA.guns[model], A = D.anchors, M4 = mods || {};
        const group = new THREE.Group(), mesh = (g, parent = group) => { if (!g) return null; const m = new THREE.Mesh(g, material); parent.add(m); return m; };
        const part = (name, parent) => mesh(geometry(model, name), parent);
        part('body');
        let bolt = null;
        if (D.boltAt) { bolt = part('bolt'); bolt.position.fromArray(D.boltAt); }
        const long = M4.mag === 'extended', mag = part(long && D.parts.magExt ? 'magExt' : 'mag');
        // A pull loop under a quick magazine.
        if (mag && M4.mag === 'quick') {
            mag.geometry.computeBoundingBox();
            const b = mag.geometry.boundingBox;
            mesh(plain('loop', 0xff9a3a, () => new THREE.BoxGeometry(0.02, 0.016, 0.034)), mag).position.set(0, b.min.y - 0.004, (b.min.z + b.max.z) / 2);
        }
        let muzzle = D.muzzle.none;
        if (M4.muzzle === 'suppressor') {
            if (type === 'shotgun') {
                muzzle = [D.muzzle.none[0], D.muzzle.none[1], D.muzzle.none[2] - 0.17];
                mesh(plain('can', 0x4b4f58, () => new THREE.CylinderGeometry(0.024, 0.024, 0.18, 10).rotateX(Math.PI / 2))).position.set(muzzle[0], muzzle[1], muzzle[2] + 0.09);
            } else { part('supp'); muzzle = D.muzzle.supp; }
        } else if (M4.muzzle === 'compensator') { part('comp'); muzzle = D.muzzle.comp; }
        // The marksman rifle has a scope of its own, and a bigger one for the attachment;
        // the pistol takes a small sight on its slide; the others the marksman's, set on their rail.
        if (model === 'm700') part(M4.optic === 'scope' ? 'optic' : 'scope');
        else if (M4.optic === 'scope') {
            if (model === 'pistol') part('optic', bolt);
            else {
                const s = mesh(geometry('m700', 'scope')), at = A.mountOptic || A.sight, from = GUN_DATA.guns.m700.anchors.sight;
                s.scale.setScalar(0.72);
                s.position.set(0, at[1] + 0.03 - from[1] * 0.72, at[2] + (A.mountOptic ? 0 : -0.06) - from[2] * 0.72 - 0.05);
            }
        }
        if (M4.optic === 'laser') {
            const at = A.mountUnder || [0, muzzle[1] - 0.03, muzzle[2] * 0.6];
            mesh(plain('laser', 0x35363b, () => new THREE.BoxGeometry(0.022, 0.022, 0.055))).position.set(at[0], at[1] - 0.012, at[2]);
            mesh(plain('lens', 0xff3030, () => new THREE.BoxGeometry(0.012, 0.012, 0.006))).position.set(at[0], at[1] - 0.012, at[2] - 0.03);
        }
        let shell = null;
        if (D.parts.shell) { shell = part('shell'); shell.visible = false; }
        return { group, type, data: D, mag, bolt, shell, anchors: A, muzzle };
    }
    // A hand grenade about its middle, life size: a ribbed green egg, or a grey can with a white band.
    function grenade(kind, material) {
        const g = new THREE.Group(), add = (key, colour, geo, y) => { const m = new THREE.Mesh(plain('nade.' + key, colour, geo), material); m.position.y = y; g.add(m); };
        if (kind === 'smoke') {
            add('can', 0x8d959e, () => new THREE.CylinderGeometry(0.03, 0.03, 0.115, 10), 0);
            add('band', 0xf0f4f8, () => new THREE.CylinderGeometry(0.0315, 0.0315, 0.03, 10), 0.012);
        } else {
            add('egg', 0x5f7a3c, () => new THREE.IcosahedronGeometry(0.036, 1).scale(1, 1.25, 1), 0);
            add('belt', 0xd8b13c, () => new THREE.CylinderGeometry(0.0365, 0.0365, 0.01, 10), 0.012);
        }
        add('fuse', 0xb8bec6, () => new THREE.BoxGeometry(0.02, 0.03, 0.02), kind === 'smoke' ? 0.07 : 0.055);
        add('lever', 0xb8bec6, () => new THREE.BoxGeometry(0.012, 0.07, 0.008).translate(0, 0, 0.034), 0.02);
        return g;
    }

    return { make, grenade, style: type => GUN_DATA.guns[gameConfig.weapons[type].model].style, boltOnFire: type => GUN_DATA.guns[gameConfig.weapons[type].model].boltOnFire };
})();
