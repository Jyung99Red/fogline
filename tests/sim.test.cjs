// Logic tests for the simulation (no browser): node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), vm = require('vm'), path = require('path');

const FILES = ['game_config.js', 'core/math.js', 'core/loop.js', 'core/map.js', 'core/weapons.js', 'core/perception.js',
    'core/zone.js', 'core/bot.js', 'core/zombies.js', 'core/sim.js', 'core/autofire.js'];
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
        return Object.keys(gameConfig.maps).map(id => {
            const map = GameMap.build(gameConfig.maps[id].quadrant);
            const d = GameMap.flowField(map, [map.spawns[0]]);
            const unreached = map.walkCells.filter(i => !(d[i] < Infinity)).length;
            return { id, spawns: map.spawns.length, unreached,
                dists: map.spawns.map(s => Math.round(Math.hypot(s.x - map.center.x, s.z - map.center.z) * 100)) };
        });
    })()`);
    for (const m of r) {
        assert.strictEqual(m.spawns, 4, m.id);
        assert.strictEqual(m.unreached, 0, m.id);
        assert.ok(m.dists.every(d => d === m.dists[0]), `${m.id}: every spawn is as far from the centre`);
    }
});

test('flow field and paths agree on reachability from every corner', () => {
    const r = run(`(() => {
        const out = [];
        for (const id of Object.keys(gameConfig.maps)) {
            const map = GameMap.build(gameConfig.maps[id].quadrant);
            for (const s of map.spawns) { const p = GameMap.findPath(map, s.x, s.z, map.center.x, map.center.z); out.push(p ? p.length : -1); }
        }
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

test('auto-fire: shoots a seen enemy on the aim line with a clear shot, nothing else', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'ffa', seed: 1 }), [a, b, c, d] = w.units;
        c.alive = d.alive = false;
        const at = (ax, az, aim, bx, bz) => { a.x = ax; a.z = az; a.aim = aim; b.x = bx; b.z = bz; b.inBush = false; b.revealT = 0; Perception.update(w); };
        at(3.5, 12.5, 0, 8.5, 12.5);
        const onLine = AutoFire.check(w, a, 0) === b, offLine = AutoFire.check(w, a, 0.5) === null;
        // The aim leans onto him from a few degrees off, not from far off.
        const lean = AutoFire.nearest(w, a, 6 * M.DEG, 10 * M.DEG), far = AutoFire.nearest(w, a, 30 * M.DEG, 10 * M.DEG);
        b.inBush = true; Perception.update(w); const hidden = AutoFire.check(w, a, 0) === null;
        // Seen over a crate (row 7, x = 3) but the crate stops bullets.
        at(3.5, 5.5, Math.PI / 2, 3.5, 8.5);
        const crate = { seen: a.seen.has(b.id), fires: AutoFire.check(w, a, Math.PI / 2) !== null };
        // A teammate is never a target.
        at(3.5, 12.5, 0, 8.5, 12.5); b.team = a.team; Perception.update(w); const friend = AutoFire.check(w, a, 0) === null;
        return { onLine, offLine, lean: !!lean && Math.abs(lean.angle) < 0.01, far: far === null, hidden, crate, friend };
    })()`);
    assert.deepStrictEqual(r, { onLine: true, offLine: true, lean: true, far: true, hidden: true, crate: { seen: true, fires: false }, friend: true });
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

test('footsteps carry further the harder the stick is pushed; slow walking is silent', () => {
    const r = run(`(() => {
        const ranges = push => {
            const w = Sim.create({ mode: 'ffa', seed: 2 }), me = Sim.local(w);
            for (const u of w.units) if (u !== me) u.alive = false;
            me.x = 18.5; me.z = 11.5; // open ground
            const out = [];
            for (let i = 0; i < 240; i++) { Sim.step(w, 1 / 60, { [me.id]: { mx: push, mz: 0, aim: 0 } }); for (const e of w.events) if (e.t === 'noise' && e.kind === 'step') out.push(e.range); w.events.length = 0; }
            return { steps: out.length, range: out.length ? Math.round(Math.max(...out) * 10) / 10 : 0, speed: Math.round(me.speedNow * 100) / 100 };
        };
        return [0.3, 0.5, 0.7, 1].map(ranges);
    })()`);
    const [creep, walk, jog, run_] = r;
    assert.strictEqual(creep.steps, 0, 'a light push walks silently');
    assert.ok(walk.range > 0 && walk.range < jog.range && jog.range < run_.range, JSON.stringify(r));
    assert.strictEqual(run_.range, 15);
    // Speed follows the push in a straight line, and the range follows the speed.
    assert.ok(walk.speed < jog.speed && jog.speed < run_.speed);
    const k = (jog.range - walk.range) / (jog.speed - walk.speed), k2 = (run_.range - jog.range) / (run_.speed - jog.speed);
    assert.ok(Math.abs(k - k2) < 0.15 * k, `linear: ${k} vs ${k2}`);
});

test('PvP starts with the pistol only; reloads draw on the reserve; the pistol never runs dry', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'ffa', seed: 9, loadout: { primary: 'rifle', mods: {} } }), me = Sim.local(w);
        const start = { primary: me.weapons[0], cur: me.cur, pistolReserve: Weapons.reserve(me, me.weapons[1]) };
        for (const u of w.units) if (u !== me) u.alive = false;
        // Give a rifle with an empty magazine and 10 rounds in reserve, then reload.
        // Half a magazine of reserve is 14 rifle rounds.
        me.weapons[0] = Weapons.make('rifle'); me.weapons[0].ammo = 0; me.mags = 0.5; me.cur = 0;
        const step = inp => { Sim.step(w, 1 / 60, { [me.id]: { mx: 0, mz: 0, aim: 0, ...inp } }); w.events.length = 0; };
        step({ reload: true });
        for (let i = 0; i < 200; i++) step({});
        const afterReload = { mag: me.weapons[0].ammo, reserve: Math.round(me.mags * 1000) / 1000 };
        // Empty it with no reserve left: pulling the trigger falls back to the pistol.
        me.weapons[0].ammo = 0;
        for (let i = 0; i < 30; i++) step({ fire: true });
        return { start: { hasPrimary: !!start.primary, cur: start.cur, pistolFree: start.pistolReserve === Infinity }, afterReload, cur: me.cur };
    })()`);
    assert.deepStrictEqual(r.start, { hasPrimary: false, cur: 1, pistolFree: true });
    assert.deepStrictEqual(r.afterReload, { mag: 14, reserve: 0 });
    assert.strictEqual(r.cur, 1);
});

