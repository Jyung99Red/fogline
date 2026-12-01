// A first-person camera: yaw and pitch from look input, eye height, head
// bob, weapon view kick and trauma shake as rotation. Yaw uses the same
// convention as the top-down world: facing angle `a` looks along
// (cos a, 0, sin a), so a top-down game's aim angle drops straight in.
//
// Reusable: needs only a three.js PerspectiveCamera and numbers.
const FpsRig = (() => {
    const DEFAULTS = { fov: 75, eye: 1.6, near: 0.05, pitchLimit: 1.2, bob: 0.035, bobRate: 1.8, traumaDecay: 1.8, shake: 0.05 };
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

    function create(camera, opts = {}) {
        const o = { ...DEFAULTS, ...opts };
        const st = { yaw: 0, pitch: 0, trauma: 0, t: 0, phase: 0, amp: 0, lastYaw: 0, turn: 0 };
        camera.rotation.order = 'YXZ';
        return {
            options: o,
            get yaw() { return st.yaw; },
            get pitch() { return st.pitch; },
            // Turn rate of the last update, radians/s (for weapon sway).
            get turnRate() { return st.turn; },
            set(yaw, pitch = 0) { st.yaw = yaw; st.lastYaw = yaw; st.pitch = pitch; },
            // dYaw > 0 turns right, dPitch > 0 looks up.
            look(dYaw, dPitch) { st.yaw += dYaw; st.pitch = clamp(st.pitch + dPitch, -o.pitchLimit, o.pitchLimit); },
            addTrauma(x) { st.trauma = Math.min(1, st.trauma + x); },
            // Eye over (x, z). kick: { pitch, yaw } view kick in radians (e.g. WeaponAnim pose).
            update(x, z, dt, speed01 = 0, kick = null) {
                if (camera.fov !== o.fov || camera.near !== o.near) { camera.fov = o.fov; camera.near = o.near; camera.updateProjectionMatrix(); }
                st.t += dt;
                st.turn = dt > 0 ? (st.yaw - st.lastYaw) / dt : 0; st.lastYaw = st.yaw;
                st.amp += (clamp(speed01, 0, 1) - st.amp) * Math.min(1, dt * 8);
                st.phase += dt * Math.PI * 2 * o.bobRate * (0.4 + st.amp * 0.8);
                st.trauma = Math.max(0, st.trauma - o.traumaDecay * dt);
                const s = st.trauma * st.trauma * o.shake, t = st.t * 29;
                const bobY = -Math.abs(Math.sin(st.phase)) * o.bob * st.amp, bobX = Math.sin(st.phase) * o.bob * 0.5 * st.amp;
                const yaw = st.yaw + (kick ? kick.yaw : 0) + s * Math.sin(t * 1.3);
                camera.position.set(x - Math.sin(yaw) * bobX, o.eye + bobY, z + Math.cos(yaw) * bobX);
                camera.rotation.set(st.pitch + (kick ? kick.pitch : 0) + s * Math.sin(t * 1.7 + 1), -yaw - Math.PI / 2, s * Math.sin(t * 2.1) * 0.5);
            },
            // Facing as a unit vector in x-z.
            forward() { return { x: Math.cos(st.yaw), z: Math.sin(st.yaw) }; },
            // World move from stick/keys: forward > 0 ahead, strafe > 0 right.
            toWorld(forward, strafe) {
                const c = Math.cos(st.yaw), s = Math.sin(st.yaw);
                return { x: c * forward - s * strafe, z: s * forward + c * strafe };
            },
            // Where a world point lies around the view: radians, 0 = ahead (screen up), > 0 to the right.
            relativeAngle(fromX, fromZ, x, z) {
                let d = Math.atan2(z - fromZ, x - fromX) - st.yaw;
                d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
                return d;
            }
        };
    }
    return { create, DEFAULTS };
})();
