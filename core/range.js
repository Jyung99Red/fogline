// The practice range: every gun and attachment laid out round the start,
// back a moment after it is taken; endless magazines and grenades; dummies
// at several distances, some walking to and fro, that fall and stand up
// again. Nothing here shoots back, and it never ends by itself. Counts
// what you hit, for the panel at the top of the screen. No DOM.
const Range = (() => {
    const C = () => gameConfig;

    function setup(w) {
        const R = C().range, c = w.map.center, lo = Sim.loadout(w);
        const me = Sim.addSoldier(w, {
            team: 0, x: c.x, z: c.z, isBot: false, name: '你', mags: C().ammo.start.range, nades: Nades.kit('range'),
            primary: Weapons.make(lo.primary, lo.mods[lo.primary]), sidearm: Weapons.make('pistol', lo.mods.pistol)
        });
        me.aim = me.pa = 0;
        w.localId = me.id;
        w.range = { spots: [], shots: 0, hits: 0, damage: 0, downs: 0, first: 0, last: 0, streak: 0 };
        for (const p of w.mapCfg.racks) w.range.spots.push({ p, live: null, t: 0 });
        for (const [x, z, move] of w.mapCfg.dummies) {
            const d = Sim.addSoldier(w, { team: 1, x: c.x + x, z: c.z + z, isBot: false, name: '靶子', primary: null });
            d.dummy = { x: d.x, z: d.z, move: move || null, dir: 1, down: 0 };
            d.hp = d.maxHp = R.dummyHp; d.armor = R.dummyArmor;
            d.aim = d.pa = Math.atan2(c.z - d.z, c.x - d.x);
        }
        for (const s of w.range.spots) lay(w, s);
    }
    // Put a rack's gun or attachment on the floor.
    function lay(w, s) {
        const c = w.map.center, [kind, a, b, x, z] = s.p, at = { x: c.x + x, z: c.z + z };
        s.live = Sim.addPickup(w, kind === 'gun' ? { kind: 'weapon', weapon: Weapons.make(a), ...at } : { kind: 'mod', slot: a, mod: b, level: 1, ...at });
        if (s.live.weapon) s.live.weapon.bonusTaken = true;
    }

    // A dummy's input: it stands facing the middle, or walks up and down its line.
    function move(w, u, dt) {
        const d = u.dummy, inp = { mx: 0, mz: 0, aim: Math.atan2(w.map.center.z - u.z, w.map.center.x - u.x), fire: false };
        if (d.move) {
            const [lx, lz] = d.move, l = Math.hypot(lx, lz), along = ((u.x - d.x) * lx + (u.z - d.z) * lz) / l;
            if (along > l) d.dir = -1; else if (along < 0) d.dir = 1;
            const k = C().range.dummySpeed / C().unit.runSpeed;
            inp.mx = lx / l * d.dir * k; inp.mz = lz / l * d.dir * k;
        }
        return inp;
    }

    function step(w, dt) {
        const R = C().range, G = w.range, me = Sim.local(w);
        if (me) {
            me.mags = C().ammo.start.range;
            // Grenades come back once the last one has gone off.
            if (!w.nades.length && me.throwT <= 0) for (const k of Nades.KINDS) me.nades[k] = Math.max(me.nades[k], C().nades.start.range[k]);
        }
        for (const s of G.spots) {
            if (s.live && w.pickups.includes(s.live)) continue;
            if (s.live) { s.live = null; s.t = R.respawn; }
            if ((s.t -= dt) <= 0) lay(w, s);
        }
        // What was dropped by hand (guns and attachments swapped out) is cleared away.
        for (const p of [...w.pickups]) if (w.time - p.born > 6 && !G.spots.some(s => s.live === p)) Sim.removePickup(w, p);
        for (const u of w.units) {
            if (!u.dummy) continue;
            if (u.alive) {
                // Standing up to your fire for a while mends it.
                if (w.time - u.lastHitT > 4) { u.hp = u.maxHp; u.armor = R.dummyArmor; }
                continue;
            }
            if ((u.dummy.down += dt) < R.dummyDown) continue;
            u.dummy.down = 0;
            Object.assign(u, { alive: true, hp: u.maxHp, armor: R.dummyArmor, x: u.dummy.x, z: u.dummy.z, px: u.dummy.x, pz: u.dummy.z, vx: 0, vz: 0, place: 0 });
            w.events.push({ t: 'standup', id: u.id });
        }
        for (const e of w.events) {
            if (e._counted || !me) continue;
            if (e.t === 'shot' && e.id === me.id) { G.shots++; e._counted = true; G.shotHit = false; }
            else if (e.t === 'hit' && e.src === me.id && e.id !== me.id) {
                e._counted = true;
                if (e.how === 'bullet' && !G.shotHit) { G.hits++; G.shotHit = true; }
                // Damage a second over an unbroken run of hits.
                if (w.time - G.last > 1.2) { G.first = w.time; G.streak = 0; }
                G.last = w.time; G.streak += e.dmg; G.damage += e.dmg;
                if (e.killed) G.downs++;
            }
        }
    }
    // For the panel: { accuracy 0..1, dps, damage, downs }.
    function report(w) {
        const G = w.range;
        return { accuracy: G.shots ? Math.min(1, G.hits / G.shots) : 0, dps: G.streak && G.last > G.first ? G.streak / (G.last - G.first) : 0, damage: G.damage, downs: G.downs, shots: G.shots };
    }

    return { setup, move, step, report };
})();
