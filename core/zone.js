// The shrinking safe zone of a PvP match: a circle about the map centre
// that waits, shrinks, waits again, down to nothing (each map has its own
// phases). Outside it soldiers lose health in ticks, armour or not.
const Zone = (() => {
    function create(w) {
        const Z = w.mapCfg.zone, c = w.map.center;
        return { cx: c.x, cz: c.z, r: Z.startRadius, from: Z.startRadius, to: Z.phases[0].to, phase: 0, state: 'wait', t: Z.phases[0].wait, dur: Z.phases[0].wait, dps: 0, tickT: 0 };
    }
    function step(w, dt) {
        const z = w.zone, P = w.mapCfg.zone.phases;
        if (z.state !== 'final') {
            z.t -= dt;
            if (z.state === 'wait' && z.t <= 0) {
                const p = P[z.phase];
                z.state = 'shrink'; z.from = z.r; z.to = p.to; z.t = z.dur = p.shrink; z.dps = p.dps;
                w.events.push({ t: 'zoneShrink', phase: z.phase });
            } else if (z.state === 'shrink') {
                z.r = M.lerp(z.from, z.to, M.clamp(1 - z.t / z.dur, 0, 1));
                if (z.t <= 0) {
                    z.r = z.to; z.phase++;
                    if (z.phase < P.length) { z.state = 'wait'; z.t = z.dur = P[z.phase].wait; z.to = P[z.phase].to; w.events.push({ t: 'zoneWait', phase: z.phase }); }
                    else { z.state = 'final'; z.t = 0; }
                }
            }
        }
        z.tickT -= dt;
        if (z.tickT > 0 || z.dps <= 0) return;
        z.tickT = gameConfig.zone.tick;
        for (const u of w.units) {
            if (u.kind !== 'soldier' || !u.alive || inside(z, u.x, u.z)) continue;
            Sim.damage(w, u, z.dps * gameConfig.zone.tick, { srcId: 0, kind: 'zone', weapon: 'zone' });
        }
    }
    const inside = (z, x, zz, margin = 0) => Math.hypot(x - z.cx, zz - z.cz) <= z.r - margin;
    // The circle a sensible soldier should already head for.
    const target = z => (z.state === 'wait' && z.t < 12 ? z.to : z.r);
    return { create, step, inside, target };
})();
