// Guns and their attachments. A weapon instance is plain data:
// { type, mods: {slot: id}, ammo, reloadT, cd, bloom, s } where `s` holds
// the stats after attachments (angles already in radians).
const Weapons = (() => {
    const SLOTS = ['muzzle', 'mag', 'optic', 'ammo'];
    const ANGLES = ['spread', 'moveSpread', 'bloom', 'bloomMax', 'bloomRecover'];

    function stats(type, mods) {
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
            if (!m) continue;
            for (const k in m.mul || {}) s[k] *= m.mul[k];
            for (const k in m.add || {}) s[k] += m.add[k];
            for (const k in m.set || {}) s[k] = m.set[k];
        }
        s.mag = Math.max(1, Math.round(s.mag));
        for (const k of ANGLES) s[k] *= M.DEG;
        return s;
    }

    function make(type, mods = {}) {
        const w = { type, mods: { ...mods }, ammo: 0, reloadT: 0, cd: 0, bloom: 0, s: null };
        w.s = stats(type, w.mods); w.ammo = w.s.mag;
        return w;
    }
    function recompute(w) {
        const full = w.ammo >= w.s.mag;
        w.s = stats(w.type, w.mods);
        w.ammo = full ? w.s.mag : Math.min(w.ammo, w.s.mag);
    }
    // `count` random attachments in distinct slots.
    function randomMods(rng, count) {
        const mods = {};
        for (const slot of rng.shuffle([...SLOTS]).slice(0, count)) mods[slot] = rng.pick(Object.keys(gameConfig.mods[slot]));
        return mods;
    }
    const modName = (slot, id) => gameConfig.mods[slot][id]?.name || '';
    const modShort = (slot, id) => gameConfig.mods[slot][id]?.short || '';
    function label(w) {
        const mods = SLOTS.filter(s => w.mods[s]).map(s => modShort(s, w.mods[s]));
        return w.s.name + (mods.length ? ' · ' + mods.join('/') : '');
    }
    // Rounds a soldier can still load into this gun (reserve magazines times
    // its standard magazine): Infinity for a free gun.
    const reserve = (u, w) => (w.s.free ? Infinity : Math.floor((u.mags || 0) * w.s.baseMag + 1e-6));
    // Take `rounds` for this gun out of the soldier's magazines.
    function spend(u, w, rounds) { if (!w.s.free) u.mags = Math.max(0, (u.mags || 0) - rounds / w.s.baseMag); }
    // Whether a gun can still shoot at all (loaded, or with rounds to load).
    const usable = (u, w) => !!w && (w.ammo > 0 || reserve(u, w) > 0);
    return { SLOTS, stats, make, recompute, randomMods, modName, modShort, label, reserve, spend, usable };
})();
