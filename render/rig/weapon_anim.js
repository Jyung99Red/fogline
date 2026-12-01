// Weapon motion shared by every view: recoil, reload, draw, an empty-click
// jolt, walk bob and turn sway, as plain numbers. A first-person view model
// and a third-person figure read the same pose, so a gun moves the same way
// in either view.
//
// Reusable: no three.js, no game rules. Drive it with fire / reload / draw
// (reload(d, true) holds the gun tilted for shell-by-shell loading: call
// insert() per shell and finish() at the end) and call update(dt) each
// frame, then read `pose`:
//   back   metres the gun moves toward the shooter (recoil, the rack)
//   up     metres up (negative when lowered for a reload or a draw)
//   side   metres to the shooter's right (walk sway)
//   pitch  radians muzzle up;  yaw  radians muzzle right;  roll  radians cant
//   mag    0..1 how far the magazine is out (reload)
//   lower  0..1 how far the gun is lowered out of sight (draw)
//   camPitch, camYaw  radians of view kick for a first-person camera
//   reloading  true while a reload plays
const WeaponAnim = (() => {
    const DEFAULTS = {
        kickBack: 0.06, kickPitch: 0.14, kickYaw: 0.04, kickRoll: 0.07,
        camPitch: 0.03, camYaw: 0.012,
        stiffness: 260, damping: 24, camStiffness: 120, camDamping: 19,
        bob: 0.018, bobRate: 1.7, turnSway: 0.0025
    };
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

    function spring(k, c) { return { x: 0, v: 0, k, c }; }
    function stepSpring(s, dt) { s.v += (-s.k * s.x - s.c * s.v) * dt; s.x += s.v * dt; }
    // An impulse that peaks at roughly `peak`.
    function kick(s, peak) { s.v += peak * Math.sqrt(s.k) * 1.6; }

    function create(opts = {}) {
        const o = { ...DEFAULTS, ...opts };
        const sp = {
            back: spring(o.stiffness, o.damping), pitch: spring(o.stiffness * 0.8, o.damping * 0.9),
            yaw: spring(o.stiffness * 0.7, o.damping * 0.9), roll: spring(o.stiffness * 0.7, o.damping * 0.9),
            camPitch: spring(o.camStiffness, o.camDamping), camYaw: spring(o.camStiffness, o.camDamping),
            turn: spring(70, 13)
        };
        const pose = { back: 0, up: 0, side: 0, pitch: 0, yaw: 0, roll: 0, mag: 0, lower: 0, camPitch: 0, camYaw: 0, reloading: false };
        let reload = null, draw = null, phase = 0, amp = 0;

        return {
            pose,
            // A shot; `strength` 1 is an ordinary rifle round.
            fire(strength = 1) {
                const r = () => Math.random() * 2 - 1;
                kick(sp.back, o.kickBack * strength);
                kick(sp.pitch, o.kickPitch * strength);
                kick(sp.yaw, o.kickYaw * strength * r());
                kick(sp.roll, o.kickRoll * strength * r());
                kick(sp.camPitch, o.camPitch * strength);
                kick(sp.camYaw, o.camYaw * strength * r());
            },
            reload(duration, hold = false) { reload = { t: 0, dur: Math.max(0.2, duration), hold, end: -1 }; },
            cancelReload() { reload = null; },
            // One shell pushed in (held reload).
            insert() { kick(sp.back, 0.02); kick(sp.roll, 0.05); kick(sp.pitch, -0.04); },
            // End a held reload: the gun comes back up with a pump.
            finish() { if (reload && reload.hold && reload.end < 0) reload.end = reload.t; },
            draw(duration) { draw = { t: 0, dur: Math.max(0.1, duration) }; reload = null; },
            empty() { kick(sp.pitch, -0.03); kick(sp.back, 0.01); },
            // speed01: 0 still .. 1 running; turn: radians/s the view turns.
            update(dt, speed01 = 0, turn = 0) {
                const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
                sp.turn.v += -turn * o.turnSway * 60 * dt;
                for (let i = 0; i < n; i++) for (const k in sp) stepSpring(sp[k], h);
                amp += (clamp(speed01, 0, 1) - amp) * Math.min(1, dt * 8);
                phase += dt * Math.PI * 2 * o.bobRate * (0.4 + amp * 0.8);
                let tilt = 0, mag = 0, rack = 0, lower = 0;
                if (reload && reload.hold) {
                    reload.t += dt;
                    const t = reload.t, e = reload.end;
                    tilt = smooth(0, 0.2, t) * (e >= 0 ? 1 - smooth(e, e + 0.25, t) : 1) * 0.8;
                    rack = e >= 0 && t < e + 0.3 ? Math.sin(Math.min(1, (t - e) / 0.3) * Math.PI) : 0;
                    if (e >= 0 && t > e + 0.3) reload = null;
                } else if (reload) {
                    reload.t += dt;
                    const p = Math.min(1, reload.t / reload.dur);
                    tilt = smooth(0, 0.18, p) * (1 - smooth(0.82, 1, p));
                    mag = p < 0.22 ? 0 : p < 0.38 ? smooth(0.22, 0.38, p) : p < 0.58 ? 1 : p < 0.72 ? 1 - smooth(0.58, 0.72, p) : 0;
                    rack = p > 0.8 && p < 0.93 ? Math.sin(((p - 0.8) / 0.13) * Math.PI) : 0;
                    if (p >= 1) reload = null;
                }
                if (draw) {
                    draw.t += dt;
                    const p = Math.min(1, draw.t / draw.dur);
                    lower = 1 - smooth(0, 1, p);
                    if (p >= 1) draw = null;
                }
                pose.back = sp.back.x + rack * 0.045;
                pose.up = -Math.abs(Math.sin(phase)) * o.bob * amp - tilt * 0.07 - lower * 0.3;
                pose.side = Math.sin(phase) * o.bob * 0.9 * amp;
                pose.pitch = sp.pitch.x + tilt * 0.3 - lower * 0.6;
                pose.yaw = sp.yaw.x + sp.turn.x;
                pose.roll = sp.roll.x + tilt * 0.75;
                pose.mag = mag; pose.lower = lower; pose.reloading = !!reload;
                pose.camPitch = sp.camPitch.x; pose.camYaw = sp.camYaw.x;
                return pose;
            }
        };
    }
    return { create, DEFAULTS };
})();