test('one magazine of ammo is one magazine for any gun; the shotgun loads shell by shell and firing stops it', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'ffa', seed: 3 }), me = Sim.local(w);
        for (const u of w.units) if (u !== me) u.alive = false;
        me.mags = 1;
        const per = ['smg', 'rifle', 'shotgun', 'marksman'].map(t => Weapons.reserve(me, Weapons.make(t)) === gameConfig.weapons[t].mag);
        const step = inp => { const ev = []; Sim.step(w, 1 / 60, { [me.id]: { mx: 0, mz: 0, aim: 0, ...inp } }); ev.push(...w.events); w.events.length = 0; return ev; };
        me.weapons[0] = Weapons.make('shotgun'); me.weapons[0].ammo = 0; me.cur = 0; me.mags = 1;
        let shells = 0;
        const S = gameConfig.weapons.shotgun, steps = Math.ceil((S.reloadStart + S.reload * 2.5) * 60);
        step({ reload: true });
        for (let i = 0; i < steps; i++) for (const e of step({})) if (e.t === 'shell') shells++;
        const loaded = me.weapons[0].ammo, reloading = me.weapons[0].reloadT > 0;
        let fired = false;
        for (let i = 0; i < 3; i++) for (const e of step({ fire: true })) if (e.t === 'shot') fired = true;
        return { per, shells, loaded, reloading, fired, stopped: me.weapons[0].reloadT <= 0 };
    })()`);
    assert.deepStrictEqual(r.per, [true, true, true, true]);
    assert.strictEqual(r.shells, 2);
    assert.strictEqual(r.loaded, 2);
    assert.ok(r.reloading, 'still loading after two shells');
    assert.ok(r.fired && r.stopped, 'firing cuts the reload short');
});

test('attachments: +1 is 72% and +2 is 120% of the listed effect; the same one picked again goes +1 to +2, then no further', () => {
    const r = run(`(() => {
        const base = Weapons.stats('rifle', {}).noise, cut = 1 - gameConfig.mods.muzzle.suppressor.mul.noise;
        const at = lv => Weapons.stats('rifle', { muzzle: 'suppressor' }, { muzzle: lv }).noise;
        const w = Sim.create({ mode: 'ffa', seed: 4 }), me = Sim.local(w);
        for (const u of w.units) if (u !== me) u.alive = false;
        w.pickups.length = 0;
        const drop = () => Sim.addPickup(w, { kind: 'mod', slot: 'muzzle', mod: 'suppressor', level: 1, x: me.x, z: me.z });
        const take = () => { Sim.step(w, 1 / 60, { [me.id]: { aim: 0, interact: true } }); w.events.length = 0; return Weapons.level(me.weapons[me.cur], 'muzzle'); };
        drop(); const a = take(); drop(); const b = take(); drop(); const c = take();
        return { lv1: +((1 - at(1) / base) / cut).toFixed(3), lv2: +((1 - at(2) / base) / cut).toFixed(3), levels: [a, b, c], leftLying: w.pickups.filter(p => p.kind === 'mod').length };
    })()`);
    assert.deepStrictEqual(r, { lv1: 0.72, lv2: 1.2, levels: [1, 2, 2], leftLying: 1 });
});

test('armour has three equal layers', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'ffa', seed: 6 }), me = Sim.local(w);
        for (const u of w.units) if (u !== me) u.alive = false;
        w.pickups.length = 0;
        const out = [];
        for (let i = 0; i < 4; i++) { Sim.addPickup(w, { kind: 'item', item: 'armor', x: me.x, z: me.z }); Sim.step(w, 1 / 60, {}); w.events.length = 0; out.push(me.armor); }
        return { out, per: gameConfig.items.armor.armor, max: gameConfig.unit.maxArmor };
    })()`);
    assert.strictEqual(r.max, r.per * 3);
    assert.deepStrictEqual(r.out, [r.per, r.per * 2, r.per * 3, r.per * 3]);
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
