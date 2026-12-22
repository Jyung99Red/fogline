// Logic tests for the simulation (no browser): node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), vm = require('vm'), path = require('path');

const FILES = ['game_config.js', 'core/math.js', 'core/loop.js', 'core/map.js', 'core/weapons.js', 'core/perception.js',
    'core/zone.js', 'core/nades.js', 'core/range.js', 'core/bot.js', 'core/zombies.js', 'core/sim.js', 'core/autofire.js'];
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
    assert.strictEqual(run_.range, run("gameConfig.hearing.stepRange"));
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

// A world with only the local soldier left standing, and a helper that steps it: go(input, steps) -> its events.
const ALONE = `
    const w = Sim.create({ mode: 'ffa', map: 'medium', seed: 7 }), me = Sim.local(w);
    for (const u of w.units) if (u !== me) u.alive = false;
    w.pickups.length = 0;
    w.over = true; // (nobody left to win: keep the world running)
    me.x = me.px = 18.5; me.z = me.pz = 11.5; me.aim = me.pa = 0;
    const go = (inp = {}, n = 1) => { const ev = []; for (let i = 0; i < n; i++) { Sim.step(w, 1 / 60, { [me.id]: { ...Sim.IDLE, aim: 0, ...inp } }); ev.push(...w.events); w.events.length = 0; } return ev; };
    const hold = (type, ammo) => { me.weapons[0] = Weapons.make(type); me.weapons[0].ammo = ammo; me.cur = 0; me.mags = 5; me.swapT = 0; return me.weapons[0]; };
`;

test('reload: quicker with rounds left than empty; the rounds count once the new magazine is home', () => {
    const r = run(`(() => { ${ALONE}
        const out = {};
        for (const type of gameConfig.primaries.concat('pistol')) {
            const W = gameConfig.weapons[type];
            if (W.reloadMode === 'shell') continue;
            const time = ammo => {
                const g = hold(type, ammo); g.cd = 0;
                let n = 0, home = 0;
                go({ reload: true }); n++;
                while (g.reloadT > 0 && n < 600) { go(); n++; if (!home && g.ammo > ammo) home = n; }
                return { t: n / 60, home: home / 60, full: g.ammo === g.s.mag };
            };
            out[type] = { tac: time(1), empty: time(0), cfg: W };
        }
        return out;
    })()`);
    for (const [type, o] of Object.entries(r)) {
        assert.ok(Math.abs(o.tac.t - o.cfg.reload) < 0.05, `${type} tactical ${o.tac.t}`);
        assert.ok(Math.abs(o.empty.t - o.cfg.reloadEmpty) < 0.05, `${type} empty ${o.empty.t}`);
        assert.ok(o.tac.t < o.empty.t && o.tac.full && o.empty.full, type);
        for (const k of ['tac', 'empty']) assert.ok(Math.abs(o[k].home / o[k].t - o.cfg.marks[k].magIn) < 0.04, `${type} ${k}: loaded on the mark`);
    }
});

test('swapping away before the magazine is home loses the reload, after it keeps the rounds', () => {
    const r = run(`(() => { ${ALONE}
        const cut = share => {
            const g = hold('rifle', 3); me.mags = 5;
            go({ reload: true });
            while (g.reloadDur - g.reloadT < share * g.reloadDur) go();
            go({ swap: true });
            return { ammo: g.ammo, mags: Math.round(me.mags * 100) / 100, reloading: g.reloadT > 0, cur: me.cur };
        };
        return { early: cut(0.4), late: cut(0.7) };
    })()`);
    assert.deepStrictEqual(r.early, { ammo: 3, mags: 5, reloading: false, cur: 1 });
    assert.strictEqual(r.late.ammo, 28);
    assert.ok(r.late.mags < 5 && !r.late.reloading);
});

test('an empty gun reloads by itself; an early press is remembered until the hands are free', () => {
    const r = run(`(() => { ${ALONE}
        const g = hold('rifle', 1);
        go({ fire: true });
        const at0 = g.reloadT > 0; go({}, 30);
        const auto = g.reloadT > 0;
        // The pump is still moving: the press waits for it, then the reload begins.
        const s = hold('shotgun', 3); go({ fire: true });
        go({ reload: true }); const during = { pump: s.cycT > 0, reloading: s.reloadT > 0 };
        go({}, Math.ceil(gameConfig.weapons.shotgun.cycle * 60));
        return { at0, auto, during, after: s.reloadT > 0 };
    })()`);
    assert.deepStrictEqual(r, { at0: false, auto: true, during: { pump: true, reloading: false }, after: true });
});

