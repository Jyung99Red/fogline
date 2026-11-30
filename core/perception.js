// Who sees whom, and the noises that give people away. A soldier sees in
// a cone ahead plus a small circle all round; walls (not crates) stop
// sight; someone in a bush is seen only from close by, or for a moment
// after firing. Teams share what their members see.
const Perception = (() => {
    function vision(u) {
        const V = gameConfig.vision, s = u.weapons ? u.weapons[u.cur].s : null;
        return { range: V.range * (s ? s.visionRange : 1), fov: V.fov * M.DEG * (s ? s.visionFov : 1), near: V.nearRadius };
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
    return { vision, sees, update, teamSees, noise };
})();
