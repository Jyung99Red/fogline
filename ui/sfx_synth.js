// The game's sounds built as sample arrays, once, after the first tap:
// every gun's report in layers (the supersonic snap, the muzzle blast, the
// body and low thump, its action cycling), suppressed shots, rounds passing
// and striking, footsteps by surface, hits, gun handling for reloads, an
// explosion, and two reverb impulse responses (open ground and a room).
// Pure maths: no WebAudio and no DOM, so it runs in Node as well.
// ui/sfx.js turns the arrays into AudioBuffers and mixes them.
const SfxSynth = (() => {
    const TAU = Math.PI * 2;
    const rnd = () => Math.random() * 2 - 1;
    // `v` give or take a share `k` of it.
    const jit = (v, k) => v * (1 + rnd() * k);

    // ---- DSP on plain arrays ----
    // Biquad filter (RBJ cookbook) over `a` in place: 'lp', 'hp' or 'bp'
    // (band-pass, 0 dB at the peak). With `to` the frequency glides
    // exponentially from `f` to `to` over the length of the array.
    function filter(a, sr, type, f, q = 0.707, to = 0) {
        let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        const set = fc => {
            const w = (TAU * Math.min(Math.max(fc, 10), sr * 0.45)) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), n = 1 / (1 + al);
            if (type === 'lp') { b0 = ((1 - cs) / 2) * n; b1 = (1 - cs) * n; b2 = b0; }
            else if (type === 'hp') { b0 = ((1 + cs) / 2) * n; b1 = -(1 + cs) * n; b2 = b0; }
            else { b0 = al * n; b1 = 0; b2 = -al * n; }
            a1 = -2 * cs * n; a2 = (1 - al) * n;
        };
        set(f);
        const len = a.length, k = to ? Math.log(to / f) / len : 0;
        for (let i = 0; i < len; i++) {
            if (to && (i & 31) === 0) set(f * Math.exp(k * i));
            const x = a[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1; x1 = x; y2 = y1; y1 = y; a[i] = y;
        }
        return a;
    }
    function scaleRms(a) {
        let s = 0;
        for (let i = 0; i < a.length; i++) s += a[i] * a[i];
        const r = Math.sqrt(s / a.length) || 1;
        for (let i = 0; i < a.length; i++) a[i] /= r;
        return a;
    }
    // Soft clipping: loud parts squashed, so the report stays fat for longer.
    function drive(a, k) {
        const n = Math.tanh(k);
        for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * k) / n;
        return a;
    }
    function gain(a, g) { for (let i = 0; i < a.length; i++) a[i] *= g; return a; }
    function normalize(a, peak = 0.9) {
        let m = 0;
        for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
        return m > 0 ? gain(a, peak / m) : a;
    }
    function fadeOut(a, sr, sec = 0.012) {
        const n = Math.min(a.length, Math.ceil(sec * sr));
        for (let i = 0; i < n; i++) a[a.length - 1 - i] *= i / n;
        return a;
    }
    const finish = (a, sr, peak) => normalize(fadeOut(filter(a, sr, 'hp', 22), sr), peak);
    function mix(out, src, at, sr, g = 1) {
        const i0 = Math.floor(at * sr), n = Math.min(src.length, out.length - i0);
        for (let i = 0; i < n; i++) out[i0 + i] += src[i] * g;
        return out;
    }

    // ---- building blocks, each added into `out` from time `at` (seconds) ----
    // Filtered noise: a linear `attack`, an optional `hold`, then an
    // exponential decay with time constant `tau`. `order` filter passes;
    // `to` glides the filter; `grain` chops it into 1.5 ms grains, that share
    // of them loud (grit, gravel, leaves).
    function burst(out, sr, at, o) {
        const i0 = Math.floor(at * sr), attack = o.attack ?? 0.0003, hold = o.hold || 0;
        const len = Math.min(out.length - i0, Math.ceil((o.len || attack + hold + o.tau * 7) * sr));
        if (len <= 2) return;
        const a = new Float32Array(len);
        for (let i = 0; i < len; i++) a[i] = rnd();
        if (o.type) for (let k = 0; k < (o.order || 1); k++) filter(a, sr, o.type, o.f, o.q ?? 0.707, o.to);
        scaleRms(a);
        const atk = Math.max(1, attack * sr), hd = hold * sr, dec = o.tau * sr, amp = o.amp ?? 1, gn = Math.round(0.0015 * sr);
        let g = 1;
        for (let i = 0; i < len; i++) {
            if (o.grain && i % gn === 0) g = Math.random() < o.grain ? 1 : 0.12;
            const e = i < atk ? i / atk : i < atk + hd ? 1 : Math.exp(-(i - atk - hd) / dec);
            out[i0 + i] += a[i] * e * amp * g;
        }
    }
    // A sine falling from `f` to `to` (time constant `fall`): the thump you feel.
    function thump(out, sr, at, o) {
        const i0 = Math.floor(at * sr), len = Math.min(out.length - i0, Math.ceil(o.tau * 7 * sr)), fall = o.fall || 0.025, atk = o.attack || 0.0006;
        let ph = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr, f = o.to + (o.f - o.to) * Math.exp(-t / fall);
            ph += (TAU * f) / sr;
            out[i0 + i] += Math.sin(ph) * Math.min(1, t / atk) * Math.exp(-t / o.tau) * o.amp;
        }
    }
    // Struck metal: damped sines at `fs` Hz with amplitudes `amps`; higher ones die sooner.
    function ring(out, sr, at, fs, amps, tau, amp = 1) {
        const i0 = Math.floor(at * sr);
        fs.forEach((f, k) => {
            const tk = tau / (1 + k * 0.45), len = Math.min(out.length - i0, Math.ceil(tk * 7 * sr)), ph = Math.random() * TAU, w = (TAU * f) / sr, atk = 0.0002 * sr;
            for (let i = 0; i < len; i++) out[i0 + i] += Math.sin(ph + w * i) * (amps[k] ?? 0.2) * amp * Math.exp(-i / (tk * sr)) * Math.min(1, i / atk);
        });
    }
    // The N-wave of a supersonic bullet or a blast front: a sharp push and pull.
    function snap(out, sr, at, dur, amp) {
        const i0 = Math.floor(at * sr), n = Math.max(2, Math.round(dur * sr));
        for (let i = 0; i <= n && i0 + i < out.length; i++) out[i0 + i] += amp * (1 - (2 * i) / n);
    }

    // ---- guns ----
    // Each recipe: the snap, the crack (high noise, a millisecond or two), the
    // blast (mid band), the body (low noise), the thump (falling sine), a
    // little air after; `pre` and `drive` set how hard it is squashed.
    // `mech`: the action cycling as the shooter hears it, as [time, level,
    // pitch] hits; `pump` racks a pump after the shot. `supHz`: the pitch of
    // the suppressed "thwip"; `supersonic` rounds keep a small crack.
    const GUNS = {
        pistol: {
            len: 0.35, snap: 0.5, crack: 1, crackHz: 3200, crackT: 0.0012, blast: 1, blastHz: 2000, blastT: 0.008,
            body: 0.6, bodyHz: 1300, bodyT: 0.028, thump: 0.8, thumpHz: 160, thumpTo: 62, thumpT: 0.04, air: 0.1, airT: 0.06, pre: 0.5, drive: 2.4,
            mech: { hits: [[0.018, 1, 1.15], [0.05, 0.6, 1.3]], ring: [2400, 3900, 5800], ringT: 0.018 }, supHz: 1300
        },
        smg: {
            len: 0.3, snap: 0.3, crack: 0.9, crackHz: 3600, crackT: 0.001, blast: 1, blastHz: 1800, blastT: 0.007,
            body: 0.65, bodyHz: 1400, bodyT: 0.024, thump: 0.75, thumpHz: 145, thumpTo: 60, thumpT: 0.032, air: 0.08, airT: 0.05, pre: 0.5, drive: 2.5,
            mech: { hits: [[0.012, 0.8, 1.1], [0.04, 0.5, 1.25]], ring: [2200, 3600, 5400], ringT: 0.015 }, supHz: 1200
        },
        rifle: {
            len: 0.45, snap: 1, supersonic: true, crack: 1.2, crackHz: 2900, crackT: 0.0013, blast: 1.05, blastHz: 1350, blastT: 0.01,
            body: 0.8, bodyHz: 950, bodyT: 0.042, thump: 1.1, thumpHz: 118, thumpTo: 46, thumpT: 0.06, air: 0.12, airT: 0.1, pre: 0.5, drive: 2.8,
            mech: { hits: [[0.014, 1, 1], [0.05, 0.7, 1.1]], ring: [1900, 3100, 4600, 6300], ringT: 0.02 }, supHz: 1050
        },
        shotgun: {
            len: 0.6, snap: 0.25, crack: 0.8, crackHz: 2500, crackT: 0.0016, blast: 1.15, blastHz: 900, blastQ: 0.6, blastT: 0.017,
            body: 1.05, bodyHz: 650, bodyT: 0.085, thump: 1.35, thumpHz: 96, thumpTo: 36, thumpT: 0.11, air: 0.16, airT: 0.18, pre: 0.45, drive: 3,
            mech: { pump: [0.3, 0.44] }, supHz: 800
        },
        marksman: {
            len: 0.6, snap: 1.3, supersonic: true, crack: 1.4, crackHz: 2700, crackT: 0.0016, blast: 1.15, blastHz: 1100, blastT: 0.014,
            body: 0.95, bodyHz: 820, bodyT: 0.065, thump: 1.35, thumpHz: 104, thumpTo: 40, thumpT: 0.095, air: 0.15, airT: 0.16, pre: 0.45, drive: 3,
            mech: { hits: [[0.016, 1.1, 0.85], [0.06, 0.8, 0.95]], ring: [1600, 2700, 4000, 5600], ringT: 0.026 }, supHz: 950
        }
    };

    // One report; every call comes out a little different (a variant).
    function gunshot(p, sr) {
        const out = new Float32Array(Math.ceil(p.len * sr));
        if (p.snap) snap(out, sr, 0, 0.0005, p.snap * jit(1, 0.1));
        burst(out, sr, 0, { type: 'hp', f: jit(p.crackHz, 0.1), order: 2, amp: p.crack, attack: 0.0001, tau: p.crackT });
        burst(out, sr, 0, { type: 'bp', f: jit(p.blastHz, 0.12), q: p.blastQ || 0.8, amp: p.blast, attack: 0.0003, tau: jit(p.blastT, 0.1) });
        burst(out, sr, 0.0005, { type: 'lp', f: jit(p.bodyHz, 0.1), order: 2, amp: p.body, attack: 0.001, tau: jit(p.bodyT, 0.1) });
        thump(out, sr, 0, { f: jit(p.thumpHz, 0.08), to: p.thumpTo, amp: p.thump, tau: jit(p.thumpT, 0.1) });
        if (p.air) burst(out, sr, 0.004, { type: 'lp', f: 2500, amp: p.air, attack: 0.01, tau: p.airT });
        drive(gain(out, p.pre), p.drive);
        return finish(out, sr, 0.95);
    }
    // The same gun through a suppressor: a "thwip", gas hiss and a soft thump.
    function suppressed(p, sr) {
        const out = new Float32Array(Math.ceil(0.3 * sr));
        if (p.supersonic) {
            snap(out, sr, 0, 0.0004, 0.45);
            burst(out, sr, 0, { type: 'hp', f: 3500, order: 2, amp: 0.45, attack: 0.0001, tau: 0.0012 });
        }
        burst(out, sr, 0, { type: 'bp', f: jit(p.supHz, 0.1), q: 1.1, amp: 1, attack: 0.0006, tau: 0.011 });
        burst(out, sr, 0.001, { type: 'hp', f: 4500, amp: 0.25, attack: 0.002, tau: 0.02 });
        burst(out, sr, 0, { type: 'lp', f: 700, order: 2, amp: 0.6, attack: 0.001, tau: 0.03 });
        thump(out, sr, 0, { f: p.thumpHz * 0.8, to: p.thumpTo, amp: 0.6, tau: p.thumpT * 0.5 });
        drive(gain(out, 0.5), 1.6);
        return finish(out, sr, 0.9);
    }
    // The action cycling, as the shooter hears it (a pump gun racks its pump).
    function action(p, sr) {
        const m = p.mech;
        if (m.pump) {
            const out = new Float32Array(Math.ceil((m.pump[1] + 0.2) * sr));
            mix(out, handling(sr, 'pumpBack'), m.pump[0], sr, 0.9);
            mix(out, handling(sr, 'pumpHome'), m.pump[1], sr, 1);
            return finish(out, sr, 0.9);
        }
        const out = new Float32Array(Math.ceil(0.16 * sr));
        for (const [at, amp, tone] of m.hits) {
            burst(out, sr, at, { type: 'hp', f: 2500, amp: amp * 0.6, attack: 0.0001, tau: 0.0015 });
            burst(out, sr, at, { type: 'bp', f: 1600 * tone, q: 1.5, amp: amp * 0.5, attack: 0.0003, tau: 0.008 });
            ring(out, sr, at, m.ring.map(f => jit(f * tone, 0.03)), [1, 0.6, 0.4, 0.25], m.ringT, amp * 0.35);
        }
        return finish(drive(out, 1.4), sr, 0.9);
    }
    // A bright tick under the report when the magazine is nearly empty.
    function lowAmmo(sr) {
        const out = new Float32Array(Math.ceil(0.12 * sr));
        ring(out, sr, 0.01, [jit(5200, 0.02), 7900, 11000], [1, 0.5, 0.3], 0.05);
        return finish(out, sr, 0.8);
    }
    // Spent brass on the floor; a shotgun hull is duller.
    function casing(sr, hull) {
        const out = new Float32Array(Math.ceil(0.35 * sr));
        const hops = hull ? [[0, 1], [0.11, 0.45]] : [[0, 1], [0.085, 0.55], [0.14, 0.3], [0.18, 0.15]];
        for (const [at, a] of hops) {
            const t = at * jit(1, 0.15);
            if (hull) {
                burst(out, sr, t, { type: 'lp', f: 900, amp: a, attack: 0.0005, tau: 0.012 });
                ring(out, sr, t, [jit(620, 0.05), jit(1150, 0.05)], [1, 0.5], 0.03, a * 0.6);
            } else {
                burst(out, sr, t, { type: 'hp', f: 6000, amp: a * 0.4, attack: 0.0001, tau: 0.001 });
                ring(out, sr, t, [jit(4100, 0.05), jit(6300, 0.05), jit(9200, 0.05)], [1, 0.6, 0.4], 0.04, a);
            }
        }
        return finish(out, sr, 0.8);
    }

    // ---- rounds passing and striking ----
    // A supersonic round going past: a sharp snap, then a brief hiss.
    function crackBy(sr) {
        const out = new Float32Array(Math.ceil(0.25 * sr));
        snap(out, sr, 0, 0.0004, 1);
        burst(out, sr, 0, { type: 'hp', f: 3000, order: 2, amp: 1, attack: 0.0001, tau: 0.002 });
        burst(out, sr, 0, { type: 'bp', f: jit(2400, 0.1), q: 0.8, amp: 0.4, attack: 0.0005, tau: 0.02 });
        burst(out, sr, 0.002, { type: 'hp', f: 1500, amp: 0.15, attack: 0.01, tau: 0.06 });
        return finish(drive(out, 2), sr, 0.9);
    }
    // A slower round going past: a falling whistle of air.
    function whiz(sr) {
        const out = new Float32Array(Math.ceil(0.24 * sr));
        burst(out, sr, 0, { type: 'bp', f: jit(3200, 0.1), to: 900, q: 4, amp: 1, attack: 0.07, tau: 0.05, len: 0.22 });
        burst(out, sr, 0, { type: 'hp', f: 5000, amp: 0.2, attack: 0.06, tau: 0.03 });
        return finish(out, sr, 0.8);
    }
    // A round striking a wall (a hard crack and grit) or a crate (a hollow knock).
    function impact(sr, kind) {
        const out = new Float32Array(Math.ceil(0.3 * sr));
        if (kind === 'wood') {
            burst(out, sr, 0, { type: 'hp', f: 2500, amp: 0.6, attack: 0.0001, tau: 0.001 });
            burst(out, sr, 0, { type: 'bp', f: jit(700, 0.1), q: 3, amp: 1, attack: 0.0003, tau: 0.03 });
            ring(out, sr, 0, [jit(420, 0.05), jit(1150, 0.05)], [1, 0.5], 0.045, 0.5);
            burst(out, sr, 0.004, { type: 'bp', f: 3000, q: 1, amp: 0.25, attack: 0.001, tau: 0.02, grain: 0.3 });
        } else {
            burst(out, sr, 0, { type: 'hp', f: 3000, order: 2, amp: 1, attack: 0.0001, tau: 0.0015 });
            burst(out, sr, 0, { type: 'bp', f: jit(1900, 0.15), q: 0.9, amp: 0.8, attack: 0.0003, tau: 0.012 });
            burst(out, sr, 0, { type: 'lp', f: 500, amp: 0.5, attack: 0.001, tau: 0.03 });
            burst(out, sr, 0.01, { type: 'bp', f: 4000, q: 0.7, amp: 0.3, attack: 0.005, tau: 0.05, grain: 0.25 });
        }
        return finish(drive(out, 1.5), sr, 0.9);
    }
    function explosion(sr) {
        const out = new Float32Array(Math.ceil(2 * sr));
        snap(out, sr, 0, 0.001, 1.5);
        burst(out, sr, 0, { type: 'hp', f: 1500, amp: 1, attack: 0.0002, tau: 0.01 });
        burst(out, sr, 0, { type: 'lp', f: 3000, to: 150, amp: 1.6, attack: 0.002, tau: 0.35, len: 1.9 });
        thump(out, sr, 0, { f: 70, to: 26, fall: 0.12, amp: 2, attack: 0.002, tau: 0.5 });
        burst(out, sr, 0.08, { type: 'bp', f: 2500, q: 0.8, amp: 0.35, attack: 0.05, tau: 0.35, grain: 0.12 });
        drive(gain(out, 0.4), 2.5);
        return finish(out, sr, 0.95);
    }

    // ---- bodies ----
    // Footsteps: 'ground' (a heel thud, then grit), 'indoor' (heel and toe on
    // a hard floor), 'bush' (leaves), 'shuffle' (a zombie dragging its feet), 'heavy' (the brute).
    function step(sr, surface) {
        const out = new Float32Array(Math.ceil(0.25 * sr));
        switch (surface) {
            case 'indoor':
                burst(out, sr, 0, { type: 'bp', f: jit(1700, 0.15), q: 1.8, amp: 0.8, attack: 0.0005, tau: 0.006 });
                burst(out, sr, 0, { type: 'lp', f: 450, order: 2, amp: 1, attack: 0.001, tau: 0.018 });
                burst(out, sr, jit(0.055, 0.2), { type: 'bp', f: jit(2400, 0.15), q: 1.5, amp: 0.35, attack: 0.0005, tau: 0.006 });
                break;
            case 'bush':
                burst(out, sr, 0, { type: 'bp', f: jit(3500, 0.2), q: 0.6, amp: 0.8, attack: 0.02, tau: 0.05, grain: 0.45 });
                burst(out, sr, 0, { type: 'lp', f: 350, amp: 0.7, attack: 0.002, tau: 0.02 });
                break;
            case 'shuffle':
                burst(out, sr, 0, { type: 'bp', f: jit(800, 0.2), q: 0.7, amp: 0.8, attack: 0.03, tau: 0.05, grain: 0.5 });
                burst(out, sr, 0.02, { type: 'lp', f: 300, amp: 0.8, attack: 0.003, tau: 0.03 });
                break;
            case 'heavy':
                thump(out, sr, 0, { f: 75, to: 35, fall: 0.04, amp: 1.4, attack: 0.002, tau: 0.09 });
                burst(out, sr, 0, { type: 'lp', f: 250, amp: 1, attack: 0.002, tau: 0.06 });
                burst(out, sr, 0.005, { type: 'bp', f: 1800, q: 0.8, amp: 0.3, attack: 0.003, tau: 0.03, grain: 0.3 });
                break;
            default:
                burst(out, sr, 0, { type: 'lp', f: jit(380, 0.15), order: 2, amp: 1, attack: 0.0015, tau: 0.02 });
                thump(out, sr, 0, { f: 90, to: 55, amp: 0.35, tau: 0.02 });
                burst(out, sr, jit(0.03, 0.3), { type: 'bp', f: jit(2600, 0.2), q: 0.7, amp: 0.55, attack: 0.002, tau: 0.028, grain: 0.35 });
        }
        return finish(out, sr, 0.9);
    }
    // A round into flesh: a slap and a wet squelch; a kill lands heavier.
    function flesh(sr, kill) {
        const out = new Float32Array(Math.ceil(0.35 * sr));
        burst(out, sr, 0, { type: 'lp', f: 1400, amp: 1, attack: 0.0005, tau: 0.01 });
        burst(out, sr, 0.002, { type: 'bp', f: jit(1000, 0.15), to: 220, q: 2.5, amp: 0.8, attack: 0.004, tau: 0.035, len: 0.12 });
        thump(out, sr, 0, { f: 130, to: 60, amp: 0.6, tau: 0.03 });
        if (kill) {
            thump(out, sr, 0.004, { f: 95, to: 40, amp: 1, tau: 0.09 });
            burst(out, sr, 0.004, { type: 'lp', f: 600, amp: 0.6, attack: 0.005, tau: 0.08 });
        }
        return finish(drive(out, 1.6), sr, 0.9);
    }
    // A round on body armour: a struck plate.
    function plate(sr) {
        const out = new Float32Array(Math.ceil(0.4 * sr));
        burst(out, sr, 0, { type: 'hp', f: 3000, amp: 0.8, attack: 0.0001, tau: 0.001 });
        ring(out, sr, 0, [jit(1250, 0.05), jit(2350, 0.05), jit(3700, 0.05), jit(5200, 0.05)], [1, 0.7, 0.5, 0.35], 0.09, 0.6);
        burst(out, sr, 0, { type: 'bp', f: 1800, q: 1, amp: 0.4, attack: 0.0003, tau: 0.01 });
        return finish(out, sr, 0.9);
    }
    // The hit tick (you hit someone), and the heavier one for a kill.
    function tick(sr, kill) {
        const out = new Float32Array(Math.ceil((kill ? 0.35 : 0.07) * sr));
        if (kill) {
            thump(out, sr, 0, { f: 190, to: 110, fall: 0.03, amp: 1, tau: 0.045 });
            burst(out, sr, 0, { type: 'bp', f: 2600, q: 1, amp: 0.6, attack: 0.0002, tau: 0.004 });
            ring(out, sr, 0.004, [1560, 2340, 3900], [1, 0.5, 0.25], 0.12, 0.55);
        } else {
            burst(out, sr, 0, { type: 'bp', f: jit(3200, 0.04), q: 1.2, amp: 1, attack: 0.0002, tau: 0.0035 });
            ring(out, sr, 0, [2900, 4400], [1, 0.4], 0.01, 0.5);
        }
        return finish(out, sr, kill ? 0.85 : 0.8);
    }
    // You were hit: a dull blow.
    function hurt(sr) {
        const out = new Float32Array(Math.ceil(0.35 * sr));
        burst(out, sr, 0, { type: 'lp', f: 260, order: 2, amp: 1, attack: 0.002, tau: 0.04 });
        thump(out, sr, 0, { f: 85, to: 40, amp: 1, tau: 0.07 });
        burst(out, sr, 0, { type: 'bp', f: 1200, q: 1, amp: 0.25, attack: 0.001, tau: 0.01 });
        return finish(drive(out, 1.5), sr, 0.9);
    }

    // ---- gun handling ----
    // 'magOut', 'magIn', 'boltBack', 'boltHome', 'slide' (a pistol slide
    // going home), 'shellIn', 'pumpBack', 'pumpHome', 'dry' (the hammer on an
    // empty chamber), 'draw' (a gun brought up).
    function handling(sr, what) {
        const out = new Float32Array(Math.ceil(0.3 * sr));
        const click = (at, f, amp) => burst(out, sr, at, { type: 'hp', f, amp, attack: 0.0001, tau: 0.0012 });
        const clack = (at, f, amp, tau = 0.012) => burst(out, sr, at, { type: 'bp', f, q: 1.4, amp, attack: 0.0003, tau });
        const metal = (at, fs, amp, tau = 0.025) => ring(out, sr, at, fs.map(f => jit(f, 0.03)), [1, 0.6, 0.4, 0.25], tau, amp);
        const slide = (at, dur, f, amp) => burst(out, sr, at, { type: 'bp', f, q: 0.9, amp, attack: dur * 0.4, tau: dur * 0.3, grain: 0.5 });
        const knock = (at, f, amp, tau = 0.015) => burst(out, sr, at, { type: 'lp', f, amp, attack: 0.0008, tau });
        switch (what) {
            case 'magOut': click(0, 3000, 0.7); metal(0, [2100, 3400, 5200], 0.3); slide(0.01, 0.07, 1400, 0.45); break;
            case 'magIn': slide(0, 0.05, 1200, 0.35); knock(0.045, 900, 0.9, 0.012); click(0.047, 2500, 1); metal(0.047, [1700, 2900, 4300], 0.45); break;
            case 'boltBack': click(0, 2500, 0.6); slide(0, 0.06, 1800, 0.5); metal(0.05, [1500, 2600, 4100], 0.5); clack(0.05, 1300, 0.6); break;
            case 'boltHome': clack(0, 1100, 1, 0.015); click(0, 2200, 0.9); metal(0, [1300, 2200, 3600, 5000], 0.6, 0.035); knock(0, 500, 0.6, 0.02); break;
            case 'slide': slide(0, 0.03, 2200, 0.3); clack(0.03, 1500, 0.9); click(0.03, 3000, 0.8); metal(0.03, [2300, 3900, 5800], 0.5); break;
            case 'shellIn': slide(0, 0.04, 1500, 0.35); clack(0.035, 900, 0.8); knock(0.035, 700, 0.6); break;
            case 'pumpBack': slide(0, 0.08, 1100, 0.5); clack(0.075, 800, 0.8); metal(0.075, [1100, 1900, 3200], 0.45); break;
            case 'pumpHome': slide(0, 0.05, 1300, 0.4); clack(0.05, 1000, 1, 0.015); click(0.05, 2600, 0.8); metal(0.05, [1250, 2100, 3500], 0.6, 0.03); break;
            case 'dry': click(0, 3500, 1); metal(0, [3100, 4700, 6900], 0.35, 0.012); break;
            case 'draw':
                burst(out, sr, 0, { type: 'bp', f: 700, q: 0.5, amp: 0.3, attack: 0.04, tau: 0.04, grain: 0.6 });
                slide(0, 0.12, 2500, 0.25); clack(0.12, 1400, 0.6); click(0.12, 2800, 0.5); metal(0.12, [1800, 3100], 0.3);
                break;
        }
        return finish(out, sr, 0.85);
    }

    // ---- reverb ----
    // A stereo impulse response: discrete echoes (`early`: [time, level,
    // side -1 left / 1 right / 0 both]) over a diffuse tail that starts at
    // `pre`, rises over `rise`, decays with time constant `tau` and darkens
    // from `lpFrom` to `lpTo` Hz. Each channel carries unit energy.
    const ROOMS = {
        open: {
            len: 2.2, pre: 0.012, rise: 0.06, tau: 0.38, lpFrom: 5000, lpTo: 450,
            early: [[0.038, 0.55, -1], [0.071, 0.45, 1], [0.115, 0.4, -1], [0.16, 0.3, 1], [0.23, 0.22, -1], [0.31, 0.16, 1], [0.42, 0.1, 0]]
        },
        room: {
            len: 0.9, pre: 0.002, rise: 0.008, tau: 0.11, lpFrom: 7000, lpTo: 1500,
            early: [[0.006, 0.7, -1], [0.011, 0.6, 1], [0.017, 0.5, 1], [0.023, 0.45, -1], [0.031, 0.35, 0], [0.042, 0.3, 1], [0.055, 0.25, -1]]
        }
    };
    function reverb(sr, o) {
        const n = Math.ceil(o.len * sr), chans = [new Float32Array(n), new Float32Array(n)];
        chans.forEach((a, c) => {
            let y = 0, k = 0;
            for (let i = 0; i < n; i++) {
                const t = i / sr;
                if ((i & 63) === 0) k = 1 - Math.exp((-TAU * o.lpFrom * Math.pow(o.lpTo / o.lpFrom, t / o.len)) / sr);
                y += (rnd() - y) * k;
                a[i] = t < o.pre ? 0 : y * Math.min(1, (t - o.pre) / o.rise) * Math.exp(-(t - o.pre) / o.tau);
            }
            for (const [t, g, side] of o.early) {
                const lvl = side === 0 || (side > 0) === (c === 1) ? g : g * 0.35;
                burst(a, sr, t * jit(1, 0.04), { type: 'lp', f: 3000, amp: lvl, attack: 0.0005, tau: 0.004 });
            }
            let e = 0;
            for (let i = 0; i < n; i++) e += a[i] * a[i];
            gain(fadeOut(a, sr, 0.05), 1 / Math.sqrt(e || 1));
        });
        return chans;
    }

    return {
        GUNS, ROOMS, gunshot, suppressed, action, lowAmmo, casing, crackBy, whiz, impact, explosion,
        step, flesh, plate, tick, hurt, handling, reverb,
        // The DSP itself, for anyone building more sounds.
        filter, burst, thump, ring, snap, drive, normalize, mix
    };
})();
