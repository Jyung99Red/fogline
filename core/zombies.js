// Zombie mode: the waves and the zombies themselves. Zombies hunt by sight
// and by sound (every unsuppressed shot calls them), walk a shared flow
// field toward the living, and can be staggered out of an attack.
const Zombies = (() => {
    const C = () => gameConfig;
    const turn = (a, to, max) => a + M.clamp(M.angleDiff(a, to), -max, max);

    function createWaves() {
        return { n: 0, state: 'break', t: C().waves.firstBreak, queue: [], total: 0, left: 0, spawnT: 0, score: 0, kills: 0, flowT: 0, huntT: 0, hpMul: 1 };
    }

    function composition(n, rng) {
        const W = C().waves, total = W.baseCount + (n - 1) * W.perWave, list = [];
        const share = { runner: n >= 2 ? Math.min(0.35, 0.12 + n * 0.03) : 0, bloater: n >= 3 ? 0.12 : 0, spitter: n >= 4 ? 0.1 : 0 };
        const brutes = n >= 4 ? 1 + Math.floor((n - 4) / 2) : 0;
        while (list.length < total - brutes) {
            let r = rng.next(), type = 'walker';
            for (const k in share) { r -= share[k]; if (r < 0) { type = k; break; } }
            list.push(type);
        }
        rng.shuffle(list);
        // Brutes come in the second half of the wave.
        for (let i = 0; i < brutes; i++) list.splice(Math.floor(list.length * rng.range(0.5, 0.9)), 0, 'brute');
        return list;
    }

    function waveStep(w, dt) {
        const W = w.waves, cfg = C().waves, me = Sim.local(w), rng = w.rng;
        W.flowT -= dt;
        if (W.flowT <= 0) {
            W.flowT = 0.3;
            const src = w.units.filter(u => u.kind === 'soldier' && u.alive);
            if (src.length) w.flow = GameMap.flowField(w.map, src, w.flow);
        }
        if (!me || !me.alive) return;
        let alive = 0;
        for (const u of w.units) if (u.kind === 'zombie' && u.alive) alive++;
        if (W.state === 'break') {
            W.t -= dt;
            if (W.t <= 0) {
                W.n++; W.queue = composition(W.n, rng); W.total = W.queue.length; W.state = 'wave'; W.spawnT = 0.5;
                W.hpMul = 1 + (W.n - 1) * cfg.hpGrowth;
                w.events.push({ t: 'wave', n: W.n, count: W.total });
            }
        } else {
            W.spawnT -= dt;
            if (W.queue.length && W.spawnT <= 0 && alive < cfg.maxAlive) {
                const p = spawnPoint(w, me);
                spawn(w, W.queue.shift(), p.x, p.z);
                alive++;
                W.spawnT = Math.max(cfg.spawnInterval[1], cfg.spawnInterval[0] - (W.n - 1) * 0.07) * rng.range(0.6, 1.4);
            }
            if (!W.queue.length && alive === 0) {
                W.state = 'break'; W.t = cfg.breakTime;
                w.events.push({ t: 'waveClear', n: W.n });
                supplies(w, me);
                Nades.give(me, C().nades.waveBonus);
            }
            // Idle zombies are pointed at the living now and then, so a wave never stalls.
            W.huntT -= dt;
            if (W.huntT <= 0) {
                W.huntT = cfg.huntPulse;
                for (const u of w.units) if (u.kind === 'zombie' && u.alive && !u.targetId && rng.chance(0.5)) { u.targetId = me.id; u.awareT = 8; }
            }
        }
        W.left = W.queue.length + alive;
    }

    // Somewhere out of the player's sight and not too close.
    function spawnPoint(w, me) {
        const cfg = C().waves, map = w.map, probe = { x: 0, z: 0, r: 0.5, alive: true, inBush: false };
        const cands = [...map.spawns, ...map.loot.filter(l => !l.tier)];
        for (let i = 0; i < 6; i++) cands.push(GameMap.randomWalkable(map, w.rng));
        const ok = cands.filter(p => {
            probe.x = p.x; probe.z = p.z;
            return Math.hypot(p.x - me.x, p.z - me.z) >= cfg.minSpawnDist && !Perception.sees(w, me, probe);
        });
        if (ok.length) return w.rng.pick(ok);
        let best = cands[0], bd = -1;
        for (const p of cands) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d > bd) { bd = d; best = p; } }
        return best;
    }

    function supplies(w, me) {
        const spots = w.map.loot.filter(l => !l.tier).map(l => ({ l, d: Math.hypot(l.x - me.x, l.z - me.z) }))
            .filter(o => o.d > 4).sort((a, b) => a.d - b.d).slice(0, C().waves.supplyDrops + 2);
        w.rng.shuffle(spots);
        // Every drop holds ammunition; the rest are a draw from the loot table.
        spots.slice(0, C().waves.supplyDrops).forEach(({ l }, i) => {
            const p = Sim.addPickup(w, i === 0 ? Sim.ammoBox(w, l.x, l.z, C().ammo.box * 2) : Sim.randomLoot(w, l.x, l.z));
            w.events.push({ t: 'supply', x: p.x, z: p.z });
        });
    }

    function spawn(w, type, x, z) {
        const Z = C().zombies[type], rng = w.rng, me = Sim.local(w);
        const u = {
            id: w.nextId++, kind: 'zombie', ztype: type, team: 'z', x, z, px: x, pz: z, vx: 0, vz: 0, r: Z.radius, mass: Z.mass,
            aim: rng.range(-Math.PI, Math.PI), pa: 0, hp: Z.hp * w.waves.hpMul, maxHp: Z.hp * w.waves.hpMul, alive: true,
            speed: Z.speed * rng.range(0.9, 1.12), state: 'idle', stateT: 0, atkCd: 0, specialCd: rng.range(1, 3), staggerT: 0,
            targetId: rng.chance(C().waves.huntChance) && me ? me.id : 0, awareT: 6, lastKnown: null, heardSeq: w.noiseSeq || 0,
            senseT: rng.next() * 0.2, wanderT: 0, wander: null, groanT: rng.range(1, 6), stepAcc: 0, spawnT: 0.9, inBush: false
        };
        u.pa = u.aim;
        w.units.push(u); w.byId.set(u.id, u);
        w.events.push({ t: 'zspawn', id: u.id, x, z, ztype: type });
        return u;
    }

    function sense(w, u, Z, dt) {
        for (const s of w.units) {
            if (s.kind !== 'soldier' || !s.alive) continue;
            const d = Math.hypot(s.x - u.x, s.z - u.z);
            if (d > Z.sight || (s.inBush && d > 2.5)) continue;
            if (d > 2.5 && Math.abs(M.angleDiff(u.aim, Math.atan2(s.z - u.z, s.x - u.x))) > 1.3) continue;
            if (!GameMap.clear(w.map, u.x, u.z, s.x, s.z, GameMap.sightBlock) || Perception.smoked(w, u.x, u.z, s.x, s.z)) continue;
            u.targetId = s.id; u.awareT = 7; u.lastKnown = { x: s.x, z: s.z };
        }
        for (let i = w.noises.length - 1; i >= 0; i--) {
            const n = w.noises[i];
            if (n.seq <= u.heardSeq) break;
            if (n.team === 'z' || Math.hypot(n.x - u.x, n.z - u.z) > n.range) continue;
            if (n.src) u.targetId = n.src;
            u.awareT = Math.max(u.awareT, 6); u.lastKnown = { x: n.x, z: n.z };
        }
        u.heardSeq = w.noiseSeq || 0;
        u.awareT -= dt;
        if (u.awareT <= 0) u.targetId = 0;
    }

    function step(w, u, dt) {
        const Z = C().zombies[u.ztype], map = w.map, rng = w.rng;
        if (u.spawnT > 0) { u.spawnT -= dt; return; }
        u.atkCd -= dt; u.specialCd -= dt; u.staggerT = Math.max(0, u.staggerT - dt);
        u.senseT -= dt;
        if (u.senseT <= 0) { const el = 0.2 + rng.next() * 0.1; sense(w, u, Z, el - u.senseT); u.senseT = el; }
        const tgt = u.targetId ? Sim.unit(w, u.targetId) : null, live = tgt && tgt.alive ? tgt : null;
        let dx = 0, dz = 0, d = Infinity;
        if (live) { dx = live.x - u.x; dz = live.z - u.z; d = Math.hypot(dx, dz) || 0.001; }
        const face = () => { if (live) u.aim = turn(u.aim, Math.atan2(dz, dx), 9 * dt); };
        let want = null, speed = u.speed;

        switch (u.state) {
            case 'windup':
                u.stateT -= dt; speed = 0; face();
                if (u.stateT <= 0) {
                    if (live && d < Z.reach + live.r + u.r + 0.3 && Math.abs(M.angleDiff(u.aim, Math.atan2(dz, dx))) < 1.2) {
                        Sim.damage(w, live, Z.dmg, { srcId: u.id, dir: { x: dx / d, z: dz / d }, knock: 4 * u.mass, kind: 'claw', weapon: 'claw', x: live.x, z: live.z });
                    }
                    w.events.push({ t: 'zswing', id: u.id, x: u.x, z: u.z, ztype: u.ztype });
                    u.state = 'recover'; u.stateT = Z.recover;
                }
                break;
            case 'recover':
                u.stateT -= dt; speed *= 0.25;
                if (u.stateT <= 0) u.state = 'chase';
                break;
            case 'chargeWindup':
                u.stateT -= dt; speed = 0; face();
                if (u.stateT <= 0) {
                    u.state = 'charge'; u.stateT = Z.chargeTime; u.chargeHit = false;
                    u.chargeDir = { x: Math.cos(u.aim), z: Math.sin(u.aim) };
                    w.events.push({ t: 'zcharge', id: u.id, x: u.x, z: u.z });
                }
                break;
            case 'charge':
                u.stateT -= dt;
                u.vx = u.chargeDir.x * Z.chargeSpeed; u.vz = u.chargeDir.z * Z.chargeSpeed;
                if (live && !u.chargeHit && d < u.r + live.r + 0.35) {
                    u.chargeHit = true;
                    Sim.damage(w, live, Z.chargeDmg, { srcId: u.id, dir: u.chargeDir, knock: Z.chargeKnock, kind: 'charge', weapon: 'charge', x: live.x, z: live.z });
                    w.events.push({ t: 'zslam', id: u.id, x: live.x, z: live.z });
                }
                break;
            case 'fuse':
                u.stateT -= dt; speed *= 0.3; face();
                if (u.stateT <= 0) { Sim.damage(w, u, u.hp + 999, { srcId: u.id, kind: 'blast', weapon: 'fuse' }); return; }
                break;
            case 'spitWindup':
                u.stateT -= dt; speed = 0; face();
                if (u.stateT <= 0) { if (live) spit(w, u, Z, live, d); u.state = 'chase'; u.specialCd = Z.spitCd * rng.range(0.8, 1.2); }
                break;
            default:
                if (live) {
                    u.state = 'chase';
                    if (Z.reach > 0 && d < Z.reach + live.r + u.r && u.atkCd <= 0) {
                        u.state = 'windup'; u.stateT = Z.windup; u.atkCd = Z.cooldown;
                        w.events.push({ t: 'zwindup', id: u.id, x: u.x, z: u.z, ztype: u.ztype }); break;
                    }
                    if (u.ztype === 'brute' && u.specialCd <= 0 && d > Z.chargeMin && d < Z.chargeMax && GameMap.lineWalkable(map, u.x, u.z, live.x, live.z, u.r * 0.7)) {
                        u.state = 'chargeWindup'; u.stateT = Z.chargeWindup; u.specialCd = Z.chargeCd;
                        w.events.push({ t: 'zroar', id: u.id, x: u.x, z: u.z }); break;
                    }
                    if (u.ztype === 'bloater' && d < Z.trigger) {
                        u.state = 'fuse'; u.stateT = Z.fuse;
                        w.events.push({ t: 'zfuse', id: u.id, x: u.x, z: u.z }); break;
                    }
                    if (u.ztype === 'spitter' && u.specialCd <= 0 && d < Z.spitRange && d > 2.5 && GameMap.clear(map, u.x, u.z, live.x, live.z, GameMap.shotBlock)) {
                        u.state = 'spitWindup'; u.stateT = Z.spitWindup;
                        w.events.push({ t: 'zspitwind', id: u.id, x: u.x, z: u.z }); break;
                    }
                    if (d < 9 && GameMap.lineWalkable(map, u.x, u.z, live.x, live.z, u.r * 0.7)) want = { x: dx / d, z: dz / d };
                    else if (w.flow) want = GameMap.flowDir(map, w.flow, u.x, u.z);
                    // A spitter keeps its distance and circles.
                    if (u.ztype === 'spitter' && d < Z.keepDist && d > 2.2) want = { x: -dz / d * (u.id % 2 ? 1 : -1), z: dx / d * (u.id % 2 ? 1 : -1) };
                } else {
                    u.state = 'idle';
                    if (u.lastKnown && Math.hypot(u.lastKnown.x - u.x, u.lastKnown.z - u.z) > 1.2) {
                        const lx = u.lastKnown.x - u.x, lz = u.lastKnown.z - u.z, l = Math.hypot(lx, lz);
                        want = GameMap.lineWalkable(map, u.x, u.z, u.lastKnown.x, u.lastKnown.z, u.r * 0.7) ? { x: lx / l, z: lz / l } : null;
                        if (!want) u.lastKnown = null;
                        speed *= 0.6;
                    } else {
                        u.lastKnown = null;
                        u.wanderT -= dt;
                        if (u.wanderT <= 0) { u.wanderT = rng.range(2, 5); u.wander = rng.chance(0.4) ? null : rng.range(-Math.PI, Math.PI); }
                        if (u.wander !== null) { want = { x: Math.cos(u.wander), z: Math.sin(u.wander) }; speed *= 0.35; }
                    }
                }
        }
        if (u.staggerT > 0) speed *= 0.2;
        if (u.state !== 'charge') {
            const tvx = want ? want.x * speed : 0, tvz = want ? want.z * speed : 0;
            const ax = tvx - u.vx, az = tvz - u.vz, al = Math.hypot(ax, az), maxA = (u.ztype === 'runner' ? 26 : 13) * dt;
            if (al > maxA) { u.vx += (ax / al) * maxA; u.vz += (az / al) * maxA; } else { u.vx = tvx; u.vz = tvz; }
        }
        const ox = u.x, oz = u.z;
        u.x += u.vx * dt; u.z += u.vz * dt;
        GameMap.collide(map, u);
        if (u.state === 'charge') {
            const moved = Math.hypot(u.x - ox, u.z - oz) / dt;
            if (u.stateT <= 0 || moved < Z.chargeSpeed * 0.4) {
                if (moved < Z.chargeSpeed * 0.4) w.events.push({ t: 'zslam', id: u.id, x: u.x, z: u.z, wall: true });
                u.state = 'recover'; u.stateT = Z.recover; u.vx *= 0.2; u.vz *= 0.2;
            }
        }
        u.inBush = GameMap.isBush(map, u.x, u.z);
        if (want && u.state !== 'windup' && u.state !== 'charge') u.aim = turn(u.aim, Math.atan2(want.z, want.x), 6 * dt);
        const sp = Math.hypot(u.vx, u.vz);
        u.speedNow = sp;
        u.stepAcc += sp * dt;
        if (u.stepAcc > (u.ztype === 'brute' ? 2.2 : 1.5)) {
            u.stepAcc = 0;
            if (sp > 1.5) Perception.noise(w, u, 'zstep', C().hearing.zombieStepRange * (u.ztype === 'brute' ? 1.6 : 1));
        }
        u.groanT -= dt;
        if (u.groanT <= 0) { u.groanT = rng.range(3, 8); Perception.noise(w, u, 'groan', C().hearing.groanRange); }
    }

    function spit(w, u, Z, live, d) {
        const t = (d / Z.spitSpeed) * 0.6;
        const ax = live.x + live.vx * t - u.x, az = live.z + live.vz * t - u.z, l = Math.hypot(ax, az) || 1;
        w.bullets.push({
            id: w.nextId++, owner: u.id, team: 'z', kind: 'acid', weapon: 'acid', x: u.x, z: u.z, dx: ax / l, dz: az / l,
            speed: Z.spitSpeed, travel: 0, range: Z.spitRange + 2, dmg: Z.spitDmg, knock: 1, armorMul: 1, fleshMul: 1, pierce: 0, radius: 0.15, start: 0.4
        });
        w.events.push({ t: 'zspit', id: u.id, x: u.x, z: u.z });
    }

    function onHit(w, u, dmg, o) {
        const Z = C().zombies[u.ztype];
        const src = o.srcId ? Sim.unit(w, o.srcId) : null;
        if (src && src.kind === 'soldier') { u.targetId = src.id; u.awareT = 8; }
        if (dmg >= Z.staggerDmg && u.state !== 'charge') {
            u.staggerT = Math.min(0.45, 0.12 + dmg / 120);
            // A hard hit breaks an attack being wound up.
            if (u.state === 'windup' || u.state === 'spitWindup' || u.state === 'chargeWindup') { u.state = 'chase'; u.atkCd = 0.3; }
        }
    }

    function onDeath(w, u, o) {
        const Z = C().zombies[u.ztype], W = w.waves, src = o.srcId ? Sim.unit(w, o.srcId) : null;
        W.kills++;
        if (src && src.kind === 'soldier') W.score += Z.score;
        if (u.ztype === 'bloater' && !u.exploded) {
            u.exploded = true;
            Sim.explode(w, u.x, u.z, Z.blastRadius, Z.blastDmg, Z.blastKnock, src && src.kind === 'soldier' ? src.id : u.id);
        }
        if (w.rng.chance(C().waves.ammoDropChance)) Sim.addPickup(w, Sim.ammoBox(w, u.x, u.z, 1));
        else if (w.rng.chance(C().waves.dropChance)) Sim.addPickup(w, Sim.randomLoot(w, u.x, u.z));
    }

    return { createWaves, waveStep, step, onHit, onDeath, spawn };
})();
