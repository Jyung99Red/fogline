// The match: units, bullets, pick-ups, the zone or the zombie waves, and
// the rules that tie them together. One call to `step` advances the world
// by a fixed time step given each human's input; bots and zombies think
// inside it. What happened is appended to `world.events` for the views
// and sound to read (and, later, for a host to send to guests).
// No DOM, no three.js.
const Sim = (() => {
    const C = () => gameConfig;
    const IDLE = { mx: 0, mz: 0, aim: null, fire: false, reload: false, swap: false, interact: false, sneak: false };

    function create(opts) {
        const map = GameMap.build(C().map.quadrant);
        const seed = opts.seed ?? ((Math.random() * 4294967296) >>> 0);
        const w = {
            opts, mode: opts.mode, map, seed, rng: M.rng(seed), time: 0, tick: 0,
            units: [], byId: new Map(), bullets: [], pickups: [], events: [], noises: [],
            nextId: 1, over: false, result: null, zone: null, waves: null, flow: null, localId: 0
        };
        if (opts.mode === 'zombie') setupZombie(w); else setupPvp(w);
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
            weapons: [o.primary, Weapons.make('pistol')], cur: 0, swapT: 0, heal: 0,
            buffs: { speed: 0, rage: 0, radar: 0, silent: 0 },
            stepAcc: 0, speedNow: 0, sneaking: false, inBush: false, revealT: 0, firing: false,
            stats: { kills: 0, damage: 0 }, lastHitBy: 0, lastHitT: -99, place: 0, seen: new Set(), brain: null
        };
        u.pa = u.aim;
        if (u.isBot) u.brain = Bot.brain(w, u, w.opts.difficulty || 'normal');
        w.units.push(u); w.byId.set(u.id, u);
        return u;
    }

    function botWeapon(w) {
        const D = C().bots[w.opts.difficulty || 'normal'];
        return Weapons.make(w.rng.pick(C().primaries), Weapons.randomMods(w.rng, w.rng.int(D.mods[0], D.mods[1])));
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
        const names = rng.shuffle([...C().botNames]), lo = w.opts.loadout || { type: 'rifle', mods: {} };
        for (let i = 0; i < 4; i++) {
            const p = spawns[corners[i]], isBot = i > 0;
            addSoldier(w, {
                team: teams[i], x: p.x, z: p.z, isBot, name: isBot ? names[i] : '你',
                primary: isBot ? botWeapon(w) : Weapons.make(lo.type, lo.mods)
            });
        }
        w.localId = w.units[0].id;
        spawnLoot(w, C().loot.chance);
        w.zone = Zone.create(w);
    }

    function setupZombie(w) {
        const c = w.map.center, lo = w.opts.loadout || { type: 'rifle', mods: {} };
        const u = addSoldier(w, { team: 0, x: c.x, z: c.z + 1.5, isBot: false, name: '你', primary: Weapons.make(lo.type, lo.mods) });
        w.localId = u.id;
        spawnLoot(w, C().loot.chance * 0.6);
        w.waves = Zombies.createWaves(w);
    }

    // ---- pick-ups ----
    function randomLoot(w, x, z) {
        const L = C().loot, rng = w.rng, kind = rng.weighted(L.weights);
        if (kind === 'weapon') return { kind: 'weapon', weapon: Weapons.make(rng.pick(C().primaries), Weapons.randomMods(rng, rng.int(L.weaponMods[0], L.weaponMods[1]))), x, z };
        if (kind === 'mod') { const slot = rng.pick(Weapons.SLOTS); return { kind: 'mod', slot, mod: rng.pick(Object.keys(C().mods[slot])), x, z }; }
        return { kind: 'item', item: kind, x, z };
    }
    function spawnLoot(w, chance) {
        for (const spot of w.map.loot) {
            if (spot.tier === 1) {
                const c = C().loot.center;
                addPickup(w, { kind: 'weapon', weapon: Weapons.make(c.weapon, Weapons.randomMods(w.rng, c.mods)), x: spot.x, z: spot.z });
                continue;
            }
            if (w.rng.chance(chance)) addPickup(w, randomLoot(w, spot.x, spot.z));
        }
    }
    function addPickup(w, p) {
        p.id = w.nextId++; p.born = w.time;
        w.pickups.push(p);
        return p;
    }
    function removePickup(w, p) {
        const i = w.pickups.indexOf(p);
        if (i >= 0) w.pickups.splice(i, 1);
    }
    function pickupLabel(p) {
        if (p.kind === 'weapon') return Weapons.label(p.weapon);
        if (p.kind === 'mod') return Weapons.modName(p.slot, p.mod);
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
            case 'adrenaline': u.buffs.speed = I.adrenaline.time; return true;
            case 'rage': u.buffs.rage = I.rage.time; return true;
            case 'radar': u.buffs.radar = I.radar.time; return true;
            case 'silent': u.buffs.silent = I.silent.time; return true;
        }
        return false;
    }
    function autoPickup(w, u) {
        const R = C().unit.pickupRadius;
        for (let i = w.pickups.length - 1; i >= 0; i--) {
            const p = w.pickups[i];
            if (p.kind !== 'item' || Math.abs(p.x - u.x) > R || Math.abs(p.z - u.z) > R) continue;
            if (Math.hypot(p.x - u.x, p.z - u.z) > R || !useItem(w, u, p.item)) continue;
            w.pickups.splice(i, 1);
            w.events.push({ t: 'pickup', id: u.id, kind: 'item', item: p.item, label: pickupLabel(p), x: p.x, z: p.z });
        }
    }
    // The weapon or attachment a soldier could pick up right now.
    function nearestInteract(w, u) {
        let best = null, bd = C().unit.interactRadius;
        for (const p of w.pickups) {
            if (p.kind === 'item') continue;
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
            const old = u.weapons[0];
            old.reloadT = 0;
            u.weapons[0] = p.weapon; u.cur = 0; u.swapT = C().unit.swapTime;
            addPickup(w, { kind: 'weapon', weapon: old, x: u.x, z: u.z });
        } else {
            const wpn = u.weapons[0], prev = wpn.mods[p.slot];
            wpn.mods[p.slot] = p.mod; Weapons.recompute(wpn);
            if (prev) addPickup(w, { kind: 'mod', slot: p.slot, mod: prev, x: u.x, z: u.z });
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
            if (u.kind === 'soldier') stepSoldier(w, u, u.isBot ? Bot.think(w, u, dt) : inputs[u.id] || IDLE, dt);
            else Zombies.step(w, u, dt);
        }
        stepBullets(w, dt);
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
        const U = C().unit, I = C().items, b = u.buffs;
        for (const k in b) if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
        u.revealT = Math.max(0, u.revealT - dt);
        if (u.heal > 0) {
            const h = Math.min(u.heal, U.healRate * dt);
            u.hp = Math.min(u.maxHp, u.hp + h); u.heal -= h;
            if (u.hp >= u.maxHp) u.heal = 0;
        }

        // Movement: a small push of the stick, or the sneak key, walks silently.
        const mx = inp.mx || 0, mz = inp.mz || 0, ml = Math.min(1, Math.hypot(mx, mz)), moving = ml > 0.08;
        const sneak = moving && (inp.sneak || ml < U.sneakStick);
        let speed = moving ? (sneak ? U.sneakSpeed : U.runSpeed) : 0;
        if (b.speed > 0) speed *= I.adrenaline.speedMul;
        const len = Math.hypot(mx, mz) || 1;
        const tvx = moving ? (mx / len) * speed : 0, tvz = moving ? (mz / len) * speed : 0;
        const ax = tvx - u.vx, az = tvz - u.vz, al = Math.hypot(ax, az), maxA = U.accel * dt;
        if (al > maxA) { u.vx += (ax / al) * maxA; u.vz += (az / al) * maxA; } else { u.vx = tvx; u.vz = tvz; }
        u.x += u.vx * dt; u.z += u.vz * dt;
        GameMap.collide(w.map, u);
        u.inBush = GameMap.isBush(w.map, u.x, u.z);
        const sp = Math.hypot(u.vx, u.vz);
        u.speedNow = sp; u.sneaking = sneak;
        u.stepAcc += sp * dt;
        if (u.stepAcc >= U.stride) {
            u.stepAcc -= U.stride;
            if (sp > U.sneakSpeed * 1.12 && !(b.silent > 0)) Perception.noise(w, u, 'step', C().hearing.stepRange);
            else w.events.push({ t: 'quietStep', id: u.id, x: u.x, z: u.z });
        }
        if (inp.aim !== null && inp.aim !== undefined && Number.isFinite(inp.aim)) u.aim = M.wrap(inp.aim);

        // Weapon.
        const wpn = u.weapons[u.cur], s = wpn.s;
        wpn.cd = Math.max(0, wpn.cd - dt);
        u.swapT = Math.max(0, u.swapT - dt);
        wpn.bloom = Math.max(0, wpn.bloom - s.bloomRecover * dt);
        if (wpn.reloadT > 0) {
            wpn.reloadT -= dt;
            if (wpn.reloadT <= 0) { wpn.reloadT = 0; wpn.ammo = s.mag; w.events.push({ t: 'reloaded', id: u.id }); }
        }
        if (inp.swap) {
            wpn.reloadT = 0;
            u.cur = 1 - u.cur; u.swapT = U.swapTime;
            w.events.push({ t: 'swap', id: u.id });
        } else {
            if (inp.reload && wpn.reloadT <= 0 && wpn.ammo < s.mag) startReload(w, u, wpn);
            u.firing = false;
            if (inp.fire && u.swapT <= 0 && wpn.reloadT <= 0 && wpn.cd <= 0) {
                if (wpn.ammo > 0) fire(w, u, wpn);
                else { startReload(w, u, wpn); w.events.push({ t: 'empty', id: u.id }); }
            }
        }
        if (inp.interact) interact(w, u);
        autoPickup(w, u);
    }

    function startReload(w, u, wpn) {
        wpn.reloadT = wpn.s.reload;
        w.events.push({ t: 'reload', id: u.id, time: wpn.s.reload });
    }

    function fire(w, u, wpn) {
        const s = wpn.s, rng = w.rng, U = C().unit;
        wpn.ammo--; wpn.cd = s.interval; u.firing = true;
        const moving = Math.min(1, u.speedNow / U.runSpeed);
        const spread = s.spread + s.moveSpread * moving + wpn.bloom;
        const dmg = s.dmg * (u.buffs.rage > 0 ? C().items.rage.dmgMul : 1);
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
        }
        wpn.bloom = Math.min(s.bloomMax, wpn.bloom + s.bloom);
        if (s.selfKnock) { u.vx -= Math.cos(u.aim) * s.selfKnock; u.vz -= Math.sin(u.aim) * s.selfKnock; }
        if (!s.suppressed) u.revealT = C().vision.shotReveal;
        Perception.noise(w, u, s.suppressed ? 'shotQuiet' : 'shot', s.noise);
        w.events.push({ t: 'shot', id: u.id, x: u.x, z: u.z, aim: u.aim, weapon: s.type, sound: s.sound, suppressed: s.suppressed, shake: s.shake, kick: s.kick, len: s.len });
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
                    weapon: b.weapon, kind: b.kind, x: b.x, z: b.z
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
                w.events.push({ t: 'impact', x: b.x, z: b.z, nx, nz, kind: b.kind, tile: GameMap.at(map, GameMap.hit.ix, GameMap.hit.iz) });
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
    // o: { srcId, dir: {x, z}, knock, armorMul, fleshMul, weapon, kind, x, z }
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
            dmg: toHp + toArmor, armor: toArmor > 0 && toHp <= 0, killed, kind: t.kind, ztype: t.ztype, weapon: o.weapon, how: o.kind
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
        if (t.kind === 'soldier') {
            // Placement: how many sides were still standing, counting this one's.
            const teams = new Set();
            for (const u of w.units) if (u.kind === 'soldier' && u.alive) teams.add(u.team);
            t.place = teams.has(t.team) ? 0 : teams.size + 1;
            for (const u of w.units) if (u.kind === 'soldier' && u.team === t.team && !u.alive && !u.place) u.place = t.place;
            // What the fallen carried is left on the floor.
            addPickup(w, { kind: 'weapon', weapon: t.weapons[0], x: t.x, z: t.z });
            if (w.rng.chance(0.6)) addPickup(w, { kind: 'item', item: w.rng.chance(0.5) ? 'medkit' : 'armor', x: t.x + w.rng.range(-0.7, 0.7), z: t.z + w.rng.range(-0.7, 0.7) });
        } else Zombies.onDeath(w, t, o);
    }

    function explode(w, x, z, radius, dmg, knock, srcId) {
        w.events.push({ t: 'explosion', x, z, radius });
        Perception.noise(w, null, 'blast', 30, { x, z });
        for (const u of [...w.units]) {
            if (!u.alive) continue;
            const d = Math.hypot(u.x - x, u.z - z);
            if (d > radius + u.r || !GameMap.clear(w.map, x, z, u.x, u.z, GameMap.shotBlock)) continue;
            const f = 1 - M.clamp((d - u.r) / radius, 0, 1) * 0.6;
            const dir = d > 0.01 ? { x: (u.x - x) / d, z: (u.z - z) / d } : { x: 1, z: 0 };
            damage(w, u, dmg * f, { srcId, dir, knock: knock * f, kind: 'blast', weapon: 'blast', x: u.x, z: u.z });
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
            finish(w, { winner, win: winner === me.team, place: me.team === winner ? 1 : me.place, kills: me.stats.kills, damage: Math.round(me.stats.damage), time: w.time });
        }
    }
    function finish(w, result) {
        w.over = true; w.result = result;
        w.events.push({ t: 'over', result });
    }

    return { create, step, unit, local, damage, explode, addPickup, randomLoot, nearestInteract, pickupLabel, IDLE };
})();
