// The first-person view model: blocky arms and the held gun drawn in their
// own small scene over the world (they never clip into walls), posed every
// frame from the same WeaponAnim pose the figures use, with a muzzle flash
// and its light. A scope hides it: the screen shows the scope instead.
//
// create(renderer, { makeGun(type, mods) -> Guns.make's result, ... })
const Viewmodel = (() => {
    function create(renderer, opts) {
        const o = {
            fov: 52, adsFov: 42, sleeve: 0x3d8bff, skin: 0xe0b48a, glove: 0x2a2d33,
            pouch: [-0.17, -0.42, -0.22], pouchR: [0.22, -0.42, -0.16], throwBack: [-0.3, 0.05, -0.12], throwOut: [-0.1, 0.06, -0.62], ...opts
        };
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(o.fov, 1, 0.01, 10);
        scene.add(new THREE.HemisphereLight(0xd4e0ff, 0x4a4036, 1.9));
        const sun = new THREE.DirectionalLight(0xfff4e0, 2.2); sun.position.set(-0.5, 1, 0.6); scene.add(sun);
        const flashLight = new THREE.PointLight(0xffb060, 0, 2.5, 2); scene.add(flashLight);

        const unit = new THREE.BoxGeometry(1, 1, 1);
        const sleeve = new THREE.MeshLambertMaterial({ color: o.sleeve }), glove = new THREE.MeshLambertMaterial({ color: o.glove });
        const arm = () => { const a = { fore: new THREE.Mesh(unit, sleeve), cuff: new THREE.Mesh(unit, glove), hand: new THREE.Mesh(unit, glove) }; scene.add(a.fore, a.cuff, a.hand); return a; };
        const L = arm(), R = arm();

        const flashTex = (() => {
            const c = document.createElement('canvas'); c.width = c.height = 64;
            const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.3, 'rgba(255,190,80,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
            g.fillStyle = gr; g.beginPath();
            for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, r = i % 2 ? 9 : 32; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
            g.fill();
            const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
        })();
        const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
        flash.visible = false; scene.add(flash);

        let rig = null, key = '', flashT = 0, visible = true, lowered = 0;
        const V = () => new THREE.Vector3(), hip = V(), aim = V(), sight = V(), pos = V(), piv = V(), elbow = V(), a = V(), b = V(), mz = V(), rot = [0, 0, 0], q = new THREE.Quaternion();

        function setWeapon(type, mods = {}) {
            const k = type + '|' + JSON.stringify(mods);
            if (k === key) return;
            key = k;
            if (rig) scene.remove(rig.root);
            rig = GunRig.create(opts.makeGun(type, mods), o);
            scene.add(rig.root);
            const D = rig.gun.data, s = rig.gun.anchors.sight || [0, 0.08, 0];
            hip.fromArray(D.hip);
            sight.set(s[0], s[1], s[2]);
            if (s[3]) sight.add(rig.gun.bolt.position);
            aim.set(-sight.x, -sight.y, -D.adsDist - sight.z);
        }
        function setColors(sleeveColor) { sleeve.color.setHex(sleeveColor); }
        // A shot; `look`: the gun's `flash` in gameConfig (its size).
        function fire(look) {
            flashT = 0.045;
            flash.material.rotation = Math.random() * Math.PI;
            flash.scale.setScalar((look ? look.size : 0.16) * (1.1 + Math.random() * 0.5));
            flashLight.intensity = 3 * (look ? look.light : 1);
        }
        function placeArm(arm, hand, ex, ey, ez) {
            elbow.set(ex, ey, ez).add(hand);
            arm.hand.position.copy(hand); arm.hand.quaternion.copy(q); arm.hand.scale.set(0.056, 0.078, 0.1);
            a.copy(elbow).sub(hand).normalize();
            GunRig.stretch(arm.cuff, b.copy(hand).addScaledVector(a, 0.045), mz.copy(hand).addScaledVector(a, 0.1), 0.07);
            GunRig.stretch(arm.fore, mz, elbow, 0.082);
        }
        // pose: a WeaponAnim pose. aspect: screen width / height.
        function update(pose, dt, aspect) {
            const fov = o.fov + (o.adsFov - o.fov) * pose.ads;
            if (camera.aspect !== aspect || camera.fov !== fov) { camera.aspect = aspect; camera.fov = fov; camera.updateProjectionMatrix(); }
            if (!rig) return;
            // The gun turns about its grip at the hip and about the line of sight when aimed.
            const h = 1 - pose.ads, r0 = rig.gun.data.hipRot;
            pos.copy(hip).lerp(aim, pose.ads); piv.set(0, 0, 0).lerp(sight, pose.ads);
            rot[0] = r0[0] * h; rot[1] = r0[1] * h; rot[2] = r0[2] * h;
            rig.place(pose, pos, rot, piv);
            rig.turn(q);
            placeArm(R, rig.right, 0.09, -0.24, 0.24);
            placeArm(L, rig.left, -0.12, -0.26, 0.2);
            lowered = pose.lower;
            flashT = Math.max(0, flashT - dt);
            flash.visible = flashT > 0;
            if (flash.visible) { rig.muzzle(flash.position); flash.position.z -= 0.03; flashLight.position.copy(flash.position); }
            flashLight.intensity = Math.max(0, flashLight.intensity - dt * 60);
        }
        // The muzzle in normalised screen coordinates (-1..1), to start effects there.
        function muzzleNdc() {
            if (!rig || !visible) return { x: 0, y: -0.25 };
            rig.muzzle(a).project(camera);
            return { x: a.x, y: a.y };
        }
        function render() {
            if (!visible || lowered > 0.98) return;
            const auto = renderer.autoClear;
            renderer.autoClear = false;
            renderer.clearDepth();
            renderer.render(scene, camera);
            renderer.autoClear = auto;
        }
        return { scene, camera, setWeapon, setColors, fire, update, render, muzzleNdc, set visible(v) { visible = v; }, get visible() { return visible; } };
    }
    return { create };
})();
