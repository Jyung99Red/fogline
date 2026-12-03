// Sound with WebAudio. Most sounds are built once as sample buffers by
// ui/sfx_synth.js (guns, rounds passing and striking, footsteps, hits, gun
// handling, blasts), a few are synthesised live (zombie voices, alarms, UI).
// A sound placed in the world is panned by which side of the listener it is
// on, quieter and duller with distance, muffled behind a wall, and sent to
// an open-air or a room echo by where it happened. No sound files.
const Sfx = (() => {
    let ctx = null, mix = null, outGain = null, verbs = null, noiseBuf = null, enabled = true, volume = 0.8, muted = false;
    const listener = { x: 0, z: 0, yaw: null, map: null };
    let budget = 0, budgetT = 0;
    const Syn = SfxSynth;

    // ---- the sound bank: name -> [variants, build(sampleRate)] ----
    const RECIPES = {};
    for (const g of Object.keys(Syn.GUNS)) {
        RECIPES['gun.' + g] = [4, sr => Syn.gunshot(Syn.GUNS[g], sr)];
        RECIPES['act.' + g] = [2, sr => Syn.action(Syn.GUNS[g], sr)];
    }
    Object.assign(RECIPES, {
        'step.ground': [4, sr => Syn.step(sr, 'ground')], 'step.indoor': [4, sr => Syn.step(sr, 'indoor')], 'step.bush': [3, sr => Syn.step(sr, 'bush')],
        'step.shuffle': [3, sr => Syn.step(sr, 'shuffle')], 'step.heavy': [3, sr => Syn.step(sr, 'heavy')],
        tick: [2, sr => Syn.tick(sr, false)], killTick: [1, sr => Syn.tick(sr, true)],
        flesh: [3, sr => Syn.flesh(sr, false)], fleshKill: [2, sr => Syn.flesh(sr, true)], plate: [3, sr => Syn.plate(sr)], hurt: [2, sr => Syn.hurt(sr)],
        crackBy: [3, sr => Syn.crackBy(sr)], whiz: [3, sr => Syn.whiz(sr)],
        'imp.wall': [3, sr => Syn.impact(sr, 'wall')], 'imp.wood': [3, sr => Syn.impact(sr, 'wood')],
        brass: [3, sr => Syn.casing(sr, false)], hull: [2, sr => Syn.casing(sr, true)], low: [1, sr => Syn.lowAmmo(sr)],
        boom: [2, sr => Syn.explosion(sr)]
    });
    for (const g of Object.keys(Syn.GUNS)) RECIPES['sup.' + g] = [3, sr => Syn.suppressed(Syn.GUNS[g], sr)];
    for (const h of ['magOut', 'magIn', 'boltBack', 'boltHome', 'slide', 'shellIn', 'pumpBack', 'pumpHome', 'dry', 'draw']) RECIPES[h] = [2, sr => Syn.handling(sr, h)];
    const bank = new Map(), lastPick = new Map(), queue = Object.keys(RECIPES);

    function toBuffer(a) {
        const b = ctx.createBuffer(1, a.length, ctx.sampleRate);
        if (b.copyToChannel) b.copyToChannel(a, 0); else b.getChannelData(0).set(a);
        return b;
    }
    // The variants of a sound, built now if the background has not got to it yet.
    function voices(name) {
        let v = bank.get(name);
        if (!v) {
            const r = RECIPES[name];
            if (!r) return null;
            v = [];
            for (let i = 0; i < r[0]; i++) v.push(toBuffer(r[1](ctx.sampleRate)));
            bank.set(name, v);
        }
        return v;
    }
    // Build the bank a piece at a time in the background (all of it takes a moment on a phone).
    function buildSome() {
        const t0 = performance.now();
        if (!verbs) makeVerbs();
        while (queue.length && performance.now() - t0 < 12) voices(queue.shift());
        if (queue.length) setTimeout(buildSome, 30);
    }
    // Echo returns: open ground (long, with slap-back off walls) and a room (short and dense).
    function makeVerbs() {
        verbs = {};
        for (const k of ['open', 'room']) {
            const [l, r] = Syn.reverb(ctx.sampleRate, Syn.ROOMS[k]), b = ctx.createBuffer(2, l.length, ctx.sampleRate);
            b.getChannelData(0).set(l); b.getChannelData(1).set(r);
            const c = ctx.createConvolver(); c.normalize = false; c.buffer = b;
            c.connect(mix);
            verbs[k] = c;
        }
    }

    function unlock() {
        if (ctx) { if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { enabled = false; return; }
        ctx = new AC();
        // Everything -> a bus compressor (keeps the report fat and quiet sounds up) -> a limiter -> volume.
        mix = ctx.createGain(); mix.gain.value = 0.8;
        const bus = ctx.createDynamicsCompressor();
        bus.threshold.value = -16; bus.knee.value = 10; bus.ratio.value = 3; bus.attack.value = 0.004; bus.release.value = 0.2;
        const lim = ctx.createDynamicsCompressor();
        lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.0015; lim.release.value = 0.08;
        outGain = ctx.createGain(); outGain.gain.value = volume;
        mix.connect(bus); bus.connect(lim); lim.connect(outGain); outGain.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        setTimeout(buildSome, 0);
    }
    // Browsers start sound only from a user gesture, and phones stop it in the
    // background: any tap or key (re)starts it. (For touch, the gesture is the release.)
    for (const ev of ['pointerup', 'touchend', 'mousedown', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
        if (!ctx) return;
        if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
    });

    function setVolume(v) { volume = v; if (outGain) outGain.gain.value = v; }
    function setMuted(on) { muted = on; }
    // Where the ears are. `yaw`: the facing in first person (sides then turn
    // with you), null from above (screen left and right). `map`: for walls and rooms.
    function setListener(x, z, yaw = null, map = null) { listener.x = x; listener.z = z; listener.yaw = yaw; listener.map = map; }

    const ready = () => enabled && !muted && ctx && ctx.state === 'running';
    // Too many sounds at once only muddy the mix: allow so many per 50 ms.
    function allow(cost = 1) {
        const now = ctx.currentTime;
        if (now - budgetT > 0.05) { budgetT = now; budget = 0; }
        if (budget + cost > 10) return false;
        budget += cost; return true;
    }
    const indoor = (x, z) => !!listener.map && GameMap.tileAt(listener.map, x, z) === GameMap.INDOOR;

    // The way in for a sound at (x, z), or at the listener when x is
    // undefined; null if it would not be heard. `range`: silent from there
    // on. `wet`: how much of it goes to the echo (the echo fades slower than
    // the sound itself, so far sounds are mostly echo).
    function out(x, z, vol = 1, range = 30, wet = 0.15) {
        let dry = vol, send = vol * wet, pan = 0, cut = 0, room;
        if (x !== undefined) {
            const L = listener, dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz);
            if (d >= range) return null;
            const fall = 1 - (d / range) ** 2;
            dry *= fall / (1 + d / 7);
            send *= Math.sqrt(fall) / (1 + d / 25);
            let side = dx, ahead = 1;
            if (L.yaw !== null) { const c = Math.cos(L.yaw), s = Math.sin(L.yaw); side = -dx * s + dz * c; ahead = dx * c + dz * s; }
            pan = d > 0.01 ? M.clamp((side / Math.max(d, 1)) * 0.9, -0.9, 0.9) * Math.min(1, d / 1.5) : 0;
            // Air takes the top off far sounds; behind your head a little more; a wall a lot more.
            cut = 20000 / (1 + d / 6) ** 1.1;
            if (ahead < 0) cut *= 1 - 0.35 * Math.min(1, -ahead / Math.max(d, 1));
            if (L.map && d > 1.5 && !GameMap.clear(L.map, L.x, L.z, x, z, GameMap.sightBlock)) { cut *= 0.28; dry *= 0.6; send *= 0.9; }
            room = indoor(x, z);
        } else room = indoor(listener.x, listener.z);
        if (dry < 0.002 && send < 0.002) return null;
        let head;
        if (cut && cut < 16000) { head = ctx.createBiquadFilter(); head.type = 'lowpass'; head.frequency.value = cut; head.Q.value = 0.5; }
        else head = ctx.createGain();
        const g = ctx.createGain(); g.gain.value = dry;
        head.connect(g);
        if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(mix); }
        else g.connect(mix);
        if (verbs && send > 0.002) { const s = ctx.createGain(); s.gain.value = send; head.connect(s); s.connect(verbs[room ? 'room' : 'open']); }
        return head;
    }
    // Play a bank sound into `dest` after `delay` seconds; a different variant from last time.
    function play(name, dest, delay = 0, rate = 1, gain = 1) {
        const v = voices(name);
        if (!v || !dest) return null;
        let i = Math.floor(Math.random() * v.length);
        if (v.length > 1 && i === lastPick.get(name)) i = (i + 1) % v.length;
        lastPick.set(name, i);
        const src = ctx.createBufferSource();
        src.buffer = v[i]; src.playbackRate.value = rate;
        if (gain !== 1) { const g = ctx.createGain(); g.gain.value = gain; src.connect(g); g.connect(dest); } else src.connect(dest);
        src.start(ctx.currentTime + delay);
        return src;
    }
    const vary = k => 1 + (Math.random() * 2 - 1) * k;

    // Live synthesis for the few sounds that are not in the bank.
    function noise(dest, t, dur, { type = 'bandpass', freq = 1000, q = 1, gain = 1, attack = 0.002, sweep = 0 } = {}) {
        const src = ctx.createBufferSource(); src.buffer = noiseBuf;
        src.playbackRate.value = 0.8 + Math.random() * 0.4;
        const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
        if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f); f.connect(g); g.connect(dest);
        src.start(t, Math.random() * Math.max(0, 1.9 - dur)); src.stop(t + dur + 0.05);
    }
    function tone(dest, t, dur, { type = 'sine', freq = 440, to = 0, gain = 0.5, attack = 0.003 } = {}) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
        if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    }

    // ---- guns ----
    // Loudness, echo send and spent case of each gun's report.
    const GUN = {
        pistol: { gain: 0.75, wet: 0.25, casing: 'brass' },
        smg: { gain: 0.7, wet: 0.22, casing: 'brass' },
        rifle: { gain: 0.9, wet: 0.35, casing: 'brass' },
        shotgun: { gain: 1, wet: 0.4, casing: 'hull' },
        marksman: { gain: 1, wet: 0.45, casing: 'brass' }
    };
    // o: { suppressed, local (your own gun: its action and brass are heard too), low (your magazine is nearly empty) }
    function gun(kind, x, z, o = {}) {
        if (!ready() || !allow(o.local ? 1 : 1.5)) return;
        if (!GUN[kind]) kind = 'rifle';
        const P = GUN[kind], sup = !!o.suppressed, wet = P.wet * (sup ? 0.3 : 1);
        const d = o.local ? out(undefined, undefined, 0.85 * P.gain * (sup ? 0.5 : 1), 0, wet) : out(x, z, 0.95 * P.gain * (sup ? 0.55 : 1), sup ? 14 : 48, wet);
        if (!d) return;
        const rate = vary(0.03);
        play((sup ? 'sup.' : 'gun.') + kind, d, 0, rate);
        if (!o.local) return;
        play('act.' + kind, d, 0, rate, sup ? 0.6 : 0.35);
        if (o.low) play('low', d, 0, 1, 0.35);
        if (allow(0.3)) play(P.casing, d, 0.36 + Math.random() * 0.12, vary(0.06), 0.12);
    }
    // A round passing close by: a supersonic crack, or the whiz of a slower one.
    function flyby(x, z, supersonic) {
        if (!ready() || !allow(0.5)) return;
        play(supersonic ? 'crackBy' : 'whiz', out(x, z, 0.55, 8, 0.15), 0, vary(0.05));
    }
    // A round striking a wall, or a crate (`wood`). A shotgun's pellets land together: one sound for them.
    let lastImpact = 0;
    function impact(x, z, wood) {
        if (!ready() || ctx.currentTime - lastImpact < 0.03 || !allow(0.6)) return;
        lastImpact = ctx.currentTime;
        play(wood ? 'imp.wood' : 'imp.wall', out(x, z, 0.4, 22, 0.25), 0, vary(0.08));
    }

    // ---- bodies ----
    // A footstep. kind: 'soldier', 'zombie' or 'brute'; surface: 'ground', 'indoor' or 'bush';
    // local: your own (quiet); loud: 0..1, a soldier's steps grow louder and carry further the faster he goes.
    function step(x, z, kind, local, surface = 'ground', loud = 1) {
        if (!ready() || !allow(0.5)) return;
        const name = kind === 'brute' ? 'step.heavy' : kind === 'zombie' ? 'step.shuffle' : 'step.' + surface, lv = 0.35 + 0.65 * loud;
        const d = local ? out(undefined, undefined, 0.16 * lv, 0, 0.05)
            : out(x, z, (kind === 'brute' ? 0.8 : kind === 'zombie' ? 0.45 : 0.6) * lv, kind === 'brute' ? 24 : 3 + 15 * loud, 0.12);
        play(name, d, 0, vary(0.06) * (0.94 + 0.06 * loud));
    }
    function flesh(x, z, big, kill) {
        if (!ready() || !allow()) return;
        play(kill ? 'fleshKill' : 'flesh', out(x, z, kill ? 0.8 : big ? 0.7 : 0.55, 30, 0.2), 0, vary(0.08));
    }
    function armor(x, z) {
        if (!ready() || !allow()) return;
        play('plate', out(x, z, 0.45, 30, 0.2), 0, vary(0.05));
    }
    // You hit something (the tick), or killed a soldier (the heavier one).
    function hitmark(kill) {
        if (!ready()) return;
        play(kill ? 'killTick' : 'tick', out(undefined, undefined, kill ? 0.55 : 0.4, 0, 0), 0, kill ? 1 : vary(0.03));
    }
    function hurt() {
        if (!ready()) return;
        play('hurt', out(undefined, undefined, 0.7, 0, 0.05), 0, vary(0.05));
    }
    function explosion(x, z) {
        if (!ready()) return;
        play('boom', out(x, z, 1.2, 70, 0.8), 0, vary(0.05));
    }

    // ---- gun handling (your own) ----
    // A magazine reload, timed to the reload animation (magazine out from
    // 22%, home by 72%, the bolt racked at 80-93%); a pistol drops its slide instead.
    const RELOAD = {
        mag: [['magOut', 0.24], ['magIn', 0.64], ['boltBack', 0.8], ['boltHome', 0.87]],
        pistol: [['magOut', 0.24], ['magIn', 0.64], ['slide', 0.84]]
    };
    const scheduled = [];
    function reload(sound, duration) {
        cancelReload();
        if (!ready()) return;
        const d = out(undefined, undefined, 0.5, 0, 0.08);
        for (const [name, at] of RELOAD[sound] || RELOAD.mag) { const s = play(name, d, at * duration); if (s) scheduled.push(s); }
    }
    // The reload was cut short (gun swapped, death): the rest of it stays unheard.
    function cancelReload() {
        for (const s of scheduled) { try { s.stop(); } catch (_) { /* never started */ } }
        scheduled.length = 0;
    }
    function shell() { if (ready()) play('shellIn', out(undefined, undefined, 0.5, 0, 0.08), 0, vary(0.04)); }
    function pump() {
        if (!ready()) return;
        const d = out(undefined, undefined, 0.55, 0, 0.08);
        play('pumpBack', d); play('pumpHome', d, 0.14);
    }
    // The hammer falling on an empty chamber.
    function dry() { if (ready()) play('dry', out(undefined, undefined, 0.45, 0, 0.05)); }
    // A gun brought up (swap, pick-up).
    function draw() { cancelReload(); if (ready()) play('draw', out(undefined, undefined, 0.35, 0, 0.05), 0, vary(0.05)); }

    // ---- zombies (live voices) ----
    function groan(x, z, kind) {
        if (!ready() || !allow(1)) return;
        const d = out(x, z, kind === 'brute' ? 0.75 : 0.5, 26, 0.3);
        if (!d) return;
        const t = ctx.currentTime, runner = kind === 'runner';
        const base = kind === 'brute' ? 55 : runner ? 150 : kind === 'bloater' ? 75 : 95, dur = runner ? 0.5 : 1.0 + Math.random() * 0.5;
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t); o.frequency.exponentialRampToValueAtTime(base * 0.7, t + dur);
        const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5 + Math.random() * 4; lg.gain.value = base * 0.06;
        lfo.connect(lg); lg.connect(o.frequency);
        // A throat: two vowel formants over the buzz, and some breath.
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        [[runner ? 750 : 480, 4, 1], [runner ? 1500 : 1050, 6, 0.5]].forEach(([f, q, a]) => {
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (0.9 + Math.random() * 0.2); bp.Q.value = q;
            const fg = ctx.createGain(); fg.gain.value = a;
            o.connect(bp); bp.connect(fg); fg.connect(g);
        });
        g.connect(d);
        noise(d, t, dur * 0.8, { freq: runner ? 1400 : 900, q: 1.2, gain: 0.12, attack: 0.1 });
        o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    }
    function roar(x, z) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(x, z, 1, 40, 0.4);
        if (!d) return;
        tone(d, t, 0.8, { type: 'sawtooth', freq: 70, to: 45, gain: 0.5, attack: 0.05 });
        noise(d, t, 0.8, { type: 'bandpass', freq: 400, q: 1, gain: 0.6, attack: 0.05 });
    }
    function swipe(x, z) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.6, 20, 0.1);
        if (d) noise(d, t, 0.15, { freq: 1500, sweep: 400, q: 1.5, gain: 0.5, attack: 0.03 });
    }
    function hiss(x, z) {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(x, z, 0.7, 25, 0.1);
        if (d) noise(d, t, 0.7, { type: 'highpass', freq: 3000, gain: 0.35, attack: 0.1 });
    }
    function spit(x, z) {
        if (!ready() || !allow()) return;
        const t = ctx.currentTime, d = out(x, z, 0.7, 25, 0.15);
        if (d) { noise(d, t, 0.12, { freq: 900, q: 2, gain: 0.6 }); tone(d, t, 0.1, { freq: 300, to: 120, gain: 0.25 }); }
    }

    // ---- interface ----
    function pickup() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.35, 0, 0);
        [660, 990, 1320].forEach((f, i) => tone(d, t + i * 0.05, 0.12, { freq: f, gain: 0.3 }));
    }
    function horn() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.6, 0, 0.3);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.connect(d);
        tone(f, t, 1.4, { type: 'sawtooth', freq: 110, gain: 0.6, attack: 0.15 });
        tone(f, t, 1.4, { type: 'sawtooth', freq: 111.5, gain: 0.5, attack: 0.15 });
    }
    function alarm() {
        if (!ready()) return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.35, 0, 0);
        tone(d, t, 0.15, { type: 'square', freq: 880, gain: 0.25 });
        tone(d, t + 0.22, 0.15, { type: 'square', freq: 880, gain: 0.25 });
    }
    // Menu clicks sound even while the background match is muted.
    function ui() {
        if (!enabled || !ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime, d = out(undefined, undefined, 0.3, 0, 0);
        tone(d, t, 0.05, { freq: 1200, gain: 0.2 });
    }
    return {
        unlock, setVolume, setMuted, setListener,
        gun, flyby, impact, step, flesh, armor, hitmark, hurt, explosion,
        reload, cancelReload, shell, pump, dry, draw,
        groan, roar, swipe, hiss, spit, pickup, horn, alarm, ui
    };
})();
