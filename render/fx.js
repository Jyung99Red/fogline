// Effects: voxel particles (blood, gibs, shells, sparks, dust, smoke),
// floor decals, bullet tracers, muzzle flashes and their lights, noise
// ripples and shock rings; grenades in flight and clouds of smoke. Pools of
// instanced meshes, no per-shot objects.
const Fx = (() => {
    const C = () => gameConfig;
    let scene = null, map = null;
    let lit, glow, decals, tracers;
    const flashes = [], lights = [], ripples = [], shocks = [];
    // Your own footsteps: an edge as far out as they carry, and waves running out to it.
    const self = { edge: null, waves: [], r: 0, target: 0, alpha: 0, t: 0 };
    let flashI = 0, rippleI = 0, shockI = 0;
    // Bullets drawn from a muzzle the camera sees (first person): id -> start offset.
    const tagged = new Map();
    // Grenades on the ground or in the air: id -> { m, ring, spin }; smoke: id -> its puffs, drawn by one mesh.
    const thrown = new Map(), clouds = new Map();
    let nadeMat = null, puffs = null;
    const X = new THREE.Vector3(1, 0, 0), dir3 = new THREE.Vector3();
    const dummy = new THREE.Object3D(), col = new THREE.Color();
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pick = list => list[Math.floor(Math.random() * list.length)];

    function canvasTex(size, draw) {
        const c = document.createElement('canvas'); c.width = c.height = size;
        draw(c.getContext('2d'), size);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        return t;
    }
    function pool(mat, cap) {
        const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.setColorAt(0, col.set(0xffffff));
        mesh.count = 0; mesh.frustumCulled = false;
        scene.add(mesh);
        return { mesh, list: [], cap };
    }

    function init(s) {
        scene = s;
        lit = pool(VisShader.lambert({}), 1600);
        glow = pool(new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), 900);

        const splat = canvasTex(128, (g, S) => {
            g.fillStyle = '#fff';
            const blob = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
            blob(S / 2, S / 2, S * 0.26);
            for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28, d = S * rnd(0.16, 0.3); blob(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * rnd(0.05, 0.12)); }
            for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28, d = S * rnd(0.3, 0.46); blob(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * rnd(0.015, 0.04)); }
        });
        const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
        const dmesh = new THREE.InstancedMesh(pg, VisShader.lambert({ map: splat, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), C().feel.decalCap);
        dmesh.setColorAt(0, col.set(0xffffff)); dmesh.count = 0; dmesh.frustumCulled = false; dmesh.renderOrder = 1;
        scene.add(dmesh);
        decals = { mesh: dmesh, next: 0, count: 0, grow: [] };

        const tmesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), 600);
        tmesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tmesh.setColorAt(0, col.set(0xffffff)); tmesh.count = 0; tmesh.frustumCulled = false;
        scene.add(tmesh);
        tracers = tmesh;

        const star = canvasTex(128, (g, S) => {
            const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
            gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
            g.fillStyle = gr; g.beginPath();
            for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? S * 0.16 : S * 0.5; g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); }
            g.fill();
        });
        const fg = new THREE.PlaneGeometry(1, 1); fg.rotateX(-Math.PI / 2);
        // Each flash is two crossed planes, so it shows from above and from eye level.
        const fv = new THREE.PlaneGeometry(1, 1);
        for (let i = 0; i < 12; i++) {
            const mat = new THREE.MeshBasicMaterial({ map: star, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
            const m = new THREE.Mesh(fg, mat);
            m.add(new THREE.Mesh(fv, mat));
            m.visible = false; scene.add(m); flashes.push({ m, t: 0 });
        }
        for (let i = 0; i < 4; i++) {
            const l = new THREE.PointLight(0xffb060, 0, 9, 2);
            scene.add(l); lights.push({ l, t: 0, life: 1, base: 0 });
        }
        const rg = new THREE.RingGeometry(0.92, 1, 48); rg.rotateX(-Math.PI / 2);
        for (let i = 0; i < 40; i++) {
            const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
            m.visible = false; m.renderOrder = 5; scene.add(m); ripples.push({ m, t: 0, life: 1, size: 1 });
        }
        const ringMat = () => new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const eg = new THREE.RingGeometry(0.985, 1, 96); eg.rotateX(-Math.PI / 2);
        self.edge = new THREE.Mesh(eg, ringMat()); self.edge.visible = false; self.edge.renderOrder = 4; scene.add(self.edge);
        const wg = new THREE.RingGeometry(0.955, 1, 96); wg.rotateX(-Math.PI / 2);
        for (let i = 0; i < 6; i++) {
            const m = new THREE.Mesh(wg, ringMat()); m.visible = false; m.renderOrder = 4; scene.add(m);
            self.waves.push({ m, t: 1e9, r: 0 });
        }
        nadeMat = VisShader.lambert({ vertexColors: true, emissive: 0x202020 });
        // Smoke stays pale even where it stops your sight.
        puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), VisShader.lambert({ color: 0xc9d0d8, transparent: true, opacity: 0.62, depthWrite: false }, 0.7), 360);
        puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); puffs.setColorAt(0, col.set(0xffffff)); puffs.count = 0; puffs.frustumCulled = false; puffs.renderOrder = 3;
        scene.add(puffs);
        const sg = new THREE.RingGeometry(0.88, 1, 48); sg.rotateX(-Math.PI / 2);
        for (let i = 0; i < 6; i++) {
            const m = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
            m.visible = false; scene.add(m); shocks.push({ m, t: 0, life: 0.4, size: 3, color: 0xffa040 });
        }
    }
    function reset(newMap) {
        map = newMap;
        for (const v of thrown.values()) scene.remove(v.g);
        thrown.clear(); clouds.clear(); puffs.count = 0;
        lit.list.length = 0; glow.list.length = 0;
        decals.next = 0; decals.count = 0; decals.mesh.count = 0; decals.grow.length = 0;
        for (const f of flashes) f.m.visible = false;
        for (const r of ripples) r.m.visible = false;
        for (const s of shocks) s.m.visible = false;
        for (const l of lights) { l.t = 0; l.l.intensity = 0; }
        selfRing(0, 0, null, 0);
    }

    // Per frame: the ring round the local player showing how far their footsteps carry
    // (`range` metres; 0 = silent; null = none: dead, first person, watching someone else).
    // It is re-measured every `every` seconds, and each time waves run out to it.
    function selfRing(x, z, range, dt) {
        const R = C().hearing.selfRing, S = self;
        if (!(range >= 0)) {
            S.edge.visible = false; for (const w of S.waves) { w.t = 1e9; w.m.visible = false; }
            S.r = S.target = S.alpha = S.t = 0;
            return;
        }
        S.t -= dt;
        if (S.t <= 0) {
            S.t = R.every;
            S.target = range;
            if (range > 0) {
                let n = 0;
                for (const w of S.waves) {
                    if (n >= R.waves) break;
                    if (w.t < R.grow) continue; // still running
                    w.t = -n * R.gap; w.r = range; n++;
                }
            }
        }
        const k = 1 - Math.exp(-R.ease * dt);
        if (S.target > 0) S.r += (S.target - S.r) * (S.r > 0.1 ? k : 1);
        S.alpha += ((S.target > 0 ? 1 : 0) - S.alpha) * k;
        S.edge.visible = S.alpha > 0.02 && S.r > 0.3;
        S.edge.position.set(x, 0.05, z); S.edge.scale.set(S.r, 1, S.r);
        S.edge.material.opacity = 0.3 * S.alpha;
        for (const w of S.waves) {
            w.t += dt;
            const p = w.t / R.grow;
            w.m.visible = p >= 0 && p < 1;
            if (!w.m.visible) continue;
            const r = w.r * (0.1 + 0.9 * (1 - (1 - p) * (1 - p)));
            w.m.position.set(x, 0.05, z); w.m.scale.set(r, 1, r);
            w.m.material.opacity = 0.42 * (1 - p) * Math.min(1, p * 6);
        }
    }

    // ---- particles ----
    function emit(p, o) {
        const q = {
            x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, size: o.size || 0.08,
            life: o.life || 1, max: o.life || 1, color: o.color ?? 0xffffff, grav: o.grav ?? 16, drag: o.drag ?? 0.4,
            bounce: o.bounce ?? 0.3, rx: Math.random() * 6, ry: Math.random() * 6, w: o.spin ?? rnd(-14, 14),
            rest: false, decal: o.decal || 0, decalSize: o.decalSize || 0.3, streak: !!o.streak, sx: o.sx || 1, sy: o.sy || 1, sz: o.sz || 1, fade: o.fade ?? true
        };
        if (p.list.length >= p.cap) p.list[Math.floor(Math.random() * p.list.length)] = q; else p.list.push(q);
    }
    function stepPool(p, dt, additive) {
        const list = p.list, H = C().map.wallHeight;
        for (let i = list.length - 1; i >= 0; i--) {
            const q = list[i];
            q.life -= dt;
            if (q.life <= 0) { list[i] = list[list.length - 1]; list.pop(); continue; }
            if (q.rest) continue;
            q.vy -= q.grav * dt;
            const dr = Math.exp(-q.drag * dt); q.vx *= dr; q.vz *= dr; if (q.grav < 0.5) q.vy *= dr;
            const nx = q.x + q.vx * dt, nz = q.z + q.vz * dt;
            const t = map ? GameMap.tileAt(map, nx, nz) : 0;
            if (map && GameMap.moveBlock(t) && q.y < (t === GameMap.WALL ? H : C().map.coverHeight)) {
                if (GameMap.moveBlock(GameMap.tileAt(map, nx, q.z))) q.vx = -q.vx * 0.3; else q.x = nx;
                if (GameMap.moveBlock(GameMap.tileAt(map, q.x, nz))) q.vz = -q.vz * 0.3; else q.z = nz;
            } else { q.x = nx; q.z = nz; }
            q.y += q.vy * dt;
            const floor = q.size * 0.5;
            if (q.y < floor) {
                q.y = floor;
                if (q.vy < 0) {
                    if (q.decal && !q.decalDone) { q.decalDone = true; decal(q.x, q.z, q.decalSize * rnd(0.7, 1.3), q.decal); }
                    q.vy = -q.vy * q.bounce; q.vx *= 0.5; q.vz *= 0.5; q.w *= 0.5;
                    if (Math.abs(q.vy) < 0.7) { q.rest = true; q.vy = 0; q.rx = Math.round(q.rx / 1.5708) * 1.5708; }
                }
            }
            q.rx += q.w * dt; q.ry += q.w * 0.6 * dt;
        }
        const mesh = p.mesh;
        for (let i = 0; i < list.length; i++) {
            const q = list[i], f = q.life / q.max, k = f < 0.3 ? f / 0.3 : 1, s = q.size * (q.fade ? k : 1);
            dummy.position.set(q.x, q.y, q.z);
            if (q.streak) {
                const hs = Math.hypot(q.vx, q.vz);
                dummy.rotation.set(0, -Math.atan2(q.vz, q.vx), Math.atan2(q.vy, hs));
                dummy.scale.set(s + Math.hypot(hs, q.vy) * 0.025, s * 0.35, s * 0.35);
            } else {
                dummy.rotation.set(q.rx, q.ry, 0);
                dummy.scale.set(s * q.sx, s * q.sy, s * q.sz);
            }
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
            col.setHex(q.color);
            if (additive) col.multiplyScalar(Math.min(1, f * 2));
            mesh.setColorAt(i, col);
        }
        mesh.count = list.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // ---- decals ----
    function decal(x, z, size, hex, rot, stretch = 1, grow = 0) {
        const d = decals, i = d.next, cap = C().feel.decalCap;
        d.next = (i + 1) % cap; d.count = Math.min(cap, d.count + 1);
        const r = rot ?? Math.random() * 6.28;
        setDecal(i, x, z, grow ? size * 0.15 : size, r, stretch);
        d.mesh.setColorAt(i, col.setHex(hex));
        d.mesh.count = d.count;
        d.mesh.instanceColor.needsUpdate = true;
        if (grow) d.grow.push({ i, x, z, r, stretch, from: size * 0.15, to: size, t: 0, dur: grow });
    }
    function setDecal(i, x, z, size, r, stretch) {
        dummy.position.set(x, 0.012 + (i % 64) * 0.0003, z); dummy.rotation.set(0, r, 0); dummy.scale.set(size * stretch, 1, size);
        dummy.updateMatrix();
        decals.mesh.setMatrixAt(i, dummy.matrix);
        decals.mesh.instanceMatrix.needsUpdate = true;
    }

    // ---- light flashes ----
    function light(x, y, z, color, intensity, dist, life) {
        let best = lights[0];
        for (const l of lights) if (l.t < best.t) best = l;
        best.l.position.set(x, y, z); best.l.color.setHex(color); best.l.distance = dist;
        best.t = life; best.life = life; best.base = intensity;
    }

    // ---- public effects ----
    const BLOOD = [0x6e0b0b, 0x8a1010, 0x520707, 0x7a1a0e];
    const GREEN = [0x6a8a1a, 0x8aa82a, 0x4e6a12];
    // noFlash: the shooter's own first-person view draws its flash itself.
    // `scale`: how much larger than life the figures are drawn; `at`: the muzzle as drawn
    // (Vector3), where the flash goes, or null; `port`: brass flies out with the shot (not
    // with a pump or a bolt, which throw it as they are worked: `brass`).
    function shot(ev, visible, noFlash, scale = 1, at = null, port = true) {
        const a = ev.aim, dx = Math.cos(a), dz = Math.sin(a), off = (0.42 + ev.len) * scale;
        const mx = at ? at.x : ev.x + dx * off, mz = at ? at.z : ev.z + dz * off, my = at ? at.y : 1.15 * scale;
        if (!visible) return;
        const big = ev.sound === 'shotgun' || ev.sound === 'marksman';
        // The flash lights the surroundings in either view.
        if (!ev.suppressed) light(mx, 1.5, mz, 0xffb060, big ? 30 : 16, 9, 0.07);
        if (!ev.suppressed && !noFlash) {
            const f = flashes[flashI++ % flashes.length];
            f.m.position.set(mx + dx * 0.3, my, mz + dz * 0.3); f.m.rotation.y = -a;
            const w = rnd(0.45, 0.7) * (big ? 1.4 : 1);
            f.m.scale.set(rnd(0.8, 1.2) * (big ? 1.6 : 1), w, w);
            f.t = 0.05; f.m.visible = true;
            for (let i = 0; i < (big ? 6 : 2); i++) emit(glow, { x: mx, y: my, z: mz, vx: dx * rnd(8, 16) + rnd(-2, 2), vy: rnd(-1, 1.5), vz: dz * rnd(8, 16) + rnd(-2, 2), size: 0.05, life: rnd(0.06, 0.14), color: 0xffc070, grav: 0, drag: 6, streak: true });
        } else if (!noFlash) {
            emit(glow, { x: mx, y: my, z: mz, vx: dx * 2, vy: 0.4, vz: dz * 2, size: 0.12, life: 0.08, color: 0x806040, grav: 0, drag: 4 });
        }
        if (port) brass(ev.x, ev.z, a, false);
    }
    // A spent case flies out to the right of someone at (x, z) facing `a`.
    function brass(x, z, a, hull) {
        const dx = Math.cos(a), dz = Math.sin(a), rx = -dz, rz = dx;
        emit(lit, {
            x: x + dx * 0.4 + rx * 0.2, y: 1.15, z: z + dz * 0.4 + rz * 0.2, vx: rx * rnd(2, 3.5) - dx * rnd(0, 1), vy: rnd(2, 3.5), vz: rz * rnd(2, 3.5) - dz * rnd(0, 1),
            size: hull ? 0.07 : 0.05, sx: 1.8, life: 2.5, color: hull ? 0xb02a20 : 0xd4a84a, grav: 18, bounce: 0.45, drag: 0.6
        });
    }
    // A bullet (or claw) lands in flesh at (x, z) going along (dx, dz).
    function blood(x, z, dx, dz, dmg, palette = BLOOD, scale = 1) {
        const n = Math.round(M.clamp(dmg / 3.5, 3, 14) * scale);
        for (let i = 0; i < n; i++) {
            const sp = rnd(2, 7) * scale;
            emit(lit, {
                x: x + rnd(-0.1, 0.1), y: rnd(0.8, 1.3), z: z + rnd(-0.1, 0.1),
                vx: dx * sp + rnd(-1.6, 1.6), vy: rnd(0.5, 3.5), vz: dz * sp + rnd(-1.6, 1.6),
                size: rnd(0.05, 0.11), life: rnd(1.2, 2.4), color: pick(palette), grav: 15, bounce: 0.1, drag: 1.2,
                decal: Math.random() < 0.5 ? palette[2] : 0, decalSize: rnd(0.2, 0.4)
            });
        }
        // Back-spray toward the shooter, smaller.
        for (let i = 0; i < Math.ceil(n / 4); i++) emit(lit, { x, y: 1.1, z, vx: -dx * rnd(1, 3) + rnd(-1, 1), vy: rnd(0.5, 2), vz: -dz * rnd(1, 3) + rnd(-1, 1), size: 0.05, life: 0.8, color: pick(palette), grav: 15, bounce: 0.1 });
        const off = rnd(0.4, 1.1) * scale;
        decal(x + dx * off, z + dz * off, rnd(0.35, 0.7) * Math.sqrt(scale), palette[2], -Math.atan2(dz, dx), rnd(1.2, 1.8));
    }
    function armorSpark(x, z, dx, dz) {
        for (let i = 0; i < 7; i++) emit(glow, { x, y: 1.1, z, vx: -dx * rnd(2, 6) + rnd(-3, 3), vy: rnd(0, 4), vz: -dz * rnd(2, 6) + rnd(-3, 3), size: 0.05, life: rnd(0.15, 0.35), color: 0x7ac8ff, grav: 12, drag: 2, streak: true });
    }
    function impact(ev, y = 1.1) {
        const { x, z, nx, nz } = ev;
        if (ev.kind === 'acid') {
            for (let i = 0; i < 10; i++) emit(glow, { x, y: 0.6, z, vx: rnd(-3, 3) + nx * 2, vy: rnd(1, 3), vz: rnd(-3, 3) + nz * 2, size: rnd(0.06, 0.12), life: rnd(0.3, 0.6), color: 0x7cff3a, grav: 12, drag: 1 });
            decal(x - nx * 0.3, z - nz * 0.3, rnd(0.6, 0.9), 0x3a6a10);
            return;
        }
        const wood = ev.tile === GameMap.COVER;
        for (let i = 0; i < 5; i++) emit(glow, { x, y, z, vx: nx * rnd(2, 6) + rnd(-3, 3), vy: rnd(0, 4), vz: nz * rnd(2, 6) + rnd(-3, 3), size: 0.04, life: rnd(0.1, 0.25), color: 0xffd080, grav: 14, drag: 2, streak: true });
        for (let i = 0; i < 3; i++) emit(lit, { x: x + nx * 0.05, y, z: z + nz * 0.05, vx: nx * rnd(1, 3) + rnd(-1, 1), vy: rnd(0.5, 2.5), vz: nz * rnd(1, 3) + rnd(-1, 1), size: rnd(0.04, 0.08), life: rnd(0.6, 1.2), color: wood ? 0x8a6a3a : 0x8a909a, grav: 12, bounce: 0.2 });
        emit(lit, { x: x + nx * 0.1, y, z: z + nz * 0.1, vx: nx * 0.6, vy: 0.4, vz: nz * 0.6, size: 0.22, life: 0.5, color: wood ? 0x6a5a40 : 0x6a7078, grav: -0.5, drag: 3, spin: 2 });
    }
    // Burst a body into chunks of its own colours.
    function gib(x, z, dx, dz, colors, big = 1) {
        const n = Math.round(12 * big);
        for (let i = 0; i < n; i++) {
            const sp = rnd(3, 8);
            emit(lit, {
                x: x + rnd(-0.3, 0.3), y: rnd(0.4, 1.5) * big, z: z + rnd(-0.3, 0.3),
                vx: dx * sp + rnd(-3.5, 3.5), vy: rnd(3, 7), vz: dz * sp + rnd(-3.5, 3.5),
                size: rnd(0.12, 0.26) * Math.sqrt(big), life: C().feel.gibTime * rnd(0.8, 1.1), color: i < 3 ? pick(BLOOD) : pick(colors),
                grav: 18, bounce: 0.3, drag: 0.8, decal: BLOOD[2], decalSize: 0.35
            });
        }
        blood(x, z, dx, dz, 60 * big, BLOOD, 1.6);
        decal(x + dx * 0.6, z + dz * 0.6, rnd(1.4, 2.0) * big, 0x4a0606);
    }
    function bodyPool(x, z, size = 1.1) { decal(x, z, size * rnd(0.9, 1.3), 0x420505, undefined, 1, 3.5); }
    function explosion(x, z, radius, green) {
        light(x, 1.8, z, green ? 0x9cff40 : 0xff9a40, 90, radius * 4, 0.35);
        const s = shocks[shockI++ % shocks.length];
        s.m.position.set(x, 0.1, z); s.t = 0; s.life = 0.35; s.size = radius * 1.3; s.m.material.color.setHex(green ? 0x9cff60 : 0xffa040); s.m.visible = true;
        for (let i = 0; i < 34; i++) {
            const a = Math.random() * 6.28, sp = rnd(3, 11);
            emit(glow, { x, y: rnd(0.3, 1.2), z, vx: Math.cos(a) * sp, vy: rnd(1, 7), vz: Math.sin(a) * sp, size: rnd(0.08, 0.2), life: rnd(0.25, 0.6), color: green ? pick([0xb0ff40, 0x70e020, 0xffff80]) : pick([0xffd070, 0xff9030, 0xffffa0]), grav: 8, drag: 2.5 });
        }
        for (let i = 0; i < 14; i++) {
            const a = Math.random() * 6.28, sp = rnd(0.5, 2.5);
            emit(lit, { x: x + Math.cos(a) * 0.5, y: rnd(0.3, 1), z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * sp, vy: rnd(0.5, 1.8), vz: Math.sin(a) * sp, size: rnd(0.4, 0.8), life: rnd(0.9, 1.6), color: green ? 0x4a5a30 : 0x3a3a3e, grav: -0.6, drag: 1.5, spin: rnd(-2, 2) });
        }
        decal(x, z, radius * 1.1, green ? 0x2a4a0a : 0x141414);
    }
    function emerge(x, z) {
        for (let i = 0; i < 14; i++) {
            const a = Math.random() * 6.28, sp = rnd(0.5, 2.5);
            emit(lit, { x: x + Math.cos(a) * 0.3, y: 0.1, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * sp, vy: rnd(2, 4.5), vz: Math.sin(a) * sp, size: rnd(0.06, 0.14), life: rnd(1, 1.8), color: pick([0x3a3026, 0x4a3e30, 0x2a241c]), grav: 14, bounce: 0.2 });
        }
        decal(x, z, 1.2, 0x15110c);
    }
    // Straw and splinters from a practice dummy.
    function chips(x, z, dx, dz) {
        for (let i = 0; i < 6; i++) emit(lit, { x, y: rnd(0.9, 1.3), z, vx: dx * rnd(0, 3) + rnd(-2, 2), vy: rnd(1, 3), vz: dz * rnd(0, 3) + rnd(-2, 2), size: rnd(0.04, 0.09), sx: 2, life: rnd(0.6, 1.2), color: pick([0xd8b878, 0xb8925a, 0x8a6a42]), grav: 12, bounce: 0.2 });
    }
    function dust(x, z, strength = 1) {
        for (let i = 0; i < 10 * strength; i++) {
            const a = Math.random() * 6.28, sp = rnd(1, 4) * strength;
            emit(lit, { x, y: 0.2, z, vx: Math.cos(a) * sp, vy: rnd(0.3, 1.2), vz: Math.sin(a) * sp, size: rnd(0.2, 0.45), life: rnd(0.5, 1), color: 0x5a5650, grav: -0.3, drag: 3 });
        }
    }
    function sparkle(x, z, color) {
        for (let i = 0; i < 10; i++) emit(glow, { x: x + rnd(-0.3, 0.3), y: rnd(0.3, 0.8), z: z + rnd(-0.3, 0.3), vx: rnd(-0.6, 0.6), vy: rnd(1.5, 3.5), vz: rnd(-0.6, 0.6), size: 0.06, life: rnd(0.4, 0.8), color, grav: 0, drag: 1.5 });
    }
    const RIPPLE = { step: [0xffa040, 0.95, 1.0], shot: [0xff3b3b, 2.6, 0.9], shotQuiet: [0xff8a8a, 1.2, 0.7], zstep: [0x9cff6a, 0.9, 0.9], groan: [0x7cff4a, 1.7, 1.3], blast: [0xff9a40, 3, 0.8], pop: [0xc8d4e0, 1.6, 0.9] };
    function ripple(x, z, kind) {
        const [color, size, life] = RIPPLE[kind] || RIPPLE.step;
        const r = ripples[rippleI++ % ripples.length];
        r.m.position.set(x, 0.06, z); r.m.material.color.setHex(color); r.t = 0; r.life = life * C().hearing.markerLife; r.size = size; r.m.visible = true;
    }

    // Bullets `first`..`first+count-1`, fired from (sx, sz), are drawn starting at the
    // world point `from` and easing onto their true line at height `y` within `ease` metres.
    function tagBullets(first, count, sx, sz, from, y, ease = 7) {
        for (let i = 0; i < count; i++) tagged.set(first + i, { sx, sz, y, ease, ox: from.x - sx, oy: from.y - y, oz: from.z - sz });
    }
    function tracerPoint(t, b, tg, out) {
        const k = Math.max(0, 1 - t / tg.ease);
        return out.set(tg.sx + b.dx * t + tg.ox * k, tg.y + tg.oy * k, tg.sz + b.dz * t + tg.oz * k);
    }
    const pa = new THREE.Vector3(), pb = new THREE.Vector3();

    // ---- grenades and smoke ----
    // canSee(x, z): whether the local team sees that spot; `big`: how much larger they are drawn.
    function grenades(world, alpha, dt, team, canSee, big) {
        const N = C().nades, live = new Set();
        for (const n of world.nades) {
            live.add(n.id);
            let v = thrown.get(n.id);
            if (!v) {
                const g = new THREE.Group(), m = Guns.grenade(n.kind, nadeMat);
                g.add(m); scene.add(g);
                thrown.set(n.id, v = { g, m, ring: null, blip: 0 });
                if (n.kind === 'frag') {
                    v.ring = new THREE.Mesh(shocks[0].m.geometry, new THREE.MeshBasicMaterial({ color: 0xff4030, transparent: true, depthWrite: false, toneMapped: false }));
                    scene.add(v.ring); v.ring.renderOrder = 4;
                }
            }
            const x = M.lerp(n.px, n.x, alpha), z = M.lerp(n.pz, n.z, alpha), y = M.lerp(n.py, n.y, alpha), sp = Math.hypot(n.vx, n.vz, n.vy);
            const show = n.team === team || canSee(x, z);
            v.g.visible = show;
            v.g.position.set(x, y + 0.05, z); v.g.scale.setScalar(big);
            v.m.rotation.x += sp * dt * 2.2; v.m.rotation.z += sp * dt * 1.3;
            if (v.ring) {
                // How far it will reach, blinking faster as the fuse runs down.
                v.blip += dt * (2.5 + 9 * (1 - M.clamp(n.t / N.frag.fuse, 0, 1)));
                v.ring.visible = show;
                v.ring.position.set(x, 0.055, z); v.ring.scale.set(N.frag.blastRadius, 1, N.frag.blastRadius);
                v.ring.material.opacity = 0.12 + 0.4 * (0.5 + 0.5 * Math.cos(v.blip * 6.28));
            }
        }
        for (const [id, v] of thrown) if (!live.has(id)) { scene.remove(v.g); if (v.ring) { scene.remove(v.ring); v.ring.material.dispose(); } thrown.delete(id); }
    }
    // A cloud: puffs over its disc that spread from the can, roll slowly and thin out at the end.
    function cloud(s) {
        const R = C().nades.smoke.radius, list = [], rows = [[1, 0], [6, 0.38], [11, 0.76]];
        for (const [n, r] of rows) for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.28 + r * 5 + rnd(-0.15, 0.15), d = r * R;
            // Puffs do not pass through a wall.
            const reach = GameMap.raycast(map, s.x, s.z, Math.cos(a), Math.sin(a), d + 0.3, GameMap.sightBlock);
            if (reach < d * 0.6) continue;
            list.push({ x: Math.cos(a) * Math.min(d, reach), z: Math.sin(a) * Math.min(d, reach), y: rnd(0.75, 1.5), r: rnd(1.0, 1.4) * (R / 3.4), w: rnd(-0.25, 0.25), t: rnd(0, 6), c: rnd(0.8, 1) });
        }
        return list;
    }
    function smoke(world, dt) {
        const N = C().nades.smoke;
        let k = 0;
        for (const id of clouds.keys()) if (!world.smokes.some(s => s.id === id)) clouds.delete(id);
        for (const s of world.smokes) {
            let list = clouds.get(s.id);
            if (!list) clouds.set(s.id, list = cloud(s));
            const f = Perception.smokeRadius(s) / N.radius;
            for (const p of list) {
                if (k >= 360) break;
                p.t += dt;
                const g = p.r * (0.25 + 0.75 * f) * (1 + 0.05 * Math.sin(p.t * 1.3));
                dummy.position.set(s.x + p.x * f, p.y * (0.4 + 0.6 * f) + 0.08 * Math.sin(p.t), s.z + p.z * f);
                dummy.rotation.set(p.t * p.w, p.t * p.w * 1.7, 0); dummy.scale.set(g, g * 0.85, g);
                dummy.updateMatrix(); puffs.setMatrixAt(k, dummy.matrix); puffs.setColorAt(k, col.setScalar(p.c)); k++;
            }
        }
        puffs.count = k; puffs.instanceMatrix.needsUpdate = true; if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;
    }

    // Per frame. `simDt` is time the effects advance (slowed in a hitstop); view: { canSee(x, z),
    // scale (of figures and grenades), fps }.
    function update(world, alpha, dt, simDt, localTeam, view) {
        grenades(world, alpha, simDt, localTeam, view.canSee, view.fps ? 1.2 : view.scale * 2);
        // First person stands in it: thicker.
        puffs.material.opacity = view.fps ? 0.9 : 0.62;
        smoke(world, simDt);
        stepPool(lit, simDt, false);
        stepPool(glow, simDt, true);
        for (let i = decals.grow.length - 1; i >= 0; i--) {
            const g = decals.grow[i];
            g.t += simDt;
            const p = Math.min(1, g.t / g.dur), e = 1 - (1 - p) * (1 - p);
            setDecal(g.i, g.x, g.z, M.lerp(g.from, g.to, e), g.r, g.stretch);
            if (p >= 1) decals.grow.splice(i, 1);
        }
        // Tracers sit where the bullet is at drawing time, behind its simulated spot.
        const step = C().sim.step;
        let k = 0;
        for (const b of world.bullets) {
            if (k >= 600) break;
            const back = b.speed * step * (1 - alpha), tr = b.travel - back;
            if (tr <= (tagged.has(b.id) ? 0.05 : b.start)) continue;
            const x = b.x - b.dx * back, z = b.z - b.dz * back;
            const tg = tagged.get(b.id);
            if (tg) {
                // From the muzzle on screen, easing onto the bullet's line.
                const len = Math.min(tr, 1.9 * b.speed / 85);
                tracerPoint(tr - len, b, tg, pa); tracerPoint(tr, b, tg, pb);
                dir3.subVectors(pb, pa);
                const l = dir3.length();
                if (l < 1e-4) continue;
                dummy.position.addVectors(pa, pb).multiplyScalar(0.5);
                dummy.quaternion.setFromUnitVectors(X, dir3.multiplyScalar(1 / l));
                dummy.scale.set(l, 0.03, 0.03);
                col.setHex(0xfff0b0);
                dummy.updateMatrix(); tracers.setMatrixAt(k, dummy.matrix); tracers.setColorAt(k, col); k++;
                dummy.quaternion.identity();
                continue;
            }
            if (b.kind === 'acid') {
                dummy.position.set(x, 0.95, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(0.26, 0.26, 0.26);
                col.setHex(0x8cff40);
            } else {
                const len = Math.min(tr - b.start, 1.9 * b.speed / 85);
                dummy.position.set(x - b.dx * len / 2, 1.12, z - b.dz * len / 2); dummy.rotation.set(0, -Math.atan2(b.dz, b.dx), 0);
                dummy.scale.set(len, 0.05, 0.05);
                col.setHex(b.team === localTeam ? 0xfff0b0 : 0xff9a70);
            }
            dummy.updateMatrix(); tracers.setMatrixAt(k, dummy.matrix); tracers.setColorAt(k, col); k++;
        }
        tracers.count = k; tracers.instanceMatrix.needsUpdate = true; if (tracers.instanceColor) tracers.instanceColor.needsUpdate = true;
        if (tagged.size) { const live = new Set(world.bullets.map(b => b.id)); for (const id of tagged.keys()) if (!live.has(id)) tagged.delete(id); }

        for (const f of flashes) if (f.m.visible) { f.t -= dt; if (f.t <= 0) f.m.visible = false; }
        for (const l of lights) { l.t = Math.max(0, l.t - simDt); l.l.intensity = l.base * (l.t / l.life); }
        for (const r of ripples) {
            if (!r.m.visible) continue;
            r.t += dt;
            const p = r.t / r.life;
            if (p >= 1) { r.m.visible = false; continue; }
            const s = r.size * (0.35 + p * 0.9);
            r.m.scale.set(s, 1, s); r.m.material.opacity = (1 - p) * 0.95;
        }
        for (const s of shocks) {
            if (!s.m.visible) continue;
            s.t += dt;
            const p = s.t / s.life;
            if (p >= 1) { s.m.visible = false; continue; }
            const r = s.size * (0.15 + (1 - (1 - p) * (1 - p)) * 0.85);
            s.m.scale.set(r, 1, r); s.m.material.opacity = 1 - p;
        }
    }

    return { init, reset, update, selfRing, shot, brass, blood, armorSpark, impact, gib, chips, bodyPool, explosion, emerge, dust, sparkle, ripple, decal, light, tagBullets, BLOOD, GREEN };
})();
