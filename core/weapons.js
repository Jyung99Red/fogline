// Guns and their attachments. A weapon instance is plain data:
// { type, mods: {slot: id}, lv: {slot: 1|2}, ammo, reloadT, cd, bloom, s }
// where `s` holds the stats after attachments (angles already in radians).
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
        const w = { type, mods: { ...mods }, lv: {}, ammo: 0, reloadT: 0, cd: 0, bloom: 0, s: null };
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
    return { SLOTS, MAX_LEVEL, levelFactor, stats, make, recompute, randomMods, cleanMods, level, canTake, modName, modShort, label, describe, reserve, spend, usable };
})();