test('what the hands do, for the views: draw, reload, pump, bolt, shells, a look, a throw', () => {
    const r = run(`(() => { ${ALONE}
        const seen = [], note = n => { for (let i = 0; i < n; i++) { go(); const a = Weapons.action(me), k = a.type + (a.phase ? ':' + a.phase : '') + (a.kind && a.type !== 'shells' ? ':' + a.kind : ''); if (seen[seen.length - 1] !== k) seen.push(k); } };
        const s = hold('shotgun', 0); me.mags = 2 / 6; s.cd = 0;
        note(1); go({ reload: true }); note(120);
        const pump = seen.splice(0);
        go({ fire: true }); note(50); const cycle = seen.splice(0);
        go({ swap: true }); note(30); const draw = seen.splice(0);
        go({ look: true }); note(20); go({ fire: true }); note(20); const look = seen.splice(0);
        go({ nade: 'frag', nadeD: 6 }); note(45); const thrown = seen.splice(0);
        // The last round of a bolt action: no cycle, its empty reload opens the bolt.
        const m = hold('marksman', 1); go({ fire: true }); note(40); const bolt = seen.splice(0);
        return { pump, cycle, draw, look, thrown, bolt };
    })()`);
    assert.deepStrictEqual(r.pump, ['idle', 'shells:start', 'shells:insert', 'shells:pump', 'idle']);
    assert.deepStrictEqual(r.cycle, ['cycle', 'idle']);
    assert.deepStrictEqual(r.draw, ['draw', 'idle']);
    assert.deepStrictEqual(r.look, ['inspect:look', 'inspect:out', 'idle']);
    assert.deepStrictEqual(r.thrown, ['throw:frag', 'idle']);
    assert.deepStrictEqual(r.bolt, ['idle', 'reload:empty']);
});

test('aiming down the sights: slower on the feet, tighter shots, not while reloading', () => {
    const r = run(`(() => { ${ALONE}
        const g = hold('rifle', 20);
        go({ mx: 1 }, 40); const hip = { v: me.speedNow, s: Weapons.spread(me, g) };
        go({ mx: 1, ads: true }, 40); const aim = { v: me.speedNow, s: Weapons.spread(me, g), ads: me.ads };
        go({ reload: true, ads: true }); go({ ads: true }, 30);
        return { hip, aim, reloading: me.ads };
    })()`);
    assert.ok(r.aim.v < r.hip.v * 0.7 && r.aim.s < r.hip.s * 0.7, JSON.stringify(r));
    assert.strictEqual(r.aim.ads, 1);
    assert.strictEqual(r.reloading, 0);
});

test('a frag lands about where it was thrown, hurts enemies in the open and spares behind walls; a kit runs out', () => {
    const r = run(`(() => { ${ALONE}
        const foe = w.units.find(u => u !== me);
        const land = [4, 8, 12].map(d => { me.nades.frag = 1; me.x = 18.5; me.z = 11.5; const ev = [...go({ nade: 'frag', nadeD: d }), ...go({}, 200)]; const b = ev.find(e => e.t === 'explosion'); return b ? Math.hypot(b.x - 18.5, b.z - 11.5) : -1; });
        Object.assign(foe, { alive: true, hp: 100, armor: 0, x: 24.5, z: 11.5 }); foe.brain = null; foe.isBot = false;
        me.nades.frag = 1; go({ nade: 'frag', nadeD: 6 }); go({}, 200);
        const hurt = foe.hp, left = me.nades.frag;
        const none = go({ nade: 'frag', nadeD: 6 }).some(e => e.t === 'throwing');
        // Row 10 of the medium map is a wall at x = 2..6: someone right behind it is safe.
        foe.hp = 100; foe.x = 4.5; foe.z = 9.4; Sim.explode(w, 4.5, 11.6, 6, 80, 5, me.id, { weapon: 'frag', team: me.team, self: 0.5 });
        const walled = foe.hp;
        // On top of a crate it still reaches someone beside it.
        let crate = null; for (let i = 0; i < w.map.n * w.map.n && !crate; i++) { const x = i % w.map.n + 0.5, z = Math.floor(i / w.map.n) + 0.5; if (GameMap.tileAt(w.map, x, z) === GameMap.COVER && GameMap.tileAt(w.map, x + 1, z) === GameMap.FLOOR) crate = { x, z }; }
        foe.hp = 100; foe.x = crate.x + 1; foe.z = crate.z; Sim.explode(w, crate.x, crate.z, 4, 60, 5, me.id, { weapon: 'frag', team: me.team, self: 0.5 });
        return { onCrate: foe.hp, land, hurt, left, none, walled, wall: GameMap.tileAt(w.map, 4.5, 10.5) === GameMap.WALL };
    })()`);
    [4, 8, 12].forEach((d, i) => assert.ok(Math.abs(r.land[i] - d) < 0.35, `thrown ${d}, went off ${r.land[i]}`));
    assert.ok(r.hurt < 60, `hurt: ${r.hurt}`);
    assert.strictEqual(r.left, 0);
    assert.strictEqual(r.none, false, 'an empty kit throws nothing');
    assert.deepStrictEqual([r.wall, r.walled], [true, 100]);
    assert.ok(r.onCrate < 60, `from a crate: ${r.onCrate}`);
});

