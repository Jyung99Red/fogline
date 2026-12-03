// Auto-fire for touch play: the trigger is pulled for you while an enemy
// your team can see sits on the aim line, within the gun's range and with
// nothing that stops bullets in between, so a phone's right stick only has
// to turn the aim. Also finds the enemy nearest a direction, for the aim to
// lean onto. Reads the world and decides; changes nothing. No DOM.
const AutoFire = (() => {
    const C = () => gameConfig.autoFire;

    // Enemies of `u` that its team sees now and its gun in hand could hit.
    function targets(w, u) {
        const s = u.weapons[u.cur].s, out = [];
        for (const t of w.units) {
            if (!t.alive || t.team === u.team || t.spawnT > 0) continue;
            if (Math.hypot(t.x - u.x, t.z - u.z) - t.r > s.range) continue;
            if (!Perception.teamSees(w, u.team, t.id)) continue;
            if (!GameMap.clear(w.map, u.x, u.z, t.x, t.z, GameMap.shotBlock)) continue;
            out.push(t);
        }
        return out;
    }
    // How far the aim line may pass beside the centre of `t`, `d` metres away, and still count:
    // its body plus the margin, plus the spread of a gun firing pellets.
    const tolerance = (t, d, s) => t.r + C().margin + (s.pellets > 1 ? d * Math.tan(s.spread * M.DEG * 0.6) : 0);

    // The nearest enemy on the line from `u` along `aim`, or null: fire while there is one.
    function check(w, u, aim) {
        const s = u.weapons[u.cur].s, c = Math.cos(aim), sn = Math.sin(aim);
        let best = null, bd = Infinity;
        for (const t of targets(w, u)) {
            const dx = t.x - u.x, dz = t.z - u.z, along = dx * c + dz * sn, d = Math.hypot(dx, dz);
            if (along <= 0 || Math.abs(dz * c - dx * sn) > tolerance(t, d, s) || d >= bd) continue;
            best = t; bd = d;
        }
        return best;
    }

    // The enemy nearest in angle to direction `dir`, within `cone` radians
    // (or close enough that the line would count anyway): { target, angle } or null.
    function nearest(w, u, dir, cone) {
        const s = u.weapons[u.cur].s;
        let best = null, bo = Infinity;
        for (const t of targets(w, u)) {
            const d = Math.hypot(t.x - u.x, t.z - u.z), a = Math.atan2(t.z - u.z, t.x - u.x), off = Math.abs(M.angleDiff(dir, a));
            if (off > Math.max(cone, Math.atan2(tolerance(t, d, s), d)) || off >= bo) continue;
            best = { target: t, angle: a }; bo = off;
        }
        return best;
    }
    return { targets, check, nearest };
})();
