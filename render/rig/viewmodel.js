// A first-person view model: arms and the held gun drawn in their own
// small scene over the world (so they never clip into walls), posed every
// frame from a WeaponAnim pose, with its own muzzle flash and light.
//
// Reusable: give it a three.js renderer and a gun factory
// `makeGun(type, mods)` returning an Object3D laid along +x with the grip
// at the origin. A child named 'mag' drops during reloads; a child named
// 'muzzle' (or the gun's far end) places the flash.
const Viewmodel = (() => {
    function create(renderer, opts) {
        const o = { fov: 58, sleeve: 0x3d8bff, skin: 0xe0b48a, scale: 0.55, base: { x: 0.19, y: -0.19, z: -0.4 }, ...opts };
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(o.fov, 1, 0.01, 10);
        scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x3a3228, 1.5));
        const sun = new THREE.DirectionalLight(0xfff4e0, 1.4); sun.position.set(-0.4, 1, 0.5); scene.add(sun);
        const flashLight = new THREE.PointLight(0xffb060, 0, 2.5, 2); scene.add(flashLight);

        const root = new THREE.Group(); scene.add(root);
        const pivot = new THREE.Group(); pivot.rotation.order = 'YXZ'; root.add(pivot);
        const holder = new THREE.Group(); holder.rotation.y = Math.PI / 2; holder.scale.setScalar(o.scale); pivot.add(holder);
        const sleeve = new THREE.MeshLambertMaterial({ color: o.sleeve }), skin = new THREE.MeshLambertMaterial({ color: o.skin });
        const arm = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
        // Arms live in gun space (+x forward), so they follow every recoil and reload.
        const right = new THREE.Group(); holder.add(right);
        const rf = arm(0.42, 0.11, 0.11, sleeve); rf.position.set(-0.22, -0.13, 0.08); rf.rotation.set(0, 0.35, 0.35); right.add(rf);
        const rh = arm(0.1, 0.1, 0.1, skin); rh.position.set(0.0, -0.06, 0.02); right.add(rh);
        const left = new THREE.Group(); holder.add(left);
        const lf = arm(0.46, 0.11, 0.11, sleeve); lf.position.set(0.12, -0.15, -0.2); lf.rotation.set(0, -0.7, 0.3); left.add(lf);
        const lh = arm(0.1, 0.1, 0.1, skin); lh.position.set(0.34, -0.07, -0.03); left.add(lh);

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

        let gun = null, mag = null, magY = 0, muzzle = new THREE.Vector3(), key = '', flashT = 0, visible = true, lowered = 0;
        const tmp = new THREE.Vector3();

        function setWeapon(type, mods = {}) {
            const k = type + '|' + Object.values(mods).join();
            if (k === key) return;
            key = k;
            if (gun) holder.remove(gun);
            gun = opts.makeGun(type, mods);
            holder.add(gun);
            mag = gun.getObjectByName('mag') || null; magY = mag ? mag.position.y : 0;
            const m = gun.getObjectByName('muzzle');
            if (m) muzzle.copy(m.position);
            else { const box = new THREE.Box3().setFromObject(gun); muzzle.set(box.max.x, 0.02, 0); }
        }
        function setColors(sleeveColor, skinColor) { sleeve.color.setHex(sleeveColor); if (skinColor !== undefined) skin.color.setHex(skinColor); }
        function fire() {
            flashT = 0.045;
            flash.material.rotation = Math.random() * Math.PI;
            const s = 0.16 + Math.random() * 0.08; flash.scale.set(s, s, s);
            flashLight.intensity = 3;
        }
        // pose: a WeaponAnim pose. aspect: screen width / height.
        function update(pose, dt, aspect) {
            if (camera.aspect !== aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); }
            root.position.set(o.base.x + pose.side, o.base.y + pose.up, o.base.z + pose.back);
            pivot.rotation.set(pose.pitch, -pose.yaw, pose.roll);
            if (mag) { mag.position.y = magY - pose.mag * 0.25; mag.visible = pose.mag < 0.9; }
            lowered = pose.lower;
            flashT = Math.max(0, flashT - dt);
            flash.visible = flashT > 0;
            if (flash.visible) {
                tmp.copy(muzzle); tmp.x += 0.08;
                holder.localToWorld(tmp);
                flash.position.copy(tmp); flashLight.position.copy(tmp);
            }
            flashLight.intensity = Math.max(0, flashLight.intensity - dt * 60);
        }
        // The muzzle in normalised screen coordinates (-1..1), to start effects there.
        function muzzleNdc() {
            scene.updateMatrixWorld();
            tmp.copy(muzzle); holder.localToWorld(tmp); tmp.project(camera);
            return { x: tmp.x, y: tmp.y };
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
