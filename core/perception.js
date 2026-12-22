// Who sees whom, and the noises that give people away. A soldier sees in
// a cone ahead plus a small circle all round; walls (not crates) stop
// sight; someone in a bush is seen only from close by, or for a moment
// after firing. A cloud of smoke hides whatever is behind or inside it,
// but for someone very close. Teams share what their members see.
const Perception = (() => {
    function vision(u) {
        const V = gameConfig.vision, s = u.weapons ? u.weapons[u.cur].s : null;
        return { range: V.range * (s ? s.visionRange : 1), fov: V.fov * M.DEG * (s ? s.visionFov : 1), near: V.nearRadius };
    }

    // How far a cloud of smoke reaches now (0: not worth hiding behind).
    function smokeRadius(s) {
        const S = gameConfig.nades.smoke, out = M.clamp(s.t / S.grow, 0, 1), left = M.clamp((S.last - s.t) / S.fade, 0, 1);
        return S.radius * (1 - (1 - out) * (1 - out)) * Math.sqrt(left);
    }
    // Metres of smoke along the line from (x0, z0) to (x1, z1), and where the first begins (`smokeAt`).
    let smokeAt = Infinity;
    function smokeOn(w, x0, z0, x1, z1) {
        smokeAt = Infinity;
        if (!w.smokes || !w.smokes.length) return 0;
        const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz) || 1e-6;
        let sum = 0;
        for (const s of w.smokes) {
            const r = smokeRadius(s), cx = s.x - x0, cz = s.z - z0, along = (cx * dx + cz * dz) / d, off = cx * cx + cz * cz - along * along;
            if (r <= 0.3 || off >= r * r) continue;
            const h = Math.sqrt(r * r - off), a = Math.max(0, along - h), b = Math.min(d, along + h);
            if (b > a) { sum += b - a; smokeAt = Math.min(smokeAt, a); }
        }
        return sum;
    }
    const SMOKE_DEPTH = 0.9; // this much smoke in the way hides a body
    function smoked(w, x0, z0, x1, z1) {
        if (!w.smokes || !w.smokes.length || Math.hypot(x1 - x0, z1 - z0) < gameConfig.nades.smoke.near) return false;
        return smokeOn(w, x0, z0, x1, z1) > SMOKE_DEPTH;
    }
    // How far one can see along the unit vector (dx, dz) before smoke closes in, up to maxD.
    function smokeReach(w, x, z, dx, dz, maxD) {
        if (!w.smokes || !w.smokes.length || !smokeOn(w, x, z, x + dx * maxD, z + dz * maxD)) return maxD;
        return Math.min(maxD, Math.max(gameConfig.nades.smoke.near, smokeAt + SMOKE_DEPTH));
    }

    function sees(w, v, t) {
        if (!t.alive) return false;
        const V = gameConfig.vision;
        const dx = t.x - v.x, dz = t.z - v.z, d = Math.hypot(dx, dz);
        if (t.inBush && d > V.bushRevealDist && !(t.revealT > 0)) return false;
        const vis = vision(v);
        if (d > vis.near + t.r) {
            if (d > vis.range + t.r) return false;
            const half = vis.fov / 2 + Math.atan2(t.r, d);
            if (Math.abs(M.angleDiff(v.aim, Math.atan2(dz, dx))) > half) return false;
        }
        if (smoked(w, v.x, v.z, t.x, t.z)) return false;
        const map = w.map, block = GameMap.sightBlock;
        if (GameMap.clear(map, v.x, v.z, t.x, t.z, block)) return true;
        if (d < 1e-3) return true;
        // Either edge of the body showing round a corner is enough.
        const px = -dz / d * t.r * 0.85, pz = dx / d * t.r * 0.85;
        return GameMap.clear(map, v.x, v.z, t.x + px, t.z + pz, block) || GameMap.clear(map, v.x, v.z, t.x - px, t.z - pz, block);
    }

    // Refresh every soldier's `seen` set (ids of enemies in sight).
    function update(w) {
        for (const v of w.units) {
            if (v.kind !== 'soldier') continue;
            if (!v.seen) v.seen = new Set();
            v.seen.clear();
            if (!v.alive) continue;
            for (const t of w.units) {
                if (t !== v && t.alive && t.team !== v.team && sees(w, v, t)) v.seen.add(t.id);
            }
        }
    }
    function teamSees(w, team, id) {
        for (const u of w.units) if (u.kind === 'soldier' && u.team === team && u.alive && u.seen && u.seen.has(id)) return true;
        return false;
    }

    // A noise made by unit `u` (or at a point when `u` is null).
    function noise(w, u, kind, range, at) {
        // `seq` lets listeners pick up exactly the noises they have not heard yet.
        w.noiseSeq = (w.noiseSeq || 0) + 1;
        const n = { x: at ? at.x : u.x, z: at ? at.z : u.z, kind, range, src: u ? u.id : 0, team: u ? u.team : -1, time: w.time, seq: w.noiseSeq };
        w.noises.push(n);
        w.events.push({ ...n, t: 'noise' });
    }
    return { vision, sees, update, teamSees, noise, smoked, smokeRadius, smokeReach };
})();
