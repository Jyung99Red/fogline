// The match: units, bullets, pick-ups, the zone or the zombie waves, and
// the rules that tie them together. One call to `step` advances the world
// by a fixed time step given each human's input; bots and zombies think
// inside it. What happened is appended to `world.events` for the views
// and sound to read (and, later, for a host to send to guests).
// No DOM, no three.js.
const Sim = (() => {
    const C = () => gameConfig;
    // A step's input: move, aim, held keys (fire, sneak, ads: aiming down the sights), presses (reload, swap,
    // interact, look: inspect the gun, nade: 'frag' | 'smoke' to throw, nadeD metres out).
    const IDLE = { mx: 0, mz: 0, aim: null, fire: false, sneak: false, ads: false, reload: false, swap: false, interact: false, look: false, nade: '', nadeD: 0 };

    // opts: { mode: 'ffa' | 'duo' | 'zombie' | 'range', map: a key of gameConfig.maps
    // (medium if none), difficulty, seed, loadout } and, for a match set up by
    // slots (online): players: four { kind: 'human' | 'ai' | 'empty', name,
    // pistol: attachments } and localSlot, the slot this machine plays.
    // The same opts and seed build the same world on every machine.
    function create(opts) {
        const mapId = opts.mode === 'range' ? C().range.map : C().maps[opts.map] ? opts.map : 'medium', mapCfg = C().maps[mapId];
        const map = GameMap.build(mapCfg.quadrant);
        const seed = opts.seed ?? ((Math.random() * 4294967296) >>> 0);
        const w = {
            opts, mode: opts.mode, mapId, mapCfg, map, seed, rng: M.rng(seed), time: 0, tick: 0,
            units: [], byId: new Map(), bullets: [], pickups: [], nades: [], smokes: [], events: [], noises: [],
            nextId: 1, over: false, result: null, zone: null, waves: null, range: null, flow: null, localId: 0,
            // Counts changes to the pick-ups on the floor (a host resends them when it moves).
            pickupRev: 0
        };
        if (opts.mode === 'zombie') setupZombie(w); else if (opts.mode === 'range') Range.setup(w); else if (opts.players) setupSlots(w); else setupPvp(w);
        return w;
    }
    const unit = (w, id) => w.byId.get(id);
    const local = w => w.byId.get(w.localId);

    function addSoldier(w, o) {
        const U = C().unit, c = w.map.center;
        const u = {
            id: w.nextId++, kind: 'soldier', team: o.team, name: o.name, isBot: !!o.isBot,
            x: o.x, z: o.z, px: o.x, pz: o.z, vx: 0, vz: 0, r: U.radius, mass: 1,
            aim: Math.atan2(c.z - o.z, c.x - o.x), pa: 0, hp: U.hp, maxHp: U.hp, armor: 0, alive: true,
            // Slot 0 the primary (may be empty), slot 1 the pistol. `ammo` is the reserve by type.
            weapons: [o.primary || null, o.sidearm || Weapons.make('pistol')], cur: o.primary ? 0 : 1, swapT: 0, heal: 0,
            mags: o.mags || 0, nades: o.nades || Nades.kit(''),
            // Aiming down the sights (0..1); a throw under way; looking the gun over (seconds in, seconds left of coming back).
            ads: 0, throwT: 0, throwKind: 'frag', throwD: 0, lookT: 0, lookOut: 0,
            // Seconds a reload pressed too early is still wanted, and since the gun ran dry.
            wantReload: 0, dryT: 0,
            stepAcc: 0, speedNow: 0, sneaking: false, inBush: false, revealT: 0, firing: false,
            stats: { kills: 0, damage: 0 }, lastHitBy: 0, lastHitT: -99, place: 0, seen: new Set(), brain: null,
            slot: o.slot ?? -1
        };
        u.pa = u.aim;
        if (u.isBot) u.brain = Bot.brain(w, u, w.opts.difficulty || 'normal');
        w.units.push(u); w.byId.set(u.id, u);
        return u;
    }

    const botMods = w => { const D = C().bots[w.opts.difficulty || 'normal']; return Weapons.randomMods(w.rng, w.rng.int(D.mods[0], D.mods[1])); };
    const botWeapon = w => Weapons.make(w.rng.pick(C().primaries), botMods(w));
    // The player's saved guns: { primary, mods: { [type]: {slot: id} } }; older saves were { type, mods }.
    function loadout(w) {
        const lo = w.opts.loadout || {};
        if (lo.type) return { primary: lo.type, mods: { [lo.type]: lo.mods || {} } };
        return { primary: C().weapons[lo.primary] ? lo.primary : 'rifle', mods: lo.mods || {} };
    }

    function setupPvp(w) {
        const rng = w.rng, spawns = w.map.spawns; // top-left, top-right, bottom-right, bottom-left
        let corners, teams;
        if (w.mode === 'duo') {
            // Two a side: one team holds the two left corners, the other the two right ones.
            const left = [0, 3], right = [1, 2], mine = rng.chance(0.5) ? left : right, theirs = mine === left ? right : left;
            corners = [...mine, ...theirs]; teams = [0, 0, 1, 1];
        } else {
            corners = rng.shuffle([0, 1, 2, 3]); teams = [0, 1, 2, 3];
        }
        const names = rng.shuffle([...C().botNames]), lo = loadout(w), armed = C().startWithPrimary[w.mode];
        for (let i = 0; i < 4; i++) {
            const p = spawns[corners[i]], isBot = i > 0;
            addSoldier(w, {
                team: teams[i], x: p.x, z: p.z, isBot, name: isBot ? names[i] : '你', mags: C().ammo.start.pvp, nades: Nades.kit('pvp'),
                primary: !armed ? null : isBot ? botWeapon(w) : Weapons.make(lo.primary, lo.mods[lo.primary]),
                sidearm: Weapons.make('pistol', isBot ? botMods(w) : lo.mods.pistol)
            });
        }
        w.localId = w.units[0].id;
        spawnLoot(w, C().loot.chance);
        w.zone = Zone.create(w);
    }

    // Four slots (online): each a human, a bot or nobody. Every side lands in
    // a corner drawn at random, so teammates may start in opposite corners.
    // Free-for-all: each slot is its own side; 2v2: slots 0-1 against 2-3.
    function setupSlots(w) {
        const rng = w.rng, spawns = w.map.spawns, corners = rng.shuffle([0, 1, 2, 3]);
        const names = rng.shuffle([...C().botNames]), armed = C().startWithPrimary[w.mode];
        w.opts.players.forEach((p, slot) => {
            if (!p || p.kind === 'empty') return;
            const at = spawns[corners[slot]], isBot = p.kind !== 'human';
            addSoldier(w, {
                slot, team: w.mode === 'duo' ? (slot < 2 ? 0 : 1) : slot, x: at.x, z: at.z, isBot,
                name: isBot ? names[slot] : String(p.name || `玩家${slot + 1}`).slice(0, 12), mags: C().ammo.start.pvp, nades: Nades.kit('pvp'),
                primary: armed ? botWeapon(w) : null,
                sidearm: Weapons.make('pistol', isBot ? botMods(w) : Weapons.cleanMods(p.pistol))
            });
        });
        const mine = w.units.find(u => u.slot === w.opts.localSlot);
        w.localId = mine ? mine.id : 0;
        spawnLoot(w, C().loot.chance);
        w.zone = Zone.create(w);
    }
    // A human gone from the match: a bot plays on in its place.
    function botify(w, id) {
        const u = unit(w, id);
        if (!u || u.isBot) return;
        u.isBot = true;
        u.brain = Bot.brain(w, u, w.opts.difficulty || 'normal');
        u.brain.lootUntil = 0;
    }

    function setupZombie(w) {
        const c = w.map.center, lo = loadout(w);
        const u = addSoldier(w, {
            team: 0, x: c.x, z: c.z + 1.5, isBot: false, name: '你', mags: C().ammo.start.zombie, nades: Nades.kit('zombie'),
            primary: C().startWithPrimary.zombie ? Weapons.make(lo.primary, lo.mods[lo.primary]) : null,
            sidearm: Weapons.make('pistol', lo.mods.pistol)
        });
        w.localId = u.id;
        spawnLoot(w, C().loot.chance * 0.6);
        w.waves = Zombies.createWaves(w);
    }

    // ---- pick-ups ----
    function randomLoot(w, x, z) {
        const L = C().loot, rng = w.rng, kind = rng.weighted(L.weights);
        if (kind === 'weapon') return { kind: 'weapon', weapon: Weapons.make(rng.pick(C().primaries), Weapons.randomMods(rng, rng.int(L.weaponMods[0], L.weaponMods[1]))), x, z };
        if (kind === 'mod') { const slot = rng.pick(Weapons.SLOTS); return { kind: 'mod', slot, mod: rng.pick(Object.keys(C().mods[slot])), level: 1, x, z }; }
        if (kind === 'ammo') return ammoBox(w, x, z);
        return { kind: 'item', item: kind, x, z };
    }
    const ammoBox = (w, x, z, mags = C().ammo.box) => ({ kind: 'ammo', mags, x, z });
    const randomGun = w => { const L = C().loot; return Weapons.make(w.rng.pick(C().primaries), Weapons.randomMods(w.rng, w.rng.int(L.weaponMods[0], L.weaponMods[1]))); };
    function spawnLoot(w, chance) {
        // A few guns are certain in every quarter; the rest of the floor is a weighted draw.
        const c = w.map.center, sure = new Set();
        for (let q = 0; q < 4; q++) {
            const spots = w.map.loot.filter(l => !l.tier && (l.x > c.x ? 1 : 0) + (l.z > c.z ? 2 : 0) === q);
            for (const l of w.rng.shuffle(spots).slice(0, C().loot.weaponsPerQuarter)) sure.add(l);
        }
        for (const spot of w.map.loot) {
            if (spot.tier === 1) {
                const cw = C().loot.center;
                addPickup(w, { kind: 'weapon', weapon: Weapons.make(cw.weapon, Weapons.randomMods(w.rng, cw.mods)), x: spot.x, z: spot.z });
            } else if (sure.has(spot)) addPickup(w, { kind: 'weapon', weapon: randomGun(w), x: spot.x, z: spot.z });
            else if (w.rng.chance(chance)) addPickup(w, randomLoot(w, spot.x, spot.z));
        }
    }
    function addPickup(w, p) {
        p.id = w.nextId++; p.born = w.time;
        w.pickups.push(p); w.pickupRev++;
        return p;
    }
    function removePickup(w, p) {
        const i = w.pickups.indexOf(p);
        if (i >= 0) { w.pickups.splice(i, 1); w.pickupRev++; }
    }
    function pickupLabel(p) {
        if (p.kind === 'weapon') return Weapons.label(p.weapon);
        if (p.kind === 'mod') return `${Weapons.modName(p.slot, p.mod)} +${p.level || 1}`;
        if (p.kind === 'ammo') return `弹匣 ×${p.mags}`;
        return C().items[p.item].name;
    }
    function useItem(w, u, item) {
        const I = C().items, U = C().unit;
        switch (item) {
            case 'medkit':
                if (u.hp + u.heal >= u.maxHp - 0.5) return false;
                u.heal = Math.min(u.maxHp - u.hp, u.heal + I.medkit.heal); return true;
            case 'armor':
                if (u.armor >= U.maxArmor) return false;
                u.armor = Math.min(U.maxArmor, u.armor + I.armor.armor); return true;
        }
        return false;
    }
    function autoPickup(w, u) {
        const R = C().unit.pickupRadius;
        for (let i = w.pickups.length - 1; i >= 0; i--) {
            const p = w.pickups[i];
            if ((p.kind !== 'item' && p.kind !== 'ammo') || Math.abs(p.x - u.x) > R || Math.abs(p.z - u.z) > R || Math.hypot(p.x - u.x, p.z - u.z) > R) continue;
            if (p.kind === 'ammo') {
                // Take what fits; the rest stays on the floor.
                const take = Math.min(p.mags, Math.floor(C().ammo.max - u.mags + 1e-6));
                if (take <= 0) continue;
                u.mags += take; p.mags -= take; w.pickupRev++;
                w.events.push({ t: 'pickup', id: u.id, kind: 'ammo', label: `弹匣 ×${take}`, x: p.x, z: p.z });
                if (p.mags <= 0) w.pickups.splice(i, 1);
                continue;
            }
            if (!useItem(w, u, p.item)) continue;
            w.pickups.splice(i, 1); w.pickupRev++;
            w.events.push({ t: 'pickup', id: u.id, kind: 'item', item: p.item, label: pickupLabel(p), x: p.x, z: p.z });
        }
    }
    // The weapon or attachment a soldier could pick up right now.
    function nearestInteract(w, u) {
        let best = null, bd = C().unit.interactRadius;
        for (const p of w.pickups) {
            if (p.kind !== 'weapon' && p.kind !== 'mod') continue;
            // An attachment the gun in hand already has at full level is left lying.
            if (p.kind === 'mod' && !Weapons.canTake(u.weapons[u.cur], p.slot, p.mod)) continue;
            const d = Math.hypot(p.x - u.x, p.z - u.z);
            if (d < bd) { bd = d; best = p; }
        }
        return best;
    }
    function interact(w, u) {
        const p = nearestInteract(w, u);
        if (!p) return;
        removePickup(w, p);
        if (p.kind === 'weapon') {
            const old = u.weapons[0], gun = p.weapon;
            Weapons.stop(u.weapons[u.cur]);
            u.weapons[0] = gun; u.cur = 0; u.swapT = gun.s.draw;
            if (old) addPickup(w, { kind: 'weapon', weapon: old, x: u.x, z: u.z });
            // The first hand to pick a gun up also gets some rounds for it.
            if (!gun.bonusTaken && !gun.s.free) {
                gun.bonusTaken = true;
                u.mags = Math.min(C().ammo.max, u.mags + C().ammo.withWeapon);
            }
            w.events.push({ t: 'swap', id: u.id, time: u.swapT });
        } else {
            // An attachment goes on the gun in hand. The same one again raises its level;
            // a different one replaces it, and the old one drops at its level.
            const wpn = u.weapons[u.cur], prev = wpn.mods[p.slot], prevLv = Weapons.level(wpn, p.slot), lv = p.level || 1;
            if (prev === p.mod) wpn.lv[p.slot] = Math.min(Weapons.MAX_LEVEL, prevLv + lv);
            else {
                wpn.mods[p.slot] = p.mod; wpn.lv[p.slot] = lv;
                if (prev) addPickup(w, { kind: 'mod', slot: p.slot, mod: prev, level: prevLv, x: u.x, z: u.z });
            }
            Weapons.recompute(wpn);
            p.level = wpn.lv[p.slot]; // for the pick-up label: the level now on the gun
        }
        w.events.push({ t: 'pickup', id: u.id, kind: p.kind, label: pickupLabel(p), x: p.x, z: p.z });
    }

    // ---- the step ----
    function step(w, dt, inputs = {}) {
        w.time += dt; w.tick++;
        for (const u of w.units) { u.px = u.x; u.pz = u.z; u.pa = u.aim; }
        if (w.zone) Zone.step(w, dt);
        if (w.waves) Zombies.waveStep(w, dt);
        Perception.update(w);
        for (let i = 0; i < w.units.length; i++) {
            const u = w.units[i];
            if (!u.alive) continue;
            if (u.kind === 'soldier') stepSoldier(w, u, u.dummy ? Range.move(w, u, dt) : u.isBot ? Bot.think(w, u, dt) : inputs[u.id] || IDLE, dt);
            else Zombies.step(w, u, dt);
        }
        stepBullets(w, dt);
        Nades.step(w, dt);
        if (w.range) Range.step(w, dt);
        separate(w);
        // Dead zombies leave the world; their bodies are the views' business.
        if (w.waves) {
            for (let i = w.units.length - 1; i >= 0; i--) {
                const u = w.units[i];
                if (u.kind === 'zombie' && !u.alive) { w.units.splice(i, 1); w.byId.delete(u.id); }
            }
        }
        while (w.noises.length && w.time - w.noises[0].time > 2) w.noises.shift();
        checkEnd(w);
    }

    function stepSoldier(w, u, inp, dt) {
        const U = C().unit;
        u.revealT = Math.max(0, u.revealT - dt);
        if (u.heal > 0) {
            const h = Math.min(u.heal, U.healRate * dt);
            u.hp = Math.min(u.maxHp, u.hp + h); u.heal -= h;
            if (u.hp >= u.maxHp) u.heal = 0;
        }

        moveSoldier(w, u, inp, dt);
        const sp = u.speedNow;
        u.stepAcc += sp * dt;
        if (u.stepAcc >= U.stride) {
            u.stepAcc -= U.stride;
            const loud = stepLoudness(sp);
            if (loud > 0) Perception.noise(w, u, 'step', C().hearing.stepRange * loud);
            else w.events.push({ t: 'quietStep', id: u.id, x: u.x, z: u.z });
        }

        stepWeapon(w, u, inp, dt);
        if (inp.interact) interact(w, u);
        autoPickup(w, u);
    }

    // The gun in hand: its clocks, the reload, the trigger, swapping, throwing, looking it over.
    function stepWeapon(w, u, inp, dt) {
        const wpn = u.weapons[u.cur], s = wpn.s, other = u.weapons[1 - u.cur];
        wpn.cd = Math.max(0, wpn.cd - dt);
        wpn.tailT = Math.max(0, wpn.tailT - dt);
        wpn.cycT = Math.max(0, wpn.cycT - dt);
        wpn.bloom = Math.max(0, wpn.bloom - s.bloomRecover * dt);
        u.swapT = Math.max(0, u.swapT - dt);
        u.firing = false;
        Nades.stepArm(w, u, dt);
        if (wpn.reloadT > 0) stepReload(w, u, wpn, dt);

        // A press of reload is remembered for a moment, until the hands are free for it.
        u.wantReload = inp.reload ? C().reloadBuffer : Math.max(0, u.wantReload - dt);
        const free = u.swapT <= 0 && u.throwT <= 0 && wpn.reloadT <= 0, room = wpn.ammo < s.mag && Weapons.reserve(u, wpn) > 0;
        // An empty gun reloads by itself shortly after its last shot.
        u.dryT = free && wpn.ammo <= 0 && room ? u.dryT + dt : 0;

        if (inp.nade && Nades.start(w, u, inp.nade, inp.nadeD)) { u.wantReload = 0; return stepLook(u, false, dt); }
        if (inp.swap && other && u.throwT <= 0) { swapTo(w, u, 1 - u.cur); return stepLook(u, false, dt); }
        if (free && wpn.cycT <= 0 && room && (u.wantReload > 0 || (C().autoReload > 0 && u.dryT >= C().autoReload))) startReload(w, u, wpn);
        if (inp.fire && u.throwT <= 0) {
            // A shell-by-shell reload stops when you fire with a shell in.
            if (s.shell && wpn.reloadT > 0 && wpn.ammo > 0) { Weapons.stop(wpn); w.events.push({ t: 'reloaded', id: u.id, cut: true }); }
            if (u.swapT <= 0 && wpn.reloadT <= 0 && wpn.cd <= 0) {
                if (wpn.ammo > 0) fire(w, u, wpn);
                else if (Weapons.reserve(u, wpn) > 0) { startReload(w, u, wpn); w.events.push({ t: 'empty', id: u.id }); }
                else {
                    // Dry: click, then fall back to the other gun if it can still shoot.
                    wpn.cd = 0.35;
                    w.events.push({ t: 'empty', id: u.id, dry: true });
                    if (Weapons.usable(u, other)) swapTo(w, u, 1 - u.cur);
                }
            }
        }
        const busy = inp.fire || inp.ads || u.swapT > 0 || u.throwT > 0 || wpn.reloadT > 0 || wpn.cycT > 0;
        stepLook(u, inp.look && !busy, dt, busy);
    }
    // Looking the gun over, only for show: begun by `start`, ended by anything the hands are needed for.
    function stepLook(u, start, dt, busy = true) {
        const I = C().inspect;
        u.lookOut = Math.max(0, u.lookOut - dt);
        if (u.lookOut <= 0 && u.lookCut) { u.lookT = 0; u.lookCut = false; }
        if (u.lookT > 0 && !u.lookCut) {
            u.lookT += dt;
            if (busy || start) { u.lookOut = I.cancel; u.lookCut = true; } else if (u.lookT >= I.dur) u.lookT = 0;
        } else if (start && u.lookT <= 0) u.lookT = dt;
    }
    function stepReload(w, u, wpn, dt) {
        const s = wpn.s;
        wpn.reloadT -= dt;
        if (!s.shell) {
            // The rounds count from the moment the new magazine is home: what the reserve allows.
            const mk = s.marks[wpn.reloadKind];
            if (!wpn.loaded && wpn.reloadDur - wpn.reloadT >= mk.magIn * wpn.reloadDur - 1e-6) {
                const take = Math.min(s.mag - wpn.ammo, Weapons.reserve(u, wpn));
                wpn.loaded = true; wpn.ammo += take; Weapons.spend(u, wpn, take);
            }
            if (wpn.reloadT <= 0) { Weapons.stop(wpn); w.events.push({ t: 'reloaded', id: u.id }); }
            return;
        }
        if (wpn.reloadT > 0) return;
        // Shell by shell: after getting ready, each step loads one, while there are shells and room.
        if (wpn.reloadStage === 'shell' && Weapons.reserve(u, wpn) > 0) {
            wpn.ammo++; Weapons.spend(u, wpn, 1);
            w.events.push({ t: 'shell', id: u.id });
        }
        if (wpn.ammo < s.mag && Weapons.reserve(u, wpn) > 0) { wpn.reloadT = wpn.reloadDur = s.reload; wpn.reloadStage = 'shell'; }
        else { Weapons.stop(wpn); wpn.tailT = s.tail; w.events.push({ t: 'reloaded', id: u.id }); }
    }

    // Movement and aim alone: how far the stick is pushed sets the speed; the
    // sneak key holds it to sneak speed. A guest also runs this for its own
    // soldier, to move at once instead of waiting for the host.
    function moveSoldier(w, u, inp, dt) {
        const U = C().unit;
        const mx = inp.mx || 0, mz = inp.mz || 0, ml = Math.min(1, Math.hypot(mx, mz)), moving = ml > STICK_DEAD;
        // Aiming down the sights, unless the hands are busy, slows the walk.
        const g = u.weapons[u.cur], s = g.s, aiming = inp.ads && u.swapT <= 0 && u.throwT <= 0 && g.reloadT <= 0;
        u.ads = M.clamp(u.ads + (aiming ? dt : -dt) / s.aimTime, 0, 1);
        const speed = moving ? moveSpeed(ml, inp.sneak) * M.lerp(1, C().ads.speed, u.ads) : 0, sneak = moving && speed <= U.sneakSpeed * 1.05;
        const len = Math.hypot(mx, mz) || 1;
        const tvx = moving ? (mx / len) * speed : 0, tvz = moving ? (mz / len) * speed : 0;
        const ax = tvx - u.vx, az = tvz - u.vz, al = Math.hypot(ax, az), maxA = U.accel * dt;
        if (al > maxA) { u.vx += (ax / al) * maxA; u.vz += (az / al) * maxA; } else { u.vx = tvx; u.vz = tvz; }
        u.x += u.vx * dt; u.z += u.vz * dt;
        GameMap.collide(w.map, u);
        u.inBush = GameMap.isBush(w.map, u.x, u.z);
        u.speedNow = Math.hypot(u.vx, u.vz); u.sneaking = sneak;
        if (inp.aim !== null && inp.aim !== undefined && Number.isFinite(inp.aim)) u.aim = M.wrap(inp.aim);
    }

    // Walking speed for a stick pushed `ml` (0..1): none inside the dead zone,
    // rising in a straight line to a run at unit.fullStick; `sneak` caps it at sneak speed.
    const STICK_DEAD = 0.08;
    function moveSpeed(ml, sneak) {
        const U = C().unit, v = U.runSpeed * M.clamp((ml - STICK_DEAD) / (U.fullStick - STICK_DEAD), 0, 1);
        return sneak ? Math.min(v, U.sneakSpeed) : v;
    }
    // How loud a footstep is at speed `sp`, 0..1: silent at sneak speed and below,
    // rising in a straight line to 1 (heard out to hearing.stepRange) at a run.
    function stepLoudness(sp) {
        const U = C().unit, quiet = U.sneakSpeed * 1.05;
        return M.clamp((sp - quiet) / (U.runSpeed - quiet), 0, 1);
    }

    function swapTo(w, u, slot) {
        Weapons.stop(u.weapons[u.cur]);
        u.cur = slot; u.swapT = u.weapons[slot].s.draw; u.wantReload = 0;
        w.events.push({ t: 'swap', id: u.id, time: u.swapT });
    }
    function startReload(w, u, wpn) {
        const s = wpn.s;
        Weapons.stop(wpn);
        u.wantReload = 0;
        wpn.reloadKind = wpn.ammo > 0 ? 'tac' : 'empty';
        if (s.shell) {
            wpn.reloadT = wpn.reloadDur = s.reloadStart; wpn.reloadStage = 'start';
            const shells = Math.min(s.mag - wpn.ammo, Weapons.reserve(u, wpn));
            w.events.push({ t: 'reload', id: u.id, shell: true, kind: wpn.reloadKind, time: s.reloadStart + shells * s.reload });
        } else {
            wpn.reloadT = wpn.reloadDur = s.reload * (wpn.reloadKind === 'empty' ? s.emptyK : 1);
            w.events.push({ t: 'reload', id: u.id, kind: wpn.reloadKind, time: wpn.reloadT });
        }
    }

    function fire(w, u, wpn) {
        const s = wpn.s, rng = w.rng;
        const spread = Weapons.spread(u, wpn);
        wpn.ammo--; wpn.cd = s.interval; wpn.tailT = 0; u.firing = true;
        // The pump or bolt is worked after each shot; a bolt that an empty reload opens anyway waits for it.
        wpn.cycT = wpn.ammo <= 0 && s.marks && s.marks.empty.boltOpen !== undefined ? 0 : s.cycle;
        const dmg = s.dmg, first = w.nextId, pellets = [];
        for (let i = 0; i < s.pellets; i++) {
            const a = s.pellets > 1
                ? u.aim + ((i + 0.5) / s.pellets - 0.5) * 2 * spread + rng.gauss() * spread * 0.15
                : u.aim + rng.gauss() * spread;
            w.bullets.push({
                id: w.nextId++, owner: u.id, team: u.team, kind: 'bullet', weapon: s.type,
                x: u.x, z: u.z, dx: Math.cos(a), dz: Math.sin(a), speed: s.speed * (s.pellets > 1 ? rng.range(0.88, 1.08) : 1),
                travel: 0, range: s.range * (s.pellets > 1 ? rng.range(0.85, 1.05) : 1), dmg, knock: s.knock,
                armorMul: s.armorMul, fleshMul: s.fleshMul, pierce: s.pierce, hits: null, start: u.r + s.len * 0.6
            });
            // Each pellet's line, so a guest can draw the same rounds.
            const b = w.bullets[w.bullets.length - 1];
            pellets.push([round(b.dx, 4), round(b.dz, 4), round(b.speed, 2), round(b.range, 2)]);
        }
        wpn.bloom = Math.min(s.bloomMax, wpn.bloom + s.bloom);
        if (s.selfKnock) { u.vx -= Math.cos(u.aim) * s.selfKnock; u.vz -= Math.sin(u.aim) * s.selfKnock; }
        if (!s.suppressed) u.revealT = C().vision.shotReveal;
        Perception.noise(w, u, s.suppressed ? 'shotQuiet' : 'shot', s.noise);
        w.events.push({ t: 'shot', id: u.id, x: u.x, z: u.z, aim: u.aim, weapon: s.type, sound: s.sound, suppressed: s.suppressed, shake: s.shake, kick: s.kick, len: s.len, first, count: s.pellets, team: u.team, start: round(u.r + s.len * 0.6, 3), pellets });
    }

    function stepBullets(w, dt) {
        const map = w.map;
        for (let i = w.bullets.length - 1; i >= 0; i--) {
            const b = w.bullets[i];
            let move = b.speed * dt;
            if (b.travel + move > b.range) move = b.range - b.travel;
            const wallD = GameMap.raycast(map, b.x, b.z, b.dx, b.dz, move, GameMap.shotBlock);
            const nx = GameMap.hit.nx, nz = GameMap.hit.nz;
            let best = null, bestT = wallD;
            for (const u of w.units) {
                if (!u.alive || u.id === b.owner || u.team === b.team || u.spawnT > 0) continue;
                if (b.hits && b.hits.includes(u.id)) continue;
                const t = M.rayCircle(b.x, b.z, b.dx, b.dz, u.x, u.z, u.r + (b.radius || 0));
                if (t >= 0 && t < bestT) { bestT = t; best = u; }
            }
            if (best) {
                b.x += b.dx * bestT; b.z += b.dz * bestT; b.travel += bestT;
                damage(w, best, b.dmg, {
                    srcId: b.owner, dir: { x: b.dx, z: b.dz }, knock: b.knock, armorMul: b.armorMul, fleshMul: b.fleshMul,
                    weapon: b.weapon, kind: b.kind, x: b.x, z: b.z, bullet: b.id
                });
                if (b.pierce > 0 && best.kind === 'zombie') {
                    b.pierce--; b.dmg *= 0.75;
                    (b.hits || (b.hits = [])).push(best.id);
                    continue;
                }
                w.bullets.splice(i, 1);
                continue;
            }
            if (wallD < move) {
                b.x += b.dx * wallD; b.z += b.dz * wallD;
                w.events.push({ t: 'impact', x: b.x, z: b.z, nx, nz, kind: b.kind, owner: b.owner, bid: b.id, tile: GameMap.at(map, GameMap.hit.ix, GameMap.hit.iz) });
                w.bullets.splice(i, 1);
                continue;
            }
            b.x += b.dx * move; b.z += b.dz * move; b.travel += move;
            if (b.travel >= b.range - 1e-6) {
                if (b.kind === 'acid') w.events.push({ t: 'impact', x: b.x, z: b.z, nx: 0, nz: 0, kind: 'acid', tile: 0 });
                w.bullets.splice(i, 1);
            }
        }
    }

    // ---- damage ----
    // o: { srcId, dir: {x, z}, knock, armorMul, fleshMul, weapon, kind, x, z, bullet (its id) }
    function damage(w, t, amount, o) {
        if (!t.alive || amount <= 0) return;
        let dmg = amount, toArmor = 0;
        if (t.kind === 'soldier' && t.armor > 0 && o.kind !== 'zone') {
            const am = o.armorMul || 1, ad = dmg * am;
            if (ad <= t.armor) { t.armor -= ad; toArmor = ad; dmg = 0; } else { toArmor = t.armor; dmg = (ad - t.armor) / am; t.armor = 0; }
        }
        dmg *= o.fleshMul || 1;
        const toHp = Math.min(t.hp, dmg);
        t.hp -= dmg;
        const src = unit(w, o.srcId);
        if (src && src.stats && src.team !== t.team) src.stats.damage += toHp + toArmor;
        t.lastHitBy = o.srcId; t.lastHitT = w.time;
        if (o.dir && o.knock) {
            const m = t.mass || 1, before = Math.hypot(t.vx, t.vz);
            t.vx += (o.dir.x * o.knock) / m; t.vz += (o.dir.z * o.knock) / m;
            // Pellets stack, so the shove is capped: a blast staggers, it does not launch.
            const cap = Math.max(before, t.kind === 'zombie' ? C().feel.knockCapZombie : C().feel.knockCapSoldier), sp = Math.hypot(t.vx, t.vz);
            if (sp > cap) { t.vx *= cap / sp; t.vz *= cap / sp; }
        }
        const killed = t.hp <= 0;
        w.events.push({
            t: 'hit', id: t.id, src: o.srcId, x: o.x ?? t.x, z: o.z ?? t.z, dx: o.dir ? o.dir.x : 0, dz: o.dir ? o.dir.z : 0,
            dmg: toHp + toArmor, hp: toHp, armor: toArmor > 0 && toHp <= 0, killed, kind: t.kind, ztype: t.ztype, weapon: o.weapon, how: o.kind,
            bid: o.bullet
        });
        if (t.kind === 'zombie') Zombies.onHit(w, t, dmg, o);
        else if (t.brain) Bot.onHit(w, t, o);
        if (killed) kill(w, t, o);
    }

    function kill(w, t, o) {
        t.alive = false; t.hp = 0; t.deathT = w.time;
        const killer = unit(w, o.srcId);
        if (killer && killer !== t && killer.stats && killer.team !== t.team) killer.stats.kills++;
        w.events.push({
            t: 'death', id: t.id, killer: o.srcId, x: t.x, z: t.z, dx: o.dir ? o.dir.x : 0, dz: o.dir ? o.dir.z : 0,
            kind: t.kind, ztype: t.ztype, weapon: o.weapon, how: o.kind, overkill: -t.hp
        });
        if (t.dummy) return;
        if (t.kind === 'soldier') {
            // Placement: how many sides were still standing, counting this one's.
            const teams = new Set();
            for (const u of w.units) if (u.kind === 'soldier' && u.alive) teams.add(u.team);
            t.place = teams.has(t.team) ? 0 : teams.size + 1;
            for (const u of w.units) if (u.kind === 'soldier' && u.team === t.team && !u.alive && !u.place) u.place = t.place;
            // What the fallen carried is left on the floor.
            if (t.weapons[0]) addPickup(w, { kind: 'weapon', weapon: t.weapons[0], x: t.x, z: t.z });
            addPickup(w, ammoBox(w, t.x + w.rng.range(-0.6, 0.6), t.z + w.rng.range(-0.6, 0.6), Math.max(1, Math.floor(t.mags))));
            if (w.rng.chance(C().loot.fallenItem)) addPickup(w, { kind: 'item', item: w.rng.chance(0.5) ? 'medkit' : 'armor', x: t.x + w.rng.range(-0.7, 0.7), z: t.z + w.rng.range(-0.7, 0.7) });
        } else Zombies.onDeath(w, t, o);
    }

    // o, for a grenade: { weapon, team (spared, but for the thrower), self (the thrower's share of the damage), nid (its id) }
    function explode(w, x, z, radius, dmg, knock, srcId, o = {}) {
        w.events.push({ t: 'explosion', x, z, radius, nid: o.nid });
        Perception.noise(w, null, 'blast', 30, { x, z });
        // Walls and crates shelter from it; a grenade up on a crate goes off over the others.
        const shield = GameMap.tileAt(w.map, x, z) === GameMap.COVER ? GameMap.sightBlock : GameMap.shotBlock;
        for (const u of [...w.units]) {
            if (!u.alive || (o.team !== undefined && u.team === o.team && u.id !== srcId)) continue;
            const d = Math.hypot(u.x - x, u.z - z);
            if (d > radius + u.r || !GameMap.clear(w.map, x, z, u.x, u.z, shield)) continue;
            const f = 1 - M.clamp((d - u.r) / radius, 0, 1) * 0.6;
            const dir = d > 0.01 ? { x: (u.x - x) / d, z: (u.z - z) / d } : { x: 1, z: 0 };
            damage(w, u, dmg * f * (o.self !== undefined && u.id === srcId ? o.self : 1), { srcId, dir, knock: knock * f, kind: 'blast', weapon: o.weapon || 'blast', x: u.x, z: u.z });
        }
    }

    // Bodies may not overlap: heavier ones push lighter ones aside.
    function separate(w) {
        const us = w.units;
        for (let i = 0; i < us.length; i++) {
            const a = us[i];
            if (!a.alive || a.spawnT > 0) continue;
            for (let j = i + 1; j < us.length; j++) {
                const b = us[j];
                if (!b.alive || b.spawnT > 0) continue;
                const dx = b.x - a.x, dz = b.z - a.z, rr = a.r + b.r;
                if (Math.abs(dx) >= rr || Math.abs(dz) >= rr) continue;
                const d2 = dx * dx + dz * dz;
                if (d2 >= rr * rr) continue;
                const d = Math.sqrt(d2) || 0.001, push = rr - d, ma = a.mass || 1, mb = b.mass || 1;
                const nx = d > 0.001 ? dx / d : 1, nz = d > 0.001 ? dz / d : 0;
                a.x -= nx * push * (mb / (ma + mb)); a.z -= nz * push * (mb / (ma + mb));
                b.x += nx * push * (ma / (ma + mb)); b.z += nz * push * (ma / (ma + mb));
            }
        }
        for (const u of us) if (u.alive) GameMap.collide(w.map, u);
    }

    function checkEnd(w) {
        if (w.over) return;
        if (w.range) return; // the range never ends by itself
        const me = local(w);
        if (w.mode === 'zombie') {
            if (!me.alive) finish(w, { win: false, wave: w.waves.n, kills: me.stats.kills, score: w.waves.score, time: w.time });
            return;
        }
        const teams = new Set();
        for (const u of w.units) if (u.kind === 'soldier' && u.alive) teams.add(u.team);
        if (teams.size <= 1) {
            const winner = teams.size ? [...teams][0] : -1;
            for (const u of w.units) if (u.kind === 'soldier' && u.team === winner) u.place = 1;
            // `winner` is the side left standing (-1: nobody); the rest is the local soldier's.
            finish(w, me
                ? { winner, win: winner === me.team, place: me.team === winner ? 1 : me.place, kills: me.stats.kills, damage: Math.round(me.stats.damage), time: w.time }
                : { winner, win: false, place: 0, kills: 0, damage: 0, time: w.time });
        }
    }
    function finish(w, result) {
        w.over = true; w.result = result;
        w.events.push({ t: 'over', result });
    }

    const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };

    return { create, step, unit, local, addSoldier, loadout, damage, explode, addPickup, randomLoot, ammoBox, nearestInteract, pickupLabel, removePickup, moveSpeed, stepLoudness, moveSoldier, botify, IDLE };
})();
