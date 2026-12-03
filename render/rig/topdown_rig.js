// A top-down follow camera: leans back by `tilt`, keeps `halfWidth`
// metres visible either side of the focus, leads the aim, and shakes
// (trauma squared) and kicks. With `radius` it also keeps that many metres
// in view in every direction round the focus, whatever the screen's shape
// (backing off as far as needed, the lead held back so the circle stays in
// view); a change of radius eases in. World axes: x right, z down the screen, y up.
//
// Reusable: needs only a three.js PerspectiveCamera and numbers.
const TopDownRig = (() => {
    const DEFAULTS = { fov: 38, tilt: 20, halfWidth: 15.5, radius: 0, radiusEase: 3, lookAhead: 4.2, follow: 9, maxTrauma: 1, traumaDecay: 1.6, shakeMove: 0.55, shakeRoll: 0.02 };
    const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

    function create(camera, opts = {}) {
        const o = { ...DEFAULTS, ...opts };
        const st = { x: 0, z: 0, trauma: 0, kx: 0, kz: 0, t: 0, r: 0, D: 0, ready: false };
        const half = () => Math.tan((o.fov / 2) * Math.PI / 180), aspect = () => Math.max(0.6, camera.aspect);
        const distance = (halfWidth = o.halfWidth) => halfWidth / (half() * aspect());
        // Ground seen round the point looked at, per metre of camera distance:
        // to the sides (on that point's row), up the screen, and down it (the near edge, the shortest when tilted).
        function reach() {
            const t = (o.tilt * Math.PI) / 180, f = (o.fov / 2) * Math.PI / 180;
            return { side: half() * aspect(), top: Math.cos(t) * Math.tan(Math.min(t + f, 1.5)) - Math.sin(t), bottom: Math.sin(t) - Math.cos(t) * Math.tan(t - f) };
        }
        return {
            options: o,
            snap() { st.ready = false; st.r = 0; },
            addTrauma(x) { st.trauma = Math.min(o.maxTrauma, st.trauma + x); },
            // Push the camera against the shot direction (dx, dz).
            kick(dx, dz, amount) { st.kx -= dx * amount; st.kz -= dz * amount; },
            // focus (fx, fz); aim angle and how far (0..1+) to lead it.
            // `over` may override follow, lookAhead, halfWidth and radius for this call.
            update(fx, fz, aim, aimDist, dt, over = {}) {
                const follow = over.follow ?? o.follow, lead = (over.lookAhead ?? o.lookAhead) * aimDist, R = over.radius ?? o.radius;
                st.r = st.r > 0 && R > 0 ? st.r + (R - st.r) * damp(o.radiusEase, dt) : R;
                const k3 = reach();
                st.D = Math.max(distance(over.halfWidth), st.r > 0 ? st.r / Math.min(k3.side, k3.top, k3.bottom) : 0);
                let lx = Math.cos(aim) * lead, lz = Math.sin(aim) * lead;
                if (st.r > 0) {
                    const side = k3.side * st.D, top = k3.top * st.D, bottom = k3.bottom * st.D;
                    lx = clamp(lx, Math.min(0, st.r - side), Math.max(0, side - st.r));
                    // +z is down the screen: leading down leaves less above the focus, leading up less below it.
                    lz = clamp(lz, Math.min(0, st.r - bottom), Math.max(0, top - st.r));
                }
                const ax = fx + lx, az = fz + lz;
                if (!st.ready) { st.x = ax; st.z = az; st.ready = true; }
                const k = damp(follow, dt);
                st.x += (ax - st.x) * k; st.z += (az - st.z) * k;
                st.t += dt;
                st.trauma = Math.max(0, st.trauma - o.traumaDecay * dt);
                const s = st.trauma * st.trauma, t = st.t * 31;
                const sx = s * o.shakeMove * (Math.sin(t * 1.13) + Math.sin(t * 2.71) * 0.5), sz = s * o.shakeMove * (Math.sin(t * 1.37 + 2) + Math.sin(t * 2.33) * 0.5);
                const kk = damp(18, dt); st.kx -= st.kx * kk; st.kz -= st.kz * kk;
                const D = st.D, tilt = (o.tilt * Math.PI) / 180, px = st.x + sx + st.kx, pz = st.z + sz + st.kz;
                if (camera.fov !== o.fov || camera.near !== 1) { camera.fov = o.fov; camera.near = 1; camera.updateProjectionMatrix(); }
                camera.position.set(px, D * Math.cos(tilt), pz + D * Math.sin(tilt));
                camera.rotation.set(0, 0, 0);
                camera.lookAt(px, 0, pz);
                camera.rotateZ(s * o.shakeRoll * Math.sin(t * 1.9) * 10);
            },
            // Metres per screen pixel at the focus, for a screen `height` pixels tall.
            metresPerPixel(height) { return (2 * (st.D || distance()) * half()) / height; },
            // Screen direction (radians, 0 = right, clockwise) from the focus to a world point: x and z map straight to the screen.
            screenAngle(fromX, fromZ, x, z) { return Math.atan2(z - fromZ, x - fromX); }
        };
    }
    return { create, DEFAULTS };
})();
