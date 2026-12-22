// Puts a gun and the hands that hold it where a WeaponAnim pose says:
// recoil and tilt of the gun, the bolt, the magazine in the well, in the
// hand or falling, and both hands on their way between the gun's anchors.
// The first-person view model and the figures seen from above share it.
//
// Everything is in one frame, the holder's: x right, y up, -z ahead (a
// camera, or a figure's chest). create(gun, opts): gun as Guns.make gives
// it; opts: { pouch, pouchR, throwBack, throwOut } points in that frame a
// hand goes to off the gun, `item(kind)` a mesh to show in the left hand
// ('frag' | 'smoke'), `wide` how much thicker than life the gun is drawn (1).
//   root   Object3D holding the gun: add it to the holder
//   place(pose, position, rotation, pivot, k)   the gun at rest at
//     `position` turned by `rotation` ([pitch, yaw, roll]) about `pivot`
//     (gun space), moved by the pose; its offsets are scaled by k
//   left, right   where the hands are after place() (Vector3, holder frame)
//   muzzle(out)   the bore's end, holder frame
const GunRig = (() => {
    function create(gun, opts) {
        const root = new THREE.Group(), g = gun.group, A = gun.anchors, D = gun.data;
        root.rotation.order = 'YXZ';
        root.add(g); g.scale.x = opts.wide || 1;
        const V = () => new THREE.Vector3(), toHolder = new THREE.Matrix4(), toGun = new THREE.Matrix4(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
        const left = V(), right = V(), ta = V(), tb = V(), tc = V();
        const FREE = ['pouch', 'pouchR', 'throwBack', 'throwOut'];
        // A second magazine, for the moments when there are two.
        let mag2 = null;
        if (gun.mag) { mag2 = gun.mag.clone(); mag2.visible = false; g.add(mag2); }

        // An anchor in gun space; one off the gun comes from the holder's frame.
        function anchor(name, out) {
            if (FREE.includes(name)) return out.fromArray(opts[name]).applyMatrix4(toGun);
            const a = A[name];
            if (a) { out.set(a[0], a[1], a[2]); return a[3] ? out.add(gun.bolt.position) : out; }
            switch (name) {
                case 'magwellLow': return shift(anchor('magwell', out), 0, -0.075, 0.012);
                case 'portLow': return shift(anchor('port', out), -0.012, -0.06, 0.02);
                case 'boltOff': return shift(anchor('bolt', out), 0, 0.03, 0.06);
                case 'boltUp': return shift(anchor('bolt', out), -0.015, 0.06, 0.02);
                case 'releaseOff': return shift(anchor('release', out), -0.05, -0.01, 0.01);
                case 'release': return anchor(A.bolt ? 'bolt' : 'gripL', out);
                case 'under': case 'side': { const y = gun.muzzle[1], z = (A.magwell || A.gripL)[2]; return name === 'under' ? out.set(0, y - 0.055, z) : out.set(-0.065, y - 0.005, z); }
                case 'gripL': return out.set(0, 0, -0.2);
            }
            return anchor('gripL', out);
        }
        const shift = (v, x, y, z) => { v.x += x; v.y += y; v.z += z; return v; };
        function hand(h, out) {
            anchor(h.a, out);
            if (h.t > 0 && h.b !== h.a) out.lerp(anchor(h.b, tb), h.t);
            return out;
        }

        function placeMag(obj, m, pose) {
            obj.visible = m.mode !== 'hidden' && !(m.mode === 'drop' && m.t >= 0.7);
            obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0);
            if (!obj.visible || m.mode === 'home') return;
            const held = m.mode === 'hand' ? pose.left : m.at;
            if (held) obj.position.add(hand(held, ta).sub(anchor('magwell', tc)));
            if (held && m.off) obj.position.add(ta.fromArray(m.off));
            if (m.mode === 'drop') {
                // Out of the well, then falling straight down whatever the gun's tilt.
                obj.position.y -= 0.3 * m.t; obj.rotation.x = 1.2 * m.t;
                obj.position.addScaledVector(ta.set(0, -1, 0).transformDirection(toGun), 4.9 * m.t * m.t);
            }
        }

        const item = {};
        function show(kind, pose) {
            for (const k in item) item[k].visible = false;
            if (gun.shell) gun.shell.visible = false;
            if (!kind) return;
            let it = kind === 'shell' ? gun.shell : item[kind];
            if (!it && kind !== 'shell' && opts.item) { it = item[kind] = opts.item(kind); g.add(it); }
            if (!it) return;
            it.visible = true;
            hand(pose.left, it.position); shift(it.position, 0.005, 0.03, -0.01);
        }

        function place(pose, position, rotation, pivot = null, k = 1) {
            const P = pivot || ta.set(0, 0, 0);
            g.position.copy(P).negate();
            root.position.copy(position).add(P);
            root.position.x += pose.x * k; root.position.y += pose.y * k; root.position.z += pose.z * k;
            root.rotation.set(rotation[0] + pose.pitch, rotation[1] + pose.yaw, rotation[2] + pose.roll);
            root.updateMatrix(); g.updateMatrix();
            toHolder.multiplyMatrices(root.matrix, g.matrix);
            toGun.copy(toHolder).invert();
            if (gun.bolt) {
                const lp = D.lift ? D.liftPart || 0.3 : 0, b = pose.bolt;
                gun.bolt.position.z = D.boltAt[2] + (lp ? Math.max(0, (b - lp) / (1 - lp)) : b) * D.travel;
                if (D.lift) gun.bolt.rotation.z = D.lift * Math.min(1, b / lp);
            }
            if (gun.mag) { placeMag(gun.mag, pose.mag, pose); placeMag(mag2, pose.mag2, pose); }
            show(pose.leftItem, pose);
            hand(pose.left, left).applyMatrix4(toHolder);
            hand(pose.right, right).applyMatrix4(toHolder);
        }
        return { gun, root, place, left, right, muzzle: out => out.fromArray(gun.muzzle).applyMatrix4(toHolder), turn: out => out.setFromRotationMatrix(m4.extractRotation(toHolder)) };
    }

    // A box from a to b, `w` thick (a sleeve): set on a mesh with a unit box along z.
    const d = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
    function stretch(mesh, a, b, w, h = w) {
        d.subVectors(b, a);
        const l = d.length() || 1e-4;
        mesh.position.copy(a).addScaledVector(d, 0.5);
        mesh.quaternion.setFromUnitVectors(Z, d.divideScalar(l));
        mesh.scale.set(w, h, l);
    }
    return { create, stretch };
})();
