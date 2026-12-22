// Guns and their attachments. A weapon instance is plain data:
// { type, mods: {slot: id}, lv: {slot: 1|2}, ammo, cd, bloom, s,
//   reloadT (seconds of this reload, or of this stage of a shell-by-shell one,
//   still to go), reloadDur (its whole length), reloadKind ('tac' with rounds
//   left | 'empty'), loaded (the new magazine is home: its rounds count),
//   reloadStage ('start' | 'shell'), tailT (hands going back after the last
//   shell), cycT (the pump or bolt still being worked after a shot) }
// where `s` holds the stats after attachments (angles already in radians).
// `action(u)` is what a soldier's hands are doing, for everything that
// draws or sounds it: the animation, the figures and the foley all read it.
// An attachment has two levels: picking the same one up again raises +1 to
// +2. The listed effect of an attachment is scaled by levelFactor(level).
const Weapons = (() => {
    const SLOTS = ['muzzle', 'mag', 'optic', 'ammo'];
    const ANGLES = ['spread', 'moveSpread', 'bloom', 'bloomMax', 'bloomRecover'];
    const MAX_LEVEL = 2;
    // Share of an attachment's listed effect at a level: +2 gives `max` of it, +1 `levels[0]` of that.
    const levelFactor = lv => { const S = gameConfig.modScale; return S.max * S.levels[Math.max(1, Math.min(MAX_LEVEL, lv || 1)) - 1]; };

    // Apply one attachment to stats at a level.
    function applyMod(s, m, lv) {
        const f = levelFactor(lv);
        for (const k in m.mul || {}) s[k] *= 1 + (m.mul[k] - 1) * f;
        // Whole-number bonuses (pierce) stay whole, and at least one.
        for (const k in m.add || {}) s[k] += Number.isInteger(m.add[k]) ? Math.max(1, Math.round(m.add[k] * f)) : m.add[k] * f;
        for (const k in m.set || {}) s[k] = m.set[k];
    }

    function stats(type, mods, lv = {}) {
        const b = gameConfig.weapons[type];
        const s = {
            type, name: b.name, short: b.short, tier: b.tier, dmg: b.dmg, pellets: b.pellets || 1,
            interval: b.interval, mag: b.mag, baseMag: b.mag, reload: b.reload,
            // An empty reload is this much longer than one with rounds left (so attachments change both alike).
            emptyK: b.reloadEmpty ? b.reloadEmpty / b.reload : 1, marks: b.marks || null, draw: b.draw, cycle: b.cycle || 0, tail: b.reloadTail || 0,
            aimTime: b.aim.time, aimSpread: b.aim.spread ?? gameConfig.ads.spread,
            shell: b.reloadMode === 'shell', reloadStart: b.reloadStart || 0,
            spread: b.spread, moveSpread: b.moveSpread, bloom: b.bloom, bloomMax: b.bloomMax, bloomRecover: b.bloomRecover,
            speed: b.speed, range: b.range, knock: b.knock, shake: b.shake, kick: b.kick, len: b.len,
            sound: b.sound, selfKnock: b.selfKnock || 0, noise: gameConfig.hearing.shotRange,
            suppressed: false, laser: false, visionRange: b.visionRange || 1, visionFov: 1,
            armorMul: 1, fleshMul: 1, pierce: b.pierce || 0,
            free: gameConfig.ammo.free.includes(type)
        };
        for (const slot of SLOTS) {
            const m = mods && mods[slot] && gameConfig.mods[slot][mods[slot]];
            if (m) applyMod(s, m, lv[slot]);
        }
        s.mag = Math.max(1, Math.round(s.mag));
        for (const k of ANGLES) s[k] *= M.DEG;
        return s;
    }

    function make(type, mods = {}, lv = {}) {
        const w = {
            type, mods: { ...mods }, lv: {}, ammo: 0, cd: 0, bloom: 0, s: null,
            reloadT: 0, reloadDur: 0, reloadKind: 'tac', loaded: false, reloadStage: '', tailT: 0, cycT: 0
        };
        for (const slot in w.mods) w.lv[slot] = Math.max(1, Math.min(MAX_LEVEL, lv[slot] || 1));
        w.s = stats(type, w.mods, w.lv); w.ammo = w.s.mag;
        return w;
    }
    function recompute(w) {
        const full = w.ammo >= w.s.mag;
        w.s = stats(w.type, w.mods, w.lv);
        w.ammo = full ? w.s.mag : Math.min(w.ammo, w.s.mag);
    }
    // `count` random attachments in distinct slots.
    function randomMods(rng, count) {
        const mods = {};
        for (const slot of rng.shuffle([...SLOTS]).slice(0, count)) mods[slot] = rng.pick(Object.keys(gameConfig.mods[slot]));
        return mods;
    }
    // Attachments named by someone else (another player's gunsmith): only real ones, one per slot.
    function cleanMods(mods) {
        const out = {};
        if (!mods || typeof mods !== 'object') return out;
        for (const slot of SLOTS) if (typeof mods[slot] === 'string' && Object.hasOwn(gameConfig.mods[slot], mods[slot])) out[slot] = mods[slot];
        return out;
    }
    const level = (w, slot) => (w.mods[slot] ? w.lv[slot] || 1 : 0);
    // Whether picking up attachment `id` for `slot` would change this gun (new, or a level to gain).
    const canTake = (w, slot, id) => w.mods[slot] !== id || level(w, slot) < MAX_LEVEL;
    const modName = (slot, id) => gameConfig.mods[slot][id]?.name || '';
    const modShort = (slot, id) => gameConfig.mods[slot][id]?.short || '';
    function label(w) {
        const mods = SLOTS.filter(s => w.mods[s]).map(s => `${modShort(s, w.mods[s])}+${level(w, s)}`);
        return w.s.name + (mods.length ? ' · ' + mods.join('/') : '');
    }
    // What an attachment does at a level, in words, from its numbers.
    const WORDS = {
        noise: '枪声传播', range: '射程', dmg: '伤害', bloom: '连射扩散', shake: '镜头抖动', kick: null, mag: '弹匣', reload: '换弹时间',
        spread: '基础扩散', moveSpread: '移动扩散', visionRange: '视野距离', visionFov: '视野角度', armorMul: '对护甲伤害', fleshMul: '对血肉伤害', knock: '击退'
    };
    function describe(slot, id, lv) {
        const m = gameConfig.mods[slot][id];
        if (!m) return '';
        const f = levelFactor(lv), parts = [];
        for (const k in m.mul || {}) {
            if (!WORDS[k]) continue;
            const p = Math.round((m.mul[k] - 1) * f * 100);
            if (p) parts.push(`${WORDS[k]} ${p > 0 ? '+' : ''}${p}%`);
        }
        if (m.add && m.add.pierce) parts.push(`多穿透 ${Math.max(1, Math.round(m.add.pierce * f))} 个僵尸`);
        if (m.set && m.set.suppressed) parts.push('草丛里开火不暴露');
        return parts.join('，');
    }
    // Rounds a soldier can still load into this gun (reserve magazines times
    // its standard magazine): Infinity for a free gun.
    const reserve = (u, w) => (w.s.free ? Infinity : Math.floor((u.mags || 0) * w.s.baseMag + 1e-6));
    // Take `rounds` for this gun out of the soldier's magazines.
    function spend(u, w, rounds) { if (!w.s.free) u.mags = Math.max(0, (u.mags || 0) - rounds / w.s.baseMag); }
    // Whether a gun can still shoot at all (loaded, or with rounds to load).
    const usable = (u, w) => !!w && (w.ammo > 0 || reserve(u, w) > 0);
    // Half the spread cone of the next shot, radians: wider on the move and
    // after quick fire, narrower down the sights.
    function spread(u, w) {
        const s = w.s, k = M.lerp(1, s.aimSpread, u.ads || 0), moving = Math.min(1, u.speedNow / gameConfig.unit.runSpeed);
        return (s.spread + s.moveSpread * moving) * k + w.bloom * M.lerp(1, 0.8, u.ads || 0);
    }

    // Lay the gun down as it is: a reload not finished is lost (its rounds
    // stay if the magazine was already home).
    function stop(w) { w.reloadT = w.tailT = w.cycT = 0; w.reloadStage = ''; w.loaded = false; }

    // What the hands of soldier `u` are doing now:
    //   { type: 'idle' | 'draw' | 'reload' | 'shells' | 'cycle' | 'throw' | 'inspect',
    //     p (0..1 through it), dur (seconds), kind, marks (fractions of dur), phase }
    // reload: kind 'tac' | 'empty'; shells: phase 'start' | 'insert' | 'end' |
    // 'pump'; throw: kind of grenade; inspect: phase 'look' | 'out' (cut short,
    // coming back from `from`). `ahead`: seconds since the last step, so a
    // fast screen sees it move between steps.
    const IDLE = { type: 'idle' };
    function action(u, ahead = 0) {
        const w = u.weapons && u.weapons[u.cur];
        if (!w || !u.alive) return IDLE;
        const C = gameConfig, s = w.s, at = (left, dur) => M.clamp(1 - (left - ahead) / (dur || 1), 0, 1);
        if (u.throwT > 0) return { type: 'throw', p: at(u.throwT, C.nades.throwTime), dur: C.nades.throwTime, kind: u.throwKind, marks: { out: C.nades.release } };
        if (u.swapT > 0) return { type: 'draw', p: at(u.swapT, s.draw), dur: s.draw };
        if (w.reloadT > 0) {
            if (s.shell) return { type: 'shells', phase: w.reloadStage === 'shell' ? 'insert' : 'start', p: at(w.reloadT, w.reloadDur), dur: w.reloadDur, kind: w.reloadKind };
            return { type: 'reload', kind: w.reloadKind, p: at(w.reloadT, w.reloadDur), dur: w.reloadDur, marks: s.marks[w.reloadKind] };
        }
        if (w.tailT > 0) return { type: 'shells', phase: w.reloadKind === 'empty' ? 'pump' : 'end', p: at(w.tailT, s.tail), dur: s.tail, kind: w.reloadKind, marks: C.pumpMarks };
        if (w.cycT > 0) return { type: 'cycle', p: at(w.cycT, s.cycle), dur: s.cycle, marks: C.cycleMarks };
        const I = C.inspect;
        if (u.lookOut > 0) return { type: 'inspect', phase: 'out', p: at(u.lookOut, I.cancel), dur: I.cancel, from: { t: u.lookT, dur: I.dur, marks: I.marks } };
        if (u.lookT > 0) return { type: 'inspect', phase: 'look', p: Math.min(1, (u.lookT + ahead) / I.dur), dur: I.dur, marks: I.marks };
        return IDLE;
    }
    // Whether the gun's bolt stands open on an empty magazine now.
    const heldOpen = w => !!gameConfig.weapons[w.type].lockBack && w.ammo <= 0;

    return { SLOTS, MAX_LEVEL, levelFactor, stats, make, recompute, randomMods, cleanMods, level, canTake, modName, modShort, label, describe, reserve, spend, usable, spread, stop, action, heldOpen };
})();
