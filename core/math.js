// Small maths helpers shared by the simulation and the views.
// World axes: x to the right, z down the screen (map rows), y up.
// An angle `a` points along (cos a, sin a) in the x-z plane.
const M = (() => {
    const TAU = Math.PI * 2, DEG = Math.PI / 180;
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const lerp = (a, b, t) => a + (b - a) * t;
    const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    function wrap(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }
    const angleDiff = (from, to) => wrap(to - from);
    const dist = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
    const dist2 = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az; return dx * dx + dz * dz; };
    // Approach `to` from `from` by at most `step`.
    const approach = (from, to, step) => (from < to ? Math.min(to, from + step) : Math.max(to, from - step));
    // Frame-rate independent smoothing factor for a rate per second.
    const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

    // Seeded random numbers (mulberry32) so a match can be replayed.
    function rng(seed) {
        let s = seed >>> 0;
        const next = () => {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = s;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        return {
            next,
            range: (a, b) => a + (b - a) * next(),
            int: (a, b) => a + Math.floor(next() * (b - a + 1)),
            pick: list => list[Math.floor(next() * list.length)],
            chance: p => next() < p,
            // Roughly normal, -1..1 mostly.
            gauss: () => (next() + next() + next() - 1.5) / 1.5,
            weighted(table) {
                let total = 0; for (const k in table) total += table[k];
                let r = next() * total;
                for (const k in table) { r -= table[k]; if (r <= 0) return k; }
                return Object.keys(table)[0];
            },
            shuffle(list) {
                for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
                return list;
            }
        };
    }

    // Ray from (ox, oz) along the unit vector (dx, dz) against a circle:
    // distance to the first contact, 0 if the start is inside, -1 if missed.
    function rayCircle(ox, oz, dx, dz, cx, cz, r) {
        const fx = ox - cx, fz = oz - cz;
        const c = fx * fx + fz * fz - r * r;
        if (c <= 0) return 0;
        const b = fx * dx + fz * dz;
        if (b > 0) return -1;
        const disc = b * b - c;
        if (disc < 0) return -1;
        return -b - Math.sqrt(disc);
    }

    return { TAU, DEG, clamp, lerp, smooth, wrap, angleDiff, dist, dist2, approach, damp, rng, rayCircle };
})();
