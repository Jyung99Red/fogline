// Procedural sound with WebAudio: guns, hits, footsteps (panned and faded
// by where they come from, so you can hear direction), zombies, blasts,
// UI. No sound files.
const Sfx = (() => {
    let ctx = null, master = null, noiseBuf = null, enabled = true, volume = 0.8;
    const listener = { x: 0, z: 0 };
    let budget = 0, budgetT = 0;

    function unlock() {
        if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { enabled = false; return; }
        ctx = new AC();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.2;
        master = ctx.createGain(); master.gain.value = volume;
        master.connect(comp); comp.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    function setVolume(v) { volume = v; if (master) master.gain.value = v; }
    let muted = false;
    function setMuted(on) { muted = on; }
    function setListener(x, z) { listener.x = x; listener.z = z; }

    // Output chain for a sound at (x, z): gain by distance, pan by side.
    function out(x, z, vol = 1, range = 30) {
        const g = ctx.createGain();
        let gain = vol, pan = 0;
        if (x !== undefined) {
            const dx = x - listener.x, dz = z - listener.z, d = Math.hypot(dx, dz);
            gain *= Math.max(0, 1 - d / range) ** 1.6;
            pan = M.clamp(dx / 12, -0.9, 0.9);
        }
        g.gain.value = gain;
        if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); }
        else g.connect(master);
        return gain > 0.003 ? g : null;
    }
    function noise(dest, t, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.002, sweep = 0 } = {}) {
        const src = ctx.createBufferSource(); src.buffer = noiseBuf;
        src.playbackRate.value = 0.8 + Math.random() * 0.4;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
        if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f); f.connect(g); g.connect(dest);
        src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    }
    function tone(dest, t, dur, { type = 'sine', freq = 440, to = 0, gain = 0.5, attack = 0.003 } = {}) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
        if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    }
    const ready = () => enabled && !muted && ctx && ctx.state === 'running';
    // Too many sounds at once only muddy the mix: allow so many per 50 ms.
    function allow(cost = 1) {
        const now = ctx.currentTime;
        if (now - budgetT > 0.05) { budgetT = now; budget = 0; }
        if (budget + cost > 10) return false;
        budget += cost; return true;
    }

    const GUN = {
        pistol: { crack: 3200, body: 1300, bodyDur: 0.09, thump: 150, tail: 0.25, gain: 0.55 },
        smg: { crack: 3600, body: 1500, bodyDur: 0.07, thump: 170, tail: 0.18, gain: 0.45 },
        rifle: { crack: 2800, body: 1000, bodyDur: 0.11, thump: 120, tail: 0.35, gain: 0.6 },
        shotgun: { crack: 2000, body: 700, bodyDur: 0.2, thump: 85, tail: 0.6, gain: 0.85 },
        marksman: { crack: 4200, body: 900, bodyDur: 0.16, thump: 70, tail: 0.9, gain: 0.85 }
    };
    function gun(kind, x, z, suppressed, local) {
        if (!ready() || !allow(local ? 1 : 1.5)) return;
        const p = GUN[kind] || GUN.rifle, t = ctx.currentTime, d = out(local ? undefined : x, z, local ? 1 : 0.9, 40);
        if (!d) return;
        if (suppressed) {
            noise(d, t, 0.06, { freq: 700, q: 0.8, gain: p.gain * 0.5 });
            noise(d, t, 0.04, { type: 'highpass', freq: 3000, gain: p.gain * 0.15 });
            tone(d, t, 0.06, { freq: 140, to: 60, gain: p.gain * 0.3 });
            return;
        }
        noise(d, t, 0.03, { type: 'highpass', freq: p.crack, gain: p.gain * 0.7 });
        noise(d, t, p.bodyDur, { freq: p.body, q: 0.7, gain: p.gain });
        tone(d, t, p.bodyDur * 1.6, { freq: p.thump, to: 40, gain: p.gain * 0.9 });
        noise(d, t + 0.01, p.tail, { type: 'lowpass', freq: 900, sweep: 200, gain: p.gain * 0.25, attack: 0.02 });
    }
    function step(x, z, kind, local) {
        if (!ready() || !allow(0.5)) return;
        const t = ctx.currentTime, heavy = kind === 'brute', d = out(local ? undefined : x, z, local ? 0.18 : kind === 'zombie' || heavy ? 0.5 : 0.65, heavy ? 22 : 17);
        if (!d) return;
        noise(d, t, heavy ? 0.16 : 0.07, { type: 'lowpass', freq: heavy ? 300 : 700 + Math.random() * 300, gain: heavy ? 1.2 : 0.8 });
        noise(d, t, 0.025, { freq: 2400 + Math.random() * 800, q: 2, gain: heavy ? 0.1 : 0.25 });
        if (heavy) tone(d, t, 0.15, { freq: 60, to: 35, gain: 0.7 });
    }
    function flesh(x, z, big, kill) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.9, 30);
        if (!d) return;
        noise(d, t, 0.07, { freq: 500 + Math.random() * 300, q: 1.2, gain: big ? 0.9 : 0.55 });
        tone(d, t, 0.06, { freq: 120, to: 60, gain: 0.4 });
        if (kill) {
            noise(d, t + 0.01, 0.22, { type: 'lowpass', freq: 2200, sweep: 250, gain: 0.8 });
            tone(d, t, 0.18, { freq: 90, to: 35, gain: 0.7 });
        }
    }
    function armor(x, z) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.7, 30);
        if (!d) return;
        tone(d, t, 0.08, { freq: 1500 + Math.random() * 300, gain: 0.25 });
        tone(d, t, 0.05, { freq: 2500, gain: 0.15 });
        noise(d, t, 0.03, { type: 'highpass', freq: 4000, gain: 0.3 });
    }
    // The hitmarker tick: you hit something.
    function hitmark(kill) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.5);
        noise(d, t, 0.025, { freq: 3800, q: 3, gain: 0.5 });
        if (kill) { tone(d, t + 0.02, 0.09, { freq: 880, gain: 0.25 }); tone(d, t + 0.09, 0.14, { freq: 1320, gain: 0.25 }); }
    }
    function hurt() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.8);
        tone(d, t, 0.18, { freq: 160, to: 70, gain: 0.6, type: 'triangle' });
        noise(d, t, 0.12, { type: 'lowpass', freq: 600, gain: 0.6 });
    }
    function explosion(x, z) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(x, z, 1.2, 60);
        if (!d) return;
        noise(d, t, 1.1, { type: 'lowpass', freq: 1600, sweep: 90, gain: 1.2, attack: 0.005 });
        tone(d, t, 0.6, { freq: 70, to: 25, gain: 1.1 });
        noise(d, t, 0.06, { type: 'highpass', freq: 2000, gain: 0.6 });
    }
    function groan(x, z, kind) {
        if (!ready() || !allow(1)) return;
        const t = ctx.currentTime, d = out(x, z, kind === 'brute' ? 0.7 : 0.45, 24);
        if (!d) return;
        const base = kind === 'brute' ? 55 : kind === 'runner' ? 150 : kind === 'bloater' ? 75 : 95, dur = kind === 'runner' ? 0.5 : 1.0 + Math.random() * 0.5;
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t); o.frequency.exponentialRampToValueAtTime(base * 0.7, t + dur);
        const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5 + Math.random() * 4; lg.gain.value = base * 0.06;
        lfo.connect(lg); lg.connect(o.frequency);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind === 'runner' ? 900 : 500; f.Q.value = 3;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(f); f.connect(g); g.connect(d);
        o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    }
    function roar(x, z) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(x, z, 1, 40);
        if (!d) return;
        tone(d, t, 0.8, { type: 'sawtooth', freq: 70, to: 45, gain: 0.5, attack: 0.05 });
        noise(d, t, 0.8, { type: 'bandpass', freq: 400, q: 1, gain: 0.6, attack: 0.05 });
    }
    function swipe(x, z) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.6, 20);
        if (d) noise(d, t, 0.15, { freq: 1500, sweep: 400, q: 1.5, gain: 0.5, attack: 0.03 });
    }
    function hiss(x, z) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(x, z, 0.7, 25);
        if (d) noise(d, t, 0.7, { type: 'highpass', freq: 3000, gain: 0.35, attack: 0.1 });
    }
    function spit(x, z) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.7, 25);
        if (d) { noise(d, t, 0.12, { freq: 900, q: 2, gain: 0.6 }); tone(d, t, 0.1, { freq: 300, to: 120, gain: 0.25 }); }
    }
    function reload(local) {
        if (!ready() || !local) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.5);
        noise(d, t, 0.04, { type: 'highpass', freq: 2500, gain: 0.5 });
        noise(d, t + 0.35, 0.05, { type: 'bandpass', freq: 1800, q: 2, gain: 0.6 });
        noise(d, t + 0.55, 0.04, { type: 'highpass', freq: 3000, gain: 0.5 });
    }
    function shell() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.5);
        noise(d, t, 0.05, { freq: 1400, q: 2, gain: 0.6 });
        tone(d, t, 0.06, { freq: 220, to: 120, gain: 0.25 });
    }
    function pump() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.55);
        noise(d, t, 0.06, { type: 'highpass', freq: 1800, gain: 0.5 });
        noise(d, t + 0.12, 0.07, { freq: 1100, q: 1.5, gain: 0.6 });
    }
    function click() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.4);
        noise(d, t, 0.02, { type: 'highpass', freq: 3500, gain: 0.6 });
    }
    function pickup() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.35);
        [660, 990, 1320].forEach((f, i) => tone(d, t + i * 0.05, 0.12, { freq: f, gain: 0.3 }));
    }
    function horn() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.6);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.connect(d);
        tone(f, t, 1.4, { type: 'sawtooth', freq: 110, gain: 0.6, attack: 0.15 });
        tone(f, t, 1.4, { type: 'sawtooth', freq: 111.5, gain: 0.5, attack: 0.15 });
    }
    function alarm() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.35);
        tone(d, t, 0.15, { type: 'square', freq: 880, gain: 0.25 });
        tone(d, t + 0.22, 0.15, { type: 'square', freq: 880, gain: 0.25 });
    }
    function ui() {
        if (!enabled || !ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.3);
        tone(d, t, 0.05, { freq: 1200, gain: 0.2 });
    }
    return { unlock, setVolume, setMuted, setListener, gun, step, flesh, armor, hitmark, hurt, explosion, groan, roar, swipe, hiss, spit, reload, shell, pump, click, pickup, horn, alarm, ui };
})();