test('smoke hides whoever is behind or in it, but not someone right in front of you, and clears', () => {
    const r = run(`(() => { ${ALONE}
        const foe = w.units.find(u => u !== me);
        Object.assign(foe, { alive: true, x: 26.5, z: 11.5, inBush: false, isBot: false, brain: null });
        const open = Perception.sees(w, me, foe);
        w.smokes.push({ id: 1, x: 22.5, z: 11.5, t: 2 });
        const behind = Perception.sees(w, me, foe), reach = Perception.smokeReach(w, me.x, me.z, 1, 0, 11);
        foe.x = 22.5; const inside = Perception.sees(w, me, foe);
        me.x = 21.3; const close = Perception.sees(w, me, foe); me.x = 18.5;
        foe.x = 26.5; go({}, 60 * (gameConfig.nades.smoke.last - 1));
        return { open, behind, inside, close, reach, after: Perception.sees(w, me, foe), left: w.smokes.length };
    })()`);
    assert.deepStrictEqual({ ...r, reach: r.reach < 3 }, { open: true, behind: false, inside: false, close: true, reach: true, after: true, left: 0 });
});

test('the practice range: guns come back, dummies fall and stand up, it never ends', () => {
    const r = run(`(() => {
        const w = Sim.create({ mode: 'range', seed: 1 }), me = Sim.local(w), dummies = w.units.filter(u => u.dummy);
        const free = [...dummies, ...w.pickups].every(p => GameMap.walkable(w.map, Math.floor(p.x), Math.floor(p.z)));
        const go = (inp, n = 1) => { for (let i = 0; i < n; i++) { Sim.step(w, 1 / 60, { [me.id]: { ...Sim.IDLE, aim: me.aim, ...inp } }); w.events.length = 0; } };
        const racks = w.pickups.length;
        const gun = w.pickups.find(p => p.kind === 'weapon' && p.weapon.type === 'heavy');
        me.x = gun.x; me.z = gun.z; go({ interact: true }); go({}, 5);
        const took = me.weapons[0].type, fewer = w.pickups.filter(p => p.kind === 'weapon' && p.weapon.type === 'heavy').length;
        go({}, 600);
        const back = w.pickups.length === racks;
        const d = dummies[0]; me.x = w.map.center.x; me.z = w.map.center.z;
        Sim.damage(w, d, 999, { srcId: me.id, kind: 'bullet' }); const down = !d.alive; go({}, 180);
        const walked = dummies.filter(u => u.dummy.move).every(u => Math.hypot(u.x - u.dummy.x, u.z - u.dummy.z) <= Math.hypot(...u.dummy.move) + 0.5);
        return { free, took, fewer, back, down, up: d.alive && d.hp === d.maxHp, over: w.over, downs: Range.report(w).downs, walked, mags: me.mags };
    })()`);
    assert.deepStrictEqual(r, { free: true, took: 'heavy', fewer: 0, back: true, down: true, up: true, over: false, downs: 1, walked: true, mags: 10 });
});
