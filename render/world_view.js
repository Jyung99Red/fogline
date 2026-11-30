// The three.js scene: renderer, camera, the arena (floor, walls, crates,
// bushes), the zone, pick-ups on the floor, and the sight texture that
// darkens what the local team cannot see. Reads the simulation, never
// writes it.
const WorldView = (() => {
    const C = () => gameConfig;
    let renderer, scene, camera, mapGroup = null, n = 64;
    let visRT, visScene, visCam, fans = [];
    let bushMat, zoneWall, zoneNext, zoneMat;
    const pickupViews = new Map();
    const cam = { x: 32, z: 32, trauma: 0, kx: 0, kz: 0, t: 0, ready: false };
    const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), tmpV = new THREE.Vector3();
    const mobile = matchMedia('(pointer: coarse)').matches;

    function init(canvas) {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x06080b);
        camera = new THREE.PerspectiveCamera(C().camera.fov, 1, 1, 220);
        scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x3a3228, 1.25));
        const sun = new THREE.DirectionalLight(0xfff4e0, 1.7);
        sun.position.set(-0.45, 1, 0.3); scene.add(sun);

        visRT = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, stencilBuffer: false });
        visRT.texture.minFilter = THREE.LinearFilter; visRT.texture.magFilter = THREE.LinearFilter; visRT.texture.generateMipmaps = false;
        VisShader.uniforms.uVis.value = visRT.texture;
        visScene = new THREE.Scene();
        visScene.background = new THREE.Color(0x000000);
        visCam = new THREE.OrthographicCamera(-32, 32, 32, -32, 1, 100);
        for (let i = 0; i < 2; i++) fans.push(makeFan());
        resize();
        window.addEventListener('resize', resize);
    }
    function resize() {
        const w = window.innerWidth, h = window.innerHeight;
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix();
    }

    // ---- the arena ----
    function buildMap(map) {
        if (mapGroup) { scene.remove(mapGroup); mapGroup.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
        for (const v of pickupViews.values()) scene.remove(v.group);
        pickupViews.clear();
        n = map.n;
        VisShader.uniforms.uMapSize.value = n;
        visCam.left = -n / 2; visCam.right = n / 2; visCam.top = n / 2; visCam.bottom = -n / 2;
        visCam.position.set(n / 2, 50, n / 2); visCam.up.set(0, 0, -1); visCam.lookAt(n / 2, 0, n / 2); visCam.updateProjectionMatrix();
        mapGroup = new THREE.Group();
        scene.add(mapGroup);

        const floor = new THREE.Mesh(new THREE.PlaneGeometry(n, n), VisShader.lambert({ map: floorTexture(map) }));
        floor.rotation.x = -Math.PI / 2; floor.position.set(n / 2, 0, n / 2);
        mapGroup.add(floor);
        // A dark apron beyond the walls.
        const apron = new THREE.Mesh(new THREE.PlaneGeometry(n * 3, n * 3), new THREE.MeshBasicMaterial({ color: 0x050608 }));
        apron.rotation.x = -Math.PI / 2; apron.position.set(n / 2, -0.02, n / 2);
        mapGroup.add(apron);

        mapGroup.add(new THREE.Mesh(blockGeometry(map, GameMap.WALL), VisShader.lambert({ vertexColors: true }, 0.12)));
        mapGroup.add(new THREE.Mesh(blockGeometry(map, GameMap.COVER), VisShader.lambert({ vertexColors: true })));
        bushMat = VisShader.lambert({ flatShading: true, transparent: true, opacity: 1 });
        mapGroup.add(bushes(map, bushMat));

        zoneMat = new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: VisShader.uniforms.uTime },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: `varying vec2 vUv; uniform float uTime;
                void main() { float a = 1.0 - vUv.y; a = a * a * 0.42; float s = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 4.0);
                gl_FragColor = vec4(1.0, 0.22, 0.28, a * (0.65 + 0.35 * s)); }`
        });
        zoneWall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 3.2, 160, 1, true), zoneMat);
        zoneWall.position.set(n / 2, 1.6, n / 2); zoneWall.visible = false;
        mapGroup.add(zoneWall);
        zoneNext = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 160), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
        zoneNext.rotation.x = -Math.PI / 2; zoneNext.position.set(n / 2, 0.05, n / 2); zoneNext.visible = false;
        mapGroup.add(zoneNext);
        cam.ready = false;
    }

    // Painted floor, one texel block per tile.
    function floorTexture(map) {
        const PX = 16, c = document.createElement('canvas');
        c.width = c.height = n * PX;
        const g = c.getContext('2d'), rnd = M.rng(7);
        for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
            const t = map.tiles[z * n + x], X = x * PX, Z = z * PX, v = rnd.range(-3, 3);
            if (t === GameMap.INDOOR) {
                g.fillStyle = `hsl(28, 24%, ${27 + v}%)`; g.fillRect(X, Z, PX, PX);
                g.fillStyle = 'rgba(0,0,0,0.22)';
                for (let k = 0; k < PX; k += 4) g.fillRect(X, Z + k, PX, 1);
                g.fillRect(X + ((z * 7) % 3) * 5, Z, 1, PX);
            } else if (t === GameMap.BUSH) {
                g.fillStyle = `hsl(95, 22%, ${18 + v}%)`; g.fillRect(X, Z, PX, PX);
            } else {
                g.fillStyle = `hsl(212, 11%, ${24 + v}%)`; g.fillRect(X, Z, PX, PX);
                for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(255,255,255,${rnd.range(0.02, 0.06)})`; g.fillRect(X + rnd.int(0, PX - 2), Z + rnd.int(0, PX - 2), 2, 2); }
                g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X, Z, PX, 1); g.fillRect(X, Z, 1, PX);
            }
        }
        // Cracks.
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.5;
        for (let i = 0; i < 70; i++) {
            let x = rnd.range(0, n * PX), y = rnd.range(0, n * PX);
            g.beginPath(); g.moveTo(x, y);
            for (let k = 0; k < 4; k++) { x += rnd.range(-14, 14); y += rnd.range(-14, 14); g.lineTo(x, y); }
            g.stroke();
        }
        // Hazard stripes round each spawn and a ring at the centre.
        for (const s of map.spawns) {
            g.save(); g.translate(s.x * PX, s.z * PX);
            g.strokeStyle = 'rgba(240,190,60,0.55)'; g.lineWidth = 3; g.setLineDash([10, 8]);
            g.strokeRect(-2.2 * PX, -2.2 * PX, 4.4 * PX, 4.4 * PX);
            g.restore();
        }
        g.setLineDash([]);
        g.strokeStyle = 'rgba(230,236,245,0.35)'; g.lineWidth = 4;
        g.beginPath(); g.arc(map.center.x * PX, map.center.z * PX, 3.2 * PX, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2; g.beginPath(); g.arc(map.center.x * PX, map.center.z * PX, 2.4 * PX, 0, Math.PI * 2); g.stroke();
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return tex;
    }

    // Boxes for every tile of one kind, hidden faces left out.
    function blockGeometry(map, kind) {
        const pos = [], nor = [], col = [], rnd = M.rng(kind * 31 + 5), wall = kind === GameMap.WALL;
        const H = wall ? C().map.wallHeight : C().map.coverHeight;
        const quad = (pts, nrm, colors) => {
            const [a, b, c] = pts;
            const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
            const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
            let order = [0, 1, 2, 0, 2, 3];
            if (cx * nrm[0] + cy * nrm[1] + cz * nrm[2] < 0) order = [0, 2, 1, 0, 3, 2];
            for (const i of order) { pos.push(...pts[i]); nor.push(...nrm); col.push(...colors[i]); }
        };
        const shade = (hex, k) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
        for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
            if (map.tiles[z * n + x] !== kind) continue;
            const v = rnd.range(0.9, 1.08);
            let x0 = x, x1 = x + 1, z0 = z, z1 = z + 1, top, side;
            if (wall) { top = 0x8d97a4; side = 0x5d6672; }
            else {
                const k = rnd.next();
                [top, side] = k < 0.5 ? [0x9a7646, 0x6e5232] : k < 0.8 ? [0x5f7050, 0x45533a] : [0x6d7884, 0x4c5560];
                x0 += 0.05; x1 -= 0.05; z0 += 0.05; z1 -= 0.05;
            }
            const tc = shade(top, v);
            quad([[x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1]], [0, 1, 0], [tc, tc, tc, tc]);
            const lo = shade(side, v * 0.55), hi = shade(side, v);
            const sides = [
                [1, 0, [[x1, 0, z0], [x1, 0, z1], [x1, H, z1], [x1, H, z0]]],
                [-1, 0, [[x0, 0, z1], [x0, 0, z0], [x0, H, z0], [x0, H, z1]]],
                [0, 1, [[x1, 0, z1], [x0, 0, z1], [x0, H, z1], [x1, H, z1]]],
                [0, -1, [[x0, 0, z0], [x1, 0, z0], [x1, H, z0], [x0, H, z0]]]
            ];
            for (const [dx, dz, pts] of sides) {
                if (wall && GameMap.at(map, x + dx, z + dz) === GameMap.WALL) continue;
                quad(pts, [dx, 0, dz], [lo, lo, hi, hi]);
            }
            if (!wall) {
                // A darker band round the lid of each crate.
                const b = shade(side, v * 0.7), y = H - 0.12;
                for (const [dx, dz, pts] of sides) quad(pts.map(p => [p[0] + dx * 0.004, p[1] > 0 ? H : y, p[2] + dz * 0.004]), [dx, 0, dz], [b, b, b, b]);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return geo;
    }

    function bushes(map, mat) {
        const cells = [];
        for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === GameMap.BUSH) cells.push(i);
        const per = 3, mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), mat, cells.length * per);
        const o = new THREE.Object3D(), col = new THREE.Color(), rnd = M.rng(11);
        let k = 0;
        for (const i of cells) for (let j = 0; j < per; j++) {
            const x = (i % n) + rnd.range(0.2, 0.8), z = Math.floor(i / n) + rnd.range(0.2, 0.8), s = rnd.range(0.7, 1.05);
            o.position.set(x, 0.42 * s + 0.1, z); o.scale.set(s, s * 0.9, s); o.rotation.set(rnd.range(0, 3), rnd.range(0, 3), 0);
            o.updateMatrix(); mesh.setMatrixAt(k, o.matrix);
            col.setHSL(rnd.range(0.25, 0.33), rnd.range(0.35, 0.5), rnd.range(0.2, 0.3)); mesh.setColorAt(k, col);
            k++;
        }
        return mesh;
    }

    // ---- sight ----
    function makeFan() {
        const R = C().vision.rays, verts = 1 + R * 2;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const idx = [];
        for (let i = 0; i < R; i++) {
            const j = (i + 1) % R, ai = 1 + i * 2, aj = 1 + j * 2;
            idx.push(0, ai, aj, ai, ai + 1, aj + 1, ai, aj + 1, aj);
        }
        geo.setIndex(idx);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
            vertexColors: true, side: THREE.DoubleSide, blending: THREE.CustomBlending,
            blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false
        }));
        mesh.frustumCulled = false;
        visScene.add(mesh);
        return mesh;
    }
    function fillFan(fan, map, x, z, aim, vis) {
        const V = C().vision, R = V.rays, pos = fan.geometry.attributes.position.array, col = fan.geometry.attributes.color.array;
        const half = vis.fov / 2, soft = V.edgeSoft * M.DEG;
        pos[0] = x; pos[1] = 0; pos[2] = z; col[0] = col[1] = col[2] = 1;
        for (let i = 0; i < R; i++) {
            const a = aim - Math.PI + (i / R) * M.TAU, dx = Math.cos(a), dz = Math.sin(a);
            const e = 1 - M.smooth(half - soft, half + soft, Math.abs(M.angleDiff(aim, a)));
            const maxR = M.lerp(vis.near, vis.range, e);
            const hit = GameMap.raycast(map, x, z, dx, dz, maxR, GameMap.sightBlock);
            let outer, outerI;
            if (hit < maxR) { outer = hit + V.wallBite; outerI = 1; } else { outer = maxR; outerI = 0; }
            const inner = Math.min(outer, maxR * 0.78);
            const k = (1 + i * 2) * 3;
            pos[k] = x + dx * inner; pos[k + 1] = 0; pos[k + 2] = z + dz * inner;
            col[k] = col[k + 1] = col[k + 2] = 1;
            pos[k + 3] = x + dx * outer; pos[k + 4] = 0; pos[k + 5] = z + dz * outer;
            col[k + 3] = col[k + 4] = col[k + 5] = outerI;
        }
        fan.geometry.attributes.position.needsUpdate = true;
        fan.geometry.attributes.color.needsUpdate = true;
    }
    // viewers: [{x, z, aim, unit}] whose sight the local screen shows.
    function renderVision(world, viewers) {
        for (let i = 0; i < fans.length; i++) {
            const v = viewers[i];
            fans[i].visible = !!v;
            if (v) fillFan(fans[i], world.map, v.x, v.z, v.aim, Perception.vision(v.unit));
        }
        renderer.setRenderTarget(visRT);
        renderer.render(visScene, visCam);
        renderer.setRenderTarget(null);
    }

    // ---- zone ----
    function updateZone(world) {
        const z = world.zone;
        if (!z) { zoneWall.visible = zoneNext.visible = false; VisShader.uniforms.uZone.value.set(n / 2, n / 2, 999); return; }
        zoneWall.visible = z.r < 46;
        zoneWall.scale.set(Math.max(0.01, z.r), 1, Math.max(0.01, z.r));
        VisShader.uniforms.uZone.value.set(z.cx, z.cz, z.r);
        zoneNext.visible = z.state === 'wait' && z.to < z.r - 0.5;
        const s = Math.max(0.01, z.to);
        zoneNext.scale.set(s, s, s);
    }

    // ---- pick-ups ----
    const TIER = [0x9aa3ad, 0x5ad16a, 0x4aa3ff, 0xb46cff];
    const ITEM_COLOR = { medkit: 0x5ee07a, armor: 0x4aa3ff, adrenaline: 0xffd84a, rage: 0xff5a4a, radar: 0x4ae8ff, silent: 0xb46cff };
    function pickupView(p) {
        const g = new THREE.Group(), body = new THREE.Group();
        g.add(body);
        let glow;
        if (p.kind === 'weapon') {
            const gun = Figures.gunModel(p.weapon.type, p.weapon.mods);
            gun.scale.setScalar(1.35); gun.position.x = -0.5; gun.rotation.z = 0.1;
            body.add(gun); glow = TIER[p.weapon.s.tier] || TIER[0];
        } else if (p.kind === 'mod') {
            body.add(Figures.box(0.32, 0.22, 0.32, 0xd8892e)); body.add(Figures.box(0.18, 0.06, 0.36, 0x3a3f48, 0, 0.12, 0));
            glow = 0xff9a3a;
        } else {
            glow = ITEM_COLOR[p.item] || 0xffffff;
            if (p.item === 'medkit') { body.add(Figures.box(0.5, 0.3, 0.4, 0xf2f2f2)); body.add(Figures.box(0.3, 0.04, 0.1, 0xe03030, 0, 0.16, 0)); body.add(Figures.box(0.1, 0.04, 0.3, 0xe03030, 0, 0.16, 0)); }
            else if (p.item === 'armor') { body.add(Figures.box(0.46, 0.2, 0.52, 0x2f6fd0)); body.add(Figures.box(0.3, 0.06, 0.36, 0x7ab8ff, 0, 0.12, 0)); }
            else { body.add(Figures.box(0.18, 0.42, 0.18, glow)); body.add(Figures.box(0.24, 0.08, 0.24, 0x2a2e36, 0, 0.25, 0)); }
        }
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.5, 24), new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
        g.add(ring);
        g.position.set(p.x, 0, p.z);
        scene.add(g);
        return { group: g, body, ring, seed: p.id * 1.7 };
    }
    function updatePickups(world, t) {
        const live = new Set();
        for (const p of world.pickups) {
            live.add(p.id);
            let v = pickupViews.get(p.id);
            if (!v) { v = pickupView(p); pickupViews.set(p.id, v); }
            v.body.position.y = 0.45 + Math.sin(t * 2.2 + v.seed) * 0.08;
            v.body.rotation.y = t * 1.2 + v.seed;
            v.ring.material.opacity = 0.35 + 0.25 * Math.sin(t * 3 + v.seed);
        }
        for (const [id, v] of pickupViews) if (!live.has(id)) { scene.remove(v.group); pickupViews.delete(id); }
    }

    // ---- camera ----
    function addTrauma(x) { cam.trauma = Math.min(C().camera.maxTrauma, cam.trauma + x); }
    function kick(dx, dz, amount) { cam.kx -= dx * amount; cam.kz -= dz * amount; }
    function updateCamera(fx, fz, aim, dt, aimDist = 1) {
        const K = C().camera;
        const ax = fx + Math.cos(aim) * K.lookAhead * aimDist, az = fz + Math.sin(aim) * K.lookAhead * aimDist;
        if (!cam.ready) { cam.x = ax; cam.z = az; cam.ready = true; }
        const k = M.damp(K.follow, dt);
        cam.x += (ax - cam.x) * k; cam.z += (az - cam.z) * k;
        cam.t += dt;
        cam.trauma = Math.max(0, cam.trauma - K.traumaDecay * dt);
        const s = cam.trauma * cam.trauma, t = cam.t * 31;
        const sx = s * K.shakeMove * (Math.sin(t * 1.13) + Math.sin(t * 2.71) * 0.5), sz = s * K.shakeMove * (Math.sin(t * 1.37 + 2) + Math.sin(t * 2.33) * 0.5);
        const kk = M.damp(18, dt); cam.kx -= cam.kx * kk; cam.kz -= cam.kz * kk;
        const D = K.halfWidth / (Math.tan((K.fov / 2) * M.DEG) * Math.max(0.6, camera.aspect));
        const tilt = K.tilt * M.DEG, px = cam.x + sx + cam.kx, pz = cam.z + sz + cam.kz;
        camera.fov = K.fov; camera.updateProjectionMatrix();
        camera.position.set(px, D * Math.cos(tilt), pz + D * Math.sin(tilt));
        camera.lookAt(px, 0, pz);
        camera.rotateZ(s * K.shakeRoll * Math.sin(t * 1.9) * 10);
    }

    function render(world, dt) {
        VisShader.uniforms.uTime.value += dt;
        VisShader.uniforms.uDark.value = C().vision.darkness;
        updateZone(world);
        updatePickups(world, VisShader.uniforms.uTime.value);
        renderer.render(scene, camera);
    }
    function setBushFade(inside) { if (bushMat) bushMat.opacity = inside ? 0.45 : 1; }

    // World point -> CSS pixels.
    function project(x, y, z) {
        tmpV.set(x, y, z).project(camera);
        return { x: (tmpV.x * 0.5 + 0.5) * window.innerWidth, y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight, front: tmpV.z < 1 };
    }
    // CSS pixels -> point on the horizontal plane at height y.
    function screenToGround(px, py, y = 0) {
        ndc.set((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        plane.constant = -y;
        const p = raycaster.ray.intersectPlane(plane, tmpV);
        return p ? { x: p.x, z: p.z } : null;
    }
    // Metres per CSS pixel at the focus point (for the crosshair's spread ring).
    function metresPerPixel() {
        const K = C().camera, D = K.halfWidth / (Math.tan((K.fov / 2) * M.DEG) * Math.max(0.6, camera.aspect));
        return (2 * D * Math.tan((K.fov / 2) * M.DEG)) / window.innerHeight;
    }

    return {
        init, buildMap, renderVision, updateCamera, render, addTrauma, kick, project, screenToGround, metresPerPixel, setBushFade,
        get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; }
    };
})();
