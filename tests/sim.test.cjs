// Logic tests for the simulation (no browser): node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), vm = require('vm'), path = require('path');

const FILES = ['game_config.js', 'core/math.js', 'core/loop.js', 'core/map.js', 'core/weapons.js', 'core/perception.js',
    'core/zone.js', 'core/bot.js', 'core/zombies.js', 'core/sim.js'];
function load() {
    const ctx = vm.createContext({ console, Math, Date });
    for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
    return ctx;
}
const g = load();
// Results come back through JSON so they are plain objects of this realm.
const run = code => JSON.parse(JSON.stringify(vm.runInContext(code, g)));

test('the map is four equal corners, all ground reachable', () => {
    const r = run(`(() => {
        const map = GameMap.build(gameConfig.map.quadrant);
        const d = GameMap.flowField(map, [map.spawns[0]]);
        const unreached = map.walkCells.filter(i => !(d[i] < Infinity)).length;
        return { n: map.n, spawns: map.spawns.length, unreached, c: [map.center.x, map.center.z],
            dists: map.spawns.map(s => Math.round(Math.hypot(s.x - map.center.x, s.z - map.center.z) * 100)) };
    })()`);
    assert.strictEqual(r.spawns, 4);
    assert.strictEqual(r.unreached, 0);
    assert.ok(r.dists.every(d => d === r.dists[0]), 'every spawn is as far from the centre');
});

test('flow field and paths agree on reachability from every corner', () => {
    const r = run(`(() => {
        const map = GameMap.build(gameConfig.map.quadrant), out = [];
        for (const s of map.spawns) { const p = GameMap.findPath(map, s.x, s.z, map.center.x, map.center.z); out.push(p ? p.length : -1); }
        return out;
    })()`);
    assert.ok(r.every(n => n > 0));
});

test('weapon attachments change stats as described', () => {
    const r = run(`(() => {
        const a = Weapons.stats('rifle', {}), b = Weapons.stats('rifle', { muzzle: 'suppressor', mag: 'extended', optic: 'scope' });
        return { noise: b.noise < a.noise, mag: b.mag > a.mag, vision: b.visionRange > a.visionRange, fov: b.visionFov < a.visionFov, suppressed: b.suppressed };
    })()`);
    assert.deepStrictEqual(r, { noise: true, mag: true, vision: true, fov: true, suppressed: true });
});

test('sight: walls block it, crates do not, bushes hide', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'ffa', seed: 1 }), [a, b] = w.units;
        a.x = 3.5; a.z = 12.5; a.aim = 0; b.alive = true; b.inBush = false; b.revealT = 0;
        b.x = 8.5; b.z = 12.5; const open = Perception.sees(w, a, b);
        b.inBush = true; const bush = Perception.sees(w, a, b); b.inBush = false;
        a.aim = Math.PI; const behind = Perception.sees(w, a, b);
        // Quadrant row 10 is a wall at x = 3; row 7 has a crate at x = 3.
        a.aim = Math.PI / 2; a.x = 3.5; a.z = 9.5; b.x = 3.5; b.z = 11.5; const wall = Perception.sees(w, a, b);
        a.z = 5.5; b.z = 8.5; const crate = Perception.sees(w, a, b);
        return { open, bush, behind, wall, crate };
    })()`);
    assert.deepStrictEqual(r, { open: true, bush: false, behind: false, wall: false, crate: true });
});

test('running is heard, sneaking is not', () => {
    const r = run(`(() => {
        const count = sneak => {
            const w = Sim.create({ mode: 'ffa', seed: 2 }), me = Sim.local(w);
            for (const u of w.units) if (u !== me) u.alive = false;
            let steps = 0;
            for (let i = 0; i < 180; i++) { Sim.step(w, 1 / 60, { [me.id]: { mx: 1, mz: 1, aim: 0, sneak } }); for (const e of w.events) if (e.t === 'noise' && e.kind === 'step') steps++; w.events.length = 0; }
            return steps;
        };
        return { run: count(false), sneak: count(true) };
    })()`);
    assert.ok(r.run > 0);
    assert.strictEqual(r.sneak, 0);
});

test('an all-bot PvP match ends with one side standing', () => {
    for (const mode of ['ffa', 'duo']) {
        const r = run(`(() => {
            const w = Sim.create({ mode: '${mode}', difficulty: 'hard', seed: 5 });
            const me = Sim.local(w); me.isBot = true; me.brain = Bot.brain(w, me, 'hard');
            while (!w.over && w.time < 400) { Sim.step(w, 1 / 60, {}); w.events.length = 0; }
            const teams = new Set(w.units.filter(u => u.alive).map(u => u.team));
            return { over: w.over, teams: teams.size };
        })()`);
        assert.ok(r.over, mode + ' ends');
        assert.ok(r.teams <= 1, mode + ' leaves at most one side');
    }
});

test('zombie waves come, are cleared, and the next one starts', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'zombie', seed: 4 }), me = Sim.local(w);
        me.hp = me.maxHp = 1e9;
        const turret = () => { let best = null, bd = 1e9; for (const id of me.seen) { const z = Sim.unit(w, id); if (z && z.alive) { const d = Math.hypot(z.x - me.x, z.z - me.z); if (d < bd) { bd = d; best = z; } } }
            return { [me.id]: { mx: 0, mz: 0, aim: best ? Math.atan2(best.z - me.z, best.x - me.x) : me.aim + 0.03, fire: !!best } }; };
        while (w.waves.n < 3 && w.time < 400) { Sim.step(w, 1 / 60, turret()); w.events.length = 0; }
        return { wave: w.waves.n, kills: w.waves.kills };
    })()`);
    assert.ok(r.wave >= 3, 'reached wave 3');
    assert.ok(r.kills >= 10);
});
