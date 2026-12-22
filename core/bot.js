// A computer-played soldier. It obeys the same rules as a human: it sees
// only what its own cone shows (plus what teammates see), hears the same
// footsteps and shots, and acts through the same input a human sends.
const Bot = (() => {
    const C = () => gameConfig;

    function brain(w, u, difficulty) {
        return {
            d: C().bots[difficulty] || C().bots.normal, targetId: 0, reactT: 0, lastSeen: null, heard: null, heardSeq: 0, sneakRoll: false,
            path: [], pathGoal: null, pathT: 0, goal: null, goalT: 0, strafe: 1, strafeT: 0, aimErr: 0, aimErrT: 0,
            stuckT: 0, sx: u.x, sz: u.z, nudgeT: 0, nudge: { x: 0, z: 0 }, mode: 'roam',
            nadeT: w.rng.range(1, 4), aimsRoll: false,
            // The opening: search the home corner and ignore far-off noise until then.
            home: { x: u.x, z: u.z }, lootUntil: w.rng.range(w.mapCfg.ai.lootPhase[0], w.mapCfg.ai.lootPhase[1])
        };
    }

    function think(w, u, dt) {
        const b = u.brain, D = b.d, rng = w.rng, map = w.map, wpn = u.weapons[u.cur], s = wpn.s;
        const inp = { ...Sim.IDLE, aim: u.aim };

        // Whom to fight: the nearest enemy soldier in sight.
        let target = null, td = Infinity;
        for (const id of u.seen) {
            const e = Sim.unit(w, id);
            if (!e || !e.alive || e.kind !== 'soldier') continue;
            const d = M.dist(u, e);
            if (d < td) { td = d; target = e; }
        }
        if (target) {
            if (b.targetId !== target.id) { b.targetId = target.id; b.reactT = D.reaction * rng.range(0.8, 1.25); b.aimsRoll = rng.chance(D.aims); }
            b.lastSeen = { x: target.x, z: target.z, vx: target.vx, vz: target.vz, t: w.time };
            b.heard = null;
        } else {
            b.targetId = 0;
            // What teammates see is known too.
            for (const e of w.units) {
                if (e.kind !== 'soldier' || !e.alive || e.team === u.team) continue;
                if (Perception.teamSees(w, u.team, e.id) && M.dist(u, e) < 35) b.lastSeen = { x: e.x, z: e.z, vx: e.vx, vz: e.vz, t: w.time };
            }
        }
        b.reactT -= dt;

        // What it hears.
        for (let i = w.noises.length - 1; i >= 0; i--) {
            const n = w.noises[i];
            if (n.seq <= b.heardSeq) break;
            if (n.team === u.team || n.team === -1 || n.src === u.id || n.kind === 'shotQuiet' && Math.hypot(n.x - u.x, n.z - u.z) > n.range * 0.6) continue;
            const d = Math.hypot(n.x - u.x, n.z - u.z);
            if (d > n.range || d > C().botInvestigate || (w.time < b.lootUntil && d > w.mapCfg.ai.home)) continue;
            if (!b.heard || n.kind !== 'step' || d < Math.hypot(b.heard.x - u.x, b.heard.z - u.z)) {
                b.heard = { x: n.x + rng.range(-1.5, 1.5), z: n.z + rng.range(-1.5, 1.5), t: w.time };
                b.sneakRoll = rng.chance(D.sneaky);
            }
        }
        b.heardSeq = w.noiseSeq || 0;

        // Weapon upkeep.
        const prim = u.weapons[0];
        if (u.swapT <= 0 && wpn.reloadT <= 0) {
            if (u.cur === 1 && prim && Weapons.usable(u, prim) && (!target || wpn.ammo === 0)) inp.swap = true;
            else if (u.cur === 0 && !Weapons.usable(u, prim)) inp.swap = true;
        }
        if (!target && wpn.ammo < s.mag * 0.6 && wpn.reloadT <= 0 && Weapons.reserve(u, wpn) > 0) inp.reload = true;

        // Where to go.
        const z = w.zone, zr = z ? Zone.target(z) : Infinity, dc = z ? Math.hypot(u.x - z.cx, u.z - z.cz) : 0;
        const lowHp = u.hp < 40 && u.armor < 10;
        let goal = null, mode = 'roam';
        if (z && dc > zr - 1.5) {
            const k = (zr * 0.5) / Math.max(dc, 0.01);
            goal = { x: z.cx + (u.x - z.cx) * k, z: z.cz + (u.z - z.cz) * k }; mode = 'zone';
            if (target && dc < z.r + 1) mode = 'fight';
        } else if (target) mode = 'fight';
        else {
            if (lowHp) { const p = nearestPickup(w, u, p => p.kind === 'item' && (p.item === 'medkit' || p.item === 'armor'), 25); if (p) { goal = p; mode = 'loot'; } }
            if (mode === 'roam' && b.lastSeen && w.time - b.lastSeen.t < 6) { goal = b.lastSeen; mode = 'hunt'; }
            else if (mode === 'roam' && b.heard && w.time - b.heard.t < 9) { goal = b.heard; mode = 'investigate'; }
            if (mode === 'roam') {
                // In the opening, loot near home; a bot with only its pistol will go further for a gun.
                const early = w.time < b.lootUntil, gunless = !u.weapons[0];
                const c = w.map.center, sameQuarter = p => (p.x > c.x) === (b.home.x > c.x) && (p.z > c.z) === (b.home.z > c.z);
                const near = p => gunless && p.kind === 'weapon'
                    ? sameQuarter(p) && Math.hypot(p.x - b.home.x, p.z - b.home.z) < w.mapCfg.ai.gunRadius
                    : Math.hypot(p.x - b.home.x, p.z - b.home.z) < w.mapCfg.ai.home;
                const p = nearestPickup(w, u, p => wants(u, p) && (!early || near(p)), gunless ? w.mapCfg.ai.gunRadius : 22);
                if (p) { goal = p; mode = 'loot'; }
            }
            if (mode === 'roam') {
                b.goalT -= dt;
                if (!b.goal || b.goalT <= 0 || M.dist(u, b.goal) < 1.5 || !safe(z, b.goal.x, b.goal.z)) { b.goal = wanderPoint(w, u); b.goalT = rng.range(6, 12); }
                goal = b.goal;
            }
        }
        if (mode === 'hunt' && M.dist(u, goal) < 1.2) b.lastSeen = null;
        if (mode === 'investigate' && M.dist(u, goal) < 1.2) b.heard = null;
        if (mode === 'loot' && (goal.kind === 'weapon' || goal.kind === 'mod') && M.dist(u, goal) < 1.0) inp.interact = true;
        b.mode = mode;

        // How to move.
        let mvx = 0, mvz = 0;
        if (mode === 'fight') {
            const ex = (target.x - u.x) / td, ez = (target.z - u.z) / td, pref = C().botRange[s.type] || 8;
            let radial = td > pref * 1.25 ? 1 : td < pref * 0.7 ? -0.8 : 0;
            if (lowHp) radial = -1;
            b.strafeT -= dt;
            if (b.strafeT <= 0) { b.strafe = rng.chance(0.5) ? 1 : -1; b.strafeT = rng.range(0.45, 1.3); }
            const sideways = () => { mvx = ex * radial - ez * b.strafe * D.strafe; mvz = ez * radial + ex * b.strafe * D.strafe; };
            sideways();
            const ml = Math.hypot(mvx, mvz);
            if (ml > 0.01 && !GameMap.lineWalkable(map, u.x, u.z, u.x + (mvx / ml) * 1.2, u.z + (mvz / ml) * 1.2, u.r)) { b.strafe *= -1; sideways(); }
            if (!GameMap.clear(map, u.x, u.z, target.x, target.z, GameMap.shotBlock)) { const dir = follow(w, u, b, target, dt); mvx = dir.x; mvz = dir.z; }
        } else if (goal) {
            const dir = follow(w, u, b, goal, dt); mvx = dir.x; mvz = dir.z;
            if (target && mode === 'zone') { /* keep running for the zone, but still shoot below */ }
        }
        // A live frag close by: get away from it before anything else.
        const frag = liveFrag(w, u);
        if (frag) { const dx = u.x - frag.x, dz = u.z - frag.z, d = Math.hypot(dx, dz) || 1; mvx = dx / d; mvz = dz / d; b.nudgeT = 0; }
        // Unstick: if it meant to move and barely did, try a random step and a new path.
        b.stuckT += dt;
        if (b.stuckT > 0.8) {
            if (Math.hypot(u.x - b.sx, u.z - b.sz) < 0.35 && Math.hypot(mvx, mvz) > 0.1) {
                b.pathT = 0; b.nudgeT = 0.35; const a = rng.range(0, M.TAU); b.nudge = { x: Math.cos(a), z: Math.sin(a) };
            }
            b.stuckT = 0; b.sx = u.x; b.sz = u.z;
        }
        if (b.nudgeT > 0) { b.nudgeT -= dt; mvx = b.nudge.x; mvz = b.nudge.z; }
        // Bots move at a run, or sneak: a half-hearted move (a slow strafe) is a sneak.
        const ml = Math.hypot(mvx, mvz);
        inp.mx = ml > 0.1 ? mvx / ml : 0; inp.mz = ml > 0.1 ? mvz / ml : 0;
        inp.sneak = ((mode === 'hunt' || mode === 'investigate') && b.sneakRoll && goal && M.dist(u, goal) < 16) || (ml > 0.1 && ml < 0.55);

        // Where to look: the target (led and a little off), else a lead to follow, else the way ahead.
        let desired;
        if (target) {
            const lead = (td / s.speed) * D.lead;
            b.aimErrT -= dt;
            if (b.aimErrT <= 0) { b.aimErrTo = rng.gauss() * D.aimErr * M.DEG; b.aimErrT = rng.range(0.25, 0.55); }
            b.aimErr += ((b.aimErrTo || 0) - b.aimErr) * M.damp(9, dt);
            desired = Math.atan2(target.z + target.vz * lead - u.z, target.x + target.vx * lead - u.x) + b.aimErr;
        } else if (mode === 'hunt' && b.lastSeen) desired = Math.atan2(b.lastSeen.z - u.z, b.lastSeen.x - u.x);
        else if (b.heard && w.time - b.heard.t < 3) desired = Math.atan2(b.heard.z - u.z, b.heard.x - u.x);
        else if (Math.hypot(mvx, mvz) > 0.1) {
            // Look where it walks, glancing a little either side, smoothed so turns at waypoints do not snap.
            const L = C().botLook;
            b.walkDir = b.walkDir === undefined ? Math.atan2(mvz, mvx) : b.walkDir + M.angleDiff(b.walkDir, Math.atan2(mvz, mvx)) * M.damp(4, dt);
            desired = b.walkDir + Math.sin(w.time * L.glanceRate * M.TAU / 2 + u.id) * L.glance;
        } else desired = u.aim + dt * 0.5;
        const nade = frag ? null : wantsThrow(w, u, b, target, td, lowHp);
        if (nade) { inp.nade = nade.kind; inp.nadeD = nade.d; b.throwAt = nade; }
        // The arm is up: look where the grenade is to go until it leaves the hand.
        if (u.throwT > 0 && b.throwAt) desired = Math.atan2(b.throwAt.z - u.z, b.throwAt.x - u.x);
        const turn = u.throwT > 0 ? D.turnRate * 1.5 : target || (b.heard && w.time - b.heard.t < 1.5) ? D.turnRate : Math.min(D.turnRate, C().botLook.turn);
        inp.aim = u.aim + M.clamp(M.angleDiff(u.aim, desired), -turn * dt, turn * dt);

        // When to pull the trigger.
        if (target && b.reactT <= 0) {
            const ang = Math.atan2(target.z - u.z, target.x - u.x);
            const tol = D.fireCone * M.DEG + Math.atan2(target.r, td) + Math.abs(b.aimErr);
            if (Math.abs(M.angleDiff(inp.aim, ang)) < tol && td < s.range * 0.97 && GameMap.clear(map, u.x, u.z, target.x, target.z, GameMap.shotBlock)) inp.fire = true;
        }
        // Down the sights for a longer shot (a shotgun never needs it).
        inp.ads = !!target && b.aimsRoll && s.pellets <= 1 && td > C().botRange[s.type] * 0.75 && b.reactT < 0.15 && !lowHp;
        return inp;
    }

    // A frag about to hurt it, if it could see or hear it land.
    function liveFrag(w, u) {
        const reach = C().nades.frag.blastRadius + 0.8;
        for (const n of w.nades) {
            if (n.kind !== 'frag' || (n.team === u.team && n.owner !== u.id)) continue;
            const d = Math.hypot(n.x - u.x, n.z - u.z);
            if (d < reach && GameMap.clear(w.map, u.x, u.z, n.x, n.z, GameMap.sightBlock)) return n;
        }
        return null;
    }
    // Whether to throw something now: a frag at an enemy behind a crate, or a
    // little further on from where one was just lost from sight, or smoke between itself and the one it is losing to. Asked once in
    // a while; the bot's difficulty decides how often it takes the chance.
    function wantsThrow(w, u, b, target, td, lowHp) {
        const N = C().nades, rng = w.rng;
        if (u.throwT > 0 || w.time < b.nadeT || u.swapT > 0) return null;
        const last = b.lastSeen;
        let at = null, kind = '';
        if (target && lowHp && u.nades.smoke > 0 && td > 4) { kind = 'smoke'; at = { x: M.lerp(u.x, target.x, 0.45), z: M.lerp(u.z, target.z, 0.45) }; }
        else if (u.nades.frag > 0 && target && !GameMap.clear(w.map, u.x, u.z, target.x, target.z, GameMap.shotBlock)) { kind = 'frag'; at = target; }
        else if (u.nades.frag > 0 && !target && last && w.time - last.t > 0.25 && w.time - last.t < 2) {
            const on = { x: last.x + (last.vx || 0) * 0.8, z: last.z + (last.vz || 0) * 0.8 };
            kind = 'frag'; at = GameMap.clear(w.map, u.x, u.z, on.x, on.z, GameMap.sightBlock) ? on : last;
        }
        if (!at) return null;
        const d = Math.hypot(at.x - u.x, at.z - u.z), safeD = kind === 'frag' ? N.frag.blastRadius + 0.6 : N.min;
        if (d < safeD || d > N.range || !GameMap.clear(w.map, u.x, u.z, at.x, at.z, GameMap.sightBlock)) return null;
        b.nadeT = w.time + rng.range(4, 7);
        return rng.chance(b.d.nades) ? { kind, d, x: at.x, z: at.z } : null;
    }

    // Shot by someone it could not see: look that way.
    function onHit(w, u, o) {
        if (!o.srcId || o.kind === 'zone' || !u.alive) return;
        const src = Sim.unit(w, o.srcId);
        if (src && !u.seen.has(src.id)) u.brain.heard = { x: src.x + w.rng.range(-2, 2), z: src.z + w.rng.range(-2, 2), t: w.time };
    }

    function follow(w, u, b, goal, dt) {
        b.pathT -= dt;
        if (!b.pathGoal || Math.hypot(goal.x - b.pathGoal.x, goal.z - b.pathGoal.z) > 1.5 || b.pathT <= 0) {
            b.path = GameMap.findPath(w.map, u.x, u.z, goal.x, goal.z) || [];
            b.pathGoal = { x: goal.x, z: goal.z }; b.pathT = 1.5 + w.rng.next() * 0.5;
        }
        while (b.path.length > 1 && Math.hypot(b.path[0].x - u.x, b.path[0].z - u.z) < 0.6) b.path.shift();
        const p = b.path[0] || goal, dx = p.x - u.x, dz = p.z - u.z, d = Math.hypot(dx, dz);
        if (d < 0.25) return { x: 0, z: 0 };
        return { x: dx / d, z: dz / d };
    }

    function wants(u, p) {
        if (p.kind === 'item') {
            if (p.item === 'medkit') return u.hp + u.heal < u.maxHp - 20;
            if (p.item === 'armor') return u.armor <= C().unit.maxArmor - C().items.armor.armor;
            return true;
        }
        const mine = u.weapons[0];
        if (p.kind === 'ammo') return !!mine && u.mags < 4;
        if (p.kind === 'weapon') {
            if (!mine) return true;
            const count = wp => Object.values(wp.mods).filter(Boolean).length;
            return p.weapon.s.tier > mine.s.tier || (p.weapon.s.tier === mine.s.tier && count(p.weapon) > count(mine) + 1);
        }
        // An empty slot, or one more level on the same attachment.
        const held = u.weapons[u.cur];
        return !held.mods[p.slot] || (held.mods[p.slot] === p.mod && Weapons.canTake(held, p.slot, p.mod));
    }
    // Inside the circle the bot is heading for (the next one once it is announced), with room to spare.
    // Goals are judged by the same circle that sends a bot back inward, so it never walks to and fro.
    const safe = (z, x, zz, margin = 2.5) => !z || Math.hypot(x - z.cx, zz - z.cz) <= Zone.target(z) - margin;
    function nearestPickup(w, u, pred, maxD) {
        let best = null, bd = maxD;
        for (const p of w.pickups) {
            const d = Math.hypot(p.x - u.x, p.z - u.z);
            if (d < bd && pred(p) && safe(w.zone, p.x, p.z)) { bd = d; best = p; }
        }
        return best;
    }
    // A place to walk to: near home in the opening, later anywhere inside the zone.
    function wanderPoint(w, u) {
        const z = w.zone, b = u.brain, rng = w.rng, early = w.time < b.lootUntil;
        // Later on it moves a short way at a time from where it stands, so the middle does not fill at once.
        let c = early ? b.home : z ? { x: u.x, z: u.z } : w.map.center;
        const r = early ? w.mapCfg.ai.home : z ? C().botRoam : w.map.n / 2;
        if (z && !early && !safe(z, c.x, c.z, 4)) {
            const d = Math.hypot(c.x - z.cx, c.z - z.cz) || 1, k = Math.max(0, Zone.target(z) - 6) / d;
            c = { x: z.cx + (c.x - z.cx) * k, z: z.cz + (c.z - z.cz) * k };
        }
        // A home already outside the coming circle: search its edge on the home side instead.
        if (z && early && !safe(z, c.x, c.z, 6)) {
            const d = Math.hypot(c.x - z.cx, c.z - z.cz) || 1, k = Math.max(0, Zone.target(z) - 8) / d;
            c = { x: z.cx + (c.x - z.cx) * k, z: z.cz + (c.z - z.cz) * k };
        }
        for (let i = 0; i < 16; i++) {
            const a = rng.range(0, M.TAU), d = r * Math.sqrt(rng.next());
            const cell = GameMap.nearestWalkableCell(w.map, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
            if (!cell) continue;
            const p = { x: cell.ix + 0.5, z: cell.iz + 0.5 };
            if (safe(z, p.x, p.z)) return p;
        }
        const cell = GameMap.nearestWalkableCell(w.map, c.x, c.z);
        return cell ? { x: cell.ix + 0.5, z: cell.iz + 0.5 } : { x: c.x, z: c.z };
    }

    return { brain, think, onHit };
})();
