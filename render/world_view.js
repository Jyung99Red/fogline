// The three.js scene: renderer, camera, the arena (floor, walls, crates,
// bushes), the zone, pick-ups on the floor, and the sight texture that
// darkens what the local team cannot see. Reads the simulation, never
// writes it.
const WorldView = (() => {
    const C = () => gameConfig;
    let renderer, scene, mapGroup = null, n = 64;
    // Two cameras and their rigs: top-down and first person. `mode` picks one.
    let topCam, fpsCam, top, fps, viewmodel, mode = 'top', fog = null;
    let visRT, visScene, visCam, fans = [];
    let bushMat, zoneWall, zoneNext, zoneMat, aimLine = null, spreadFan = null, throwLine = null, throwRing = null, floorGun = null;
    // Pick-ups as the local team knows them: unseen ones are not drawn; seen ones
    // stay drawn (darkened outside sight); one taken while out of sight stays as
    // a dark memory until its spot is seen again.
    const pickupViews = new Map();
    let pickupTeam = null;
    const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), tmpV = new THREE.Vector3();
    const mobile = matchMedia('(pointer: coarse)').matches;

    function init(canvas) {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x06080b);
        topCam = new THREE.PerspectiveCamera(C().camera.fov, 1, 1, 220);
        fpsCam = new THREE.PerspectiveCamera(C().fps.fov, 1, 0.05, 160);
        top = TopDownRig.create(topCam, C().camera);
        fps = FpsRig.create(fpsCam, C().fps);
        const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
        viewmodel = Viewmodel.create(renderer, { makeGun: (type, mods) => Guns.make(type, mods, plain), item: kind => Guns.grenade(kind, plain) });
        floorGun = VisShader.lambert({ vertexColors: true, color: new THREE.Color().setScalar(C().figure.gunBright) });
        fog = new THREE.Fog(0x06080b, C().fps.fogNear, C().fps.fogFar);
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
        // The aim line for touch play: a thin strip from the gun, fading out toward its end.
        const c = document.createElement('canvas'); c.width = 128; c.height = 8;
        const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 128, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 128, 8);
        const tex = new THREE.CanvasTexture(c);
        const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); geo.translate(0.5, 0, 0);
        aimLine = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.5, toneMapped: false }));
        aimLine.visible = false; aimLine.renderOrder = 6;
        scene.add(aimLine);
        // The spread of your shots: FAN_RAYS rays, each a near and a far point, and a strip along either side.
        const sg = new THREE.BufferGeometry(), n = FAN_RAYS * 2 + 8, si = [];
        for (let i = 0; i < FAN_RAYS - 1; i++) { const a = i * 2; si.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
        for (let e = 0; e < 2; e++) { const a = FAN_RAYS * 2 + e * 4; si.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
        sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        sg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage)); sg.setIndex(si);
        spreadFan = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: C().spreadFan.color, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
        spreadFan.visible = false; spreadFan.frustumCulled = false; spreadFan.renderOrder = 5;
        scene.add(spreadFan);
        // Aiming a grenade: its path, bounces and all, and the ground it will reach.
        throwLine = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }), 64);
        throwLine.instanceMatrix.setUsage(THREE.DynamicDrawUsage); throwLine.frustumCulled = false; throwLine.visible = false; throwLine.renderOrder = 7;
        const tr = new THREE.RingGeometry(0.965, 1, 72); tr.rotateX(-Math.PI / 2);
        throwRing = new THREE.Mesh(tr, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, toneMapped: false })); throwRing.visible = false; throwRing.renderOrder = 6;
        const td = new THREE.CircleGeometry(1, 48); td.rotateX(-Math.PI / 2);
        throwRing.add(new THREE.Mesh(td, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.12, depthTest: false, depthWrite: false, toneMapped: false })));
        scene.add(throwLine, throwRing);
        resize();
        window.addEventListener('resize', resize);
    }
    function resize() {
        const w = window.innerWidth, h = window.innerHeight;
        renderer.setSize(w, h, false);
        for (const c of [topCam, fpsCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
    }

    // ---- the arena ----
    function buildMap(map) {
        if (mapGroup) { scene.remove(mapGroup); mapGroup.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
        for (const v of pickupViews.values()) scene.remove(v.group);
        pickupViews.clear(); pickupTeam = null;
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
        top.snap();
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
    function fillFan(fan, world, x, z, aim, vis) {
        const map = world.map;
        const V = C().vision, R = V.rays, pos = fan.geometry.attributes.position.array, col = fan.geometry.attributes.color.array;
        const half = vis.fov / 2, soft = V.edgeSoft * M.DEG;
        pos[0] = x; pos[1] = 0; pos[2] = z; col[0] = col[1] = col[2] = 1;
        for (let i = 0; i < R; i++) {
            const a = aim - Math.PI + (i / R) * M.TAU, dx = Math.cos(a), dz = Math.sin(a);
            const e = 1 - M.smooth(half - soft, half + soft, Math.abs(M.angleDiff(aim, a)));
            const maxR = M.lerp(vis.near, vis.range, e);
            const hit = GameMap.raycast(map, x, z, dx, dz, maxR, GameMap.sightBlock);
            let outer, outerI;
            // Smoke closes the view before a wall does.
            const smoke = Perception.smokeReach(world, x, z, dx, dz, maxR);
            if (smoke < hit) { outer = smoke; outerI = 0; }
            else if (hit < maxR) { outer = hit + V.wallBite; outerI = 1; } else { outer = maxR; outerI = 0; }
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
            if (v) fillFan(fans[i], world, v.x, v.z, v.aim, Perception.vision(v.unit));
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
    const ITEM_COLOR = { medkit: 0x5ee07a, armor: 0x4aa3ff };
    function pickupView(p) {
        const g = new THREE.Group(), body = new THREE.Group();
        g.add(body);
        let glow;
        if (p.kind === 'weapon') {
            // Lying on its side, so its outline shows from above, turning about its middle.
            const gun = Guns.make(p.weapon.type, p.weapon.mods, floorGun).group, k = 1.75;
            gun.scale.setScalar(k); gun.rotation.set(0, 0, 1.35);
            const mid = new THREE.Box3().setFromObject(gun).getCenter(tmpV); gun.position.copy(mid).negate();
            body.add(gun); glow = TIER[p.weapon.s.tier] || TIER[0];
        } else if (p.kind === 'ammo') {
            // A small crate with magazines on top.
            body.add(Figures.box(0.42, 0.24, 0.3, 0x55603c));
            for (let i = 0; i < Math.min(3, p.mags); i++) body.add(Figures.box(0.08, 0.14, 0.18, 0xd4a84a, -0.12 + i * 0.12, 0.17, 0));
            glow = 0xffc24a;
        } else if (p.kind === 'mod') {
            // Gold for a +2 attachment.
            const two = (p.level || 1) >= 2;
            body.add(Figures.box(0.32, 0.22, 0.32, two ? 0xffc83a : 0xd8892e)); body.add(Figures.box(0.18, 0.06, 0.36, 0x3a3f48, 0, 0.12, 0));
            glow = two ? 0xffe066 : 0xff9a3a;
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
        g.visible = false;
        scene.add(g);
        return { group: g, body, ring, seed: p.id * 1.7, x: p.x, z: p.z, known: false, gone: false };
    }
    // canSee(x, z): whether the local team sees that spot now; team: whose knowledge this is.
    function updatePickups(world, t, canSee, team) {
        if (team !== pickupTeam) {
            // Someone else's eyes now (spectating): forget what was known.
            for (const [id, v] of pickupViews) { if (v.gone) { scene.remove(v.group); pickupViews.delete(id); } else v.known = false; }
            pickupTeam = team;
        }
        const live = new Set();
        for (const p of world.pickups) {
            live.add(p.id);
            let v = pickupViews.get(p.id);
            if (!v) { v = pickupView(p); pickupViews.set(p.id, v); }
            const seen = canSee(p.x, p.z);
            if (seen) v.known = true;
            v.group.visible = v.known;
            if (!v.known) continue;
            if (seen) {
                v.body.position.y = 0.45 + Math.sin(t * 2.2 + v.seed) * 0.08;
                v.body.rotation.y = t * 1.2 + v.seed;
                v.ring.material.opacity = 0.35 + 0.25 * Math.sin(t * 3 + v.seed);
            } else v.ring.material.opacity = 0.06; // remembered: still, its glow almost out
        }
        for (const [id, v] of pickupViews) {
            if (live.has(id)) continue;
            // Gone from the world: forget it if it was never known or its spot is in sight; else keep the memory.
            if (!v.known || canSee(v.x, v.z)) { scene.remove(v.group); pickupViews.delete(id); }
            else if (!v.gone) { v.gone = true; v.ring.material.opacity = 0.06; }
        }
    }

    // ---- cameras ----
    // 'top' or 'fps'. First person adds fog and the view model.
    function setMode(m) {
        mode = m === 'fps' ? 'fps' : 'top';
        scene.fog = mode === 'fps' ? fog : null;
        top.snap();
    }
    function addTrauma(x) { (mode === 'fps' ? fps : top).addTrauma(x); }
    // A world point `dist` metres out along the screen ray through the view model's muzzle:
    // where first-person tracers should start so they leave the barrel on screen.
    function fpsMuzzleWorld(dist = 0.9) {
        const n = viewmodel.muzzleNdc();
        fpsCam.updateMatrixWorld();
        tmpV.set(n.x, n.y, 0.5).unproject(fpsCam).sub(fpsCam.position).normalize();
        return { x: fpsCam.position.x + tmpV.x * dist, y: fpsCam.position.y + tmpV.y * dist, z: fpsCam.position.z + tmpV.z * dist };
    }
    function kick(dx, dz, amount) { if (mode === 'top') top.kick(dx, dz, amount); }
    // Top-down: follow (fx, fz) leading the aim; `over` may set follow/lookAhead/halfWidth.
    function updateTop(fx, fz, aim, dt, aimDist = 1, over) { top.update(fx, fz, aim, aimDist, dt, over); }
    // First person: eye over (x, z); speed01 for bob; kick from the weapon pose; zoom from the sights.
    // Returns the vertical field of view in use, in radians.
    function updateFps(x, z, dt, speed01, kick, zoom = 1) {
        const half = Math.atan(Math.tan(C().fps.fov * M.DEG / 2) / zoom);
        fps.options.fov = half * 2 / M.DEG;
        fps.update(x, z, dt, speed01, kick);
        return half * 2;
    }

    // canSee(x, z) and team: what the local team sees, for the pick-ups it knows of.
    function render(world, dt, canSee = () => true, team = 0) {
        VisShader.uniforms.uTime.value += dt;
        VisShader.uniforms.uDark.value = C().vision.darkness;
        updateZone(world);
        updatePickups(world, VisShader.uniforms.uTime.value, canSee, team);
        renderer.render(scene, mode === 'fps' ? fpsCam : topCam);
        if (mode === 'fps') viewmodel.render();
    }
    function setBushFade(inside) { if (bushMat) bushMat.opacity = inside ? 0.45 : 1; }
    // Show the aim line from (x, z) along `aim` for `len` metres, or hide it (len <= 0).
    // `bright` while aiming; `firing` (red) while the gun shoots by itself at someone on it.
    function setAimLine(x, z, aim, len, bright, firing = false) {
        aimLine.visible = len > 0.3;
        if (!aimLine.visible) return;
        aimLine.position.set(x + Math.cos(aim) * 0.5, 1.08, z + Math.sin(aim) * 0.5);
        aimLine.rotation.set(0, -aim, 0);
        aimLine.scale.set(len - 0.5, 1, firing ? 0.09 : 0.06);
        aimLine.material.opacity = firing ? 0.85 : bright ? 0.75 : 0.35;
        aimLine.material.color.setHex(firing ? 0xff4a4a : 0xffffff);
    }

    // The red fan of your shots from (x, z) along `aim`, `half` radians either side, out to
    // `range` metres or the first thing that stops a bullet; `k` scales its opacity (0 hides it).
    const FAN_RAYS = 25;
    function setSpread(map, x, z, aim, half, range, k) {
        spreadFan.visible = k > 0;
        if (!spreadFan.visible) return;
        const F = C().spreadFan, p = spreadFan.geometry.attributes.position, c = spreadFan.geometry.attributes.color;
        const put = (i, px, pz, a) => { p.setXYZ(i, px, 1.06, pz); c.setW(i, a); };
        const fade = d => M.lerp(1, F.far, d / range) * k;
        for (let i = 0; i < FAN_RAYS; i++) {
            const a = aim + (i / (FAN_RAYS - 1) * 2 - 1) * half, dx = Math.cos(a), dz = Math.sin(a);
            const d = Math.max(F.start, GameMap.raycast(map, x, z, dx, dz, range, GameMap.shotBlock));
            put(i * 2, x + dx * F.start, z + dz * F.start, F.fill * k); put(i * 2 + 1, x + dx * d, z + dz * d, F.fill * fade(d));
            if (i > 0 && i < FAN_RAYS - 1) continue;
            const s = i ? 1 : -1, o = FAN_RAYS * 2 + (i ? 4 : 0), wx = -dz * s * F.line, wz = dx * s * F.line;
            put(o, x + dx * F.start, z + dz * F.start, F.edge * k); put(o + 1, x + dx * d, z + dz * d, F.edge * fade(d));
            put(o + 2, x + dx * F.start + wx, z + dz * F.start + wz, F.edge * k); put(o + 3, x + dx * d + wx, z + dz * d + wz, F.edge * fade(d));
        }
        p.needsUpdate = c.needsUpdate = true;
    }

    // Aiming a grenade of `kind` from (x, z) along `aim`, `dist` metres out; null kind hides it.
    const path = [], tm = new THREE.Matrix4();
    function setThrow(map, x, z, aim, dist, kind) {
        throwLine.visible = throwRing.visible = !!kind;
        if (!kind) return;
        const end = Nades.predict(map, x, z, aim, dist, kind, path), N = C().nades, color = kind === 'smoke' ? 0xd8e4f0 : 0xffa24a;
        const n = Math.min(64, path.length);
        for (let i = 0; i < n; i++) { const s = 0.55 + 0.45 * (i / n); throwLine.setMatrixAt(i, tm.makeScale(s, s, s).setPosition(path[i][0], path[i][1], path[i][2])); }
        throwLine.count = n; throwLine.instanceMatrix.needsUpdate = true;
        throwLine.material.color.setHex(color);
        const r = kind === 'smoke' ? N.smoke.radius : N.frag.blastRadius;
        throwRing.position.set(end.x, 0.06, end.z); throwRing.scale.set(r, 1, r);
        throwRing.material.color.setHex(color); throwRing.children[0].material.color.setHex(color);
    }

    // World point -> CSS pixels.
    function project(x, y, z) {
        tmpV.set(x, y, z).project(mode === 'fps' ? fpsCam : topCam);
        return { x: (tmpV.x * 0.5 + 0.5) * window.innerWidth, y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight, front: tmpV.z < 1 };
    }
    // CSS pixels -> point on the horizontal plane at height y.
    function screenToGround(px, py, y = 0) {
        ndc.set((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
        raycaster.setFromCamera(ndc, topCam);
        plane.constant = -y;
        const p = raycaster.ray.intersectPlane(plane, tmpV);
        return p ? { x: p.x, z: p.z } : null;
    }
    // Metres per CSS pixel at the focus point (for the crosshair's spread ring).
    function metresPerPixel() { return top.metresPerPixel(window.innerHeight); }

    return {
        init, buildMap, renderVision, setMode, updateTop, updateFps, render, addTrauma, kick, project, screenToGround, metresPerPixel, setBushFade, setAimLine, setSpread, setThrow, fpsMuzzleWorld,
        get scene() { return scene; }, get camera() { return mode === 'fps' ? fpsCam : topCam; }, get renderer() { return renderer; },
        get mode() { return mode; }, get top() { return top; }, get fps() { return fps; }, get viewmodel() { return viewmodel; }
    };
})();
