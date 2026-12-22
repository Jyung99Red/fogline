// Logic tests of online play (no browser, no network): the match rules,
// the host's input queue, a guest mirroring the host's world, and rooms
// talking over an in-memory link. node --test tests/net.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), vm = require('vm'), path = require('path');

const FILES = ['game_config.js', 'core/math.js', 'core/loop.js', 'core/map.js', 'core/weapons.js', 'core/perception.js',
    'core/zone.js', 'core/nades.js', 'core/range.js', 'core/bot.js', 'core/zombies.js', 'core/sim.js', 'core/match.js', 'core/netsync.js', 'net/link.js', 'net/room.js'];
function load() {
    // The rooms' own clock (timeouts, heartbeats) is not run here.
    const ctx = vm.createContext({ console, Math, Date, JSON, setTimeout, setInterval: () => 0, clearInterval: () => {} });
    for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
    return ctx;
}
const g = load();
const { Sim, NetSync, Match, Room, Bot } = vm.runInContext('({ Sim, NetSync, Match, Room, Bot })', g);
const STEP = vm.runInContext('gameConfig.sim.step', g);
const wire = msg => JSON.parse(JSON.stringify(msg)); // what a channel would carry
// Values made inside the vm context have its own Array/Object: compare them as plain data.
const same = (a, b, m) => assert.deepStrictEqual(wire(a), wire(b), m);

const PLAYERS = [{ kind: 'human', name: '房主' }, { kind: 'human', name: '客人', pistol: { optic: 'laser' } }, { kind: 'ai' }, { kind: 'empty' }];

test('match: first to two round wins takes it, early; with no such side the most wins, then kills', () => {
    const slots = [{ kind: 'human' }, { kind: 'ai' }, { kind: 'ai' }, { kind: 'empty' }];
    const a = Match.create('ffa', slots);
    assert.strictEqual(a.sides.length, 3);
    same([0, 1, 2].map(Match.mapFor), ['small', 'medium', 'large']);
    Match.record(a, { winner: 1, units: [{ team: 1, kills: 2, damage: 150 }] });
    assert.strictEqual(a.done, false);
    Match.record(a, { winner: 1, units: [{ team: 1, kills: 1, damage: 90 }] });
    assert.strictEqual(a.done, true, 'two wins end the match before the third map');
    assert.strictEqual(a.champion, 1);

    const b = Match.create('ffa', slots);
    Match.record(b, { winner: 0, units: [{ team: 0, kills: 1, damage: 100 }, { team: 2, kills: 3, damage: 200 }] });
    Match.record(b, { winner: 1, units: [] });
    Match.record(b, { winner: 2, units: [] });
    assert.strictEqual(b.done, true);
    assert.strictEqual(b.champion, 2, 'one win each: the most kills');

    const duo = Match.create('duo', [{ kind: 'human' }, { kind: 'empty' }, { kind: 'ai' }, { kind: 'ai' }]);
    same(duo.sides.map(s => [s.id, s.slots.length]), [[0, 1], [1, 2]]);
    assert.strictEqual(Match.playable('duo', [{ kind: 'human' }, { kind: 'ai' }, { kind: 'empty' }, { kind: 'empty' }]), false, 'one side alone cannot play');
});

test('host input queue: one input a step, late ones held a moment then standing, a backlog keeps its presses', () => {
    const q = NetSync.inputs(), H = vm.runInContext('gameConfig.net', g);
    assert.strictEqual(q.take(5), null, 'nothing yet: the soldier stands (no input)');
    q.push(5, [1, 2, 3].map(s => NetSync.packInput(s, { mx: 1, mz: 0, aim: 0.5, fire: s === 2 })));
    assert.strictEqual(q.take(5).fire, false);
    assert.strictEqual(q.take(5).fire, true);
    q.take(5);
    assert.strictEqual(q.acked(5), 3);
    const held = q.take(5);
    assert.strictEqual(held.mx, 1, 'a late input: going on as before');
    for (let i = 0; i < H.holdSteps; i++) q.take(5);
    assert.strictEqual(q.take(5).mx, 0, 'and then standing');
    const many = [];
    for (let s = 4; s < 4 + H.inputQueue + 5; s++) many.push(NetSync.packInput(s, { mx: 0, mz: 1, aim: 0, reload: s === 4 }));
    q.push(5, many);
    q.push(5, [NetSync.packInput(4, { mx: -1 })]); // an old one again is ignored
    assert.strictEqual(q.take(5).reload, true, 'the press of a dropped input is kept');
});

// A host world and a guest's mirror of it, one step at a time, snapshots through JSON.
function pair(hostSteps, guestInput) {
    const opts = { mode: 'ffa', map: 'small', seed: 99, difficulty: 'normal', players: PLAYERS };
    const host = Sim.create({ ...opts, localSlot: 0 }), mirror = Sim.create({ ...opts, localSlot: 1 });
    const q = NetSync.inputs(), guestId = mirror.localId, sync = NetSync.guest(mirror, guestId);
    let rev = -1, ev = [], clock = 0;
    const send = go => {
        const s = NetSync.snapshot(host, rev); rev = host.pickupRev;
        const msg = wire({ t: 'snap', ...s, ev, go, cd: 0, ack: q.acked(guestId) }); ev = [];
        return sync.receive(msg, clock);
    };
    send(false);
    for (let i = 0; i < hostSteps; i++) {
        clock += STEP;
        const packed = sync.step(STEP, guestInput(i));
        if (packed) q.push(guestId, [wire(packed)]);
        Sim.step(host, STEP, { [host.localId]: { ...Sim.IDLE, aim: 0 }, [guestId]: q.take(guestId) || Sim.IDLE });
        ev.push(...wire(host.events)); host.events.length = 0;
        if (i % 2 === 1) send(true);
        sync.frame(clock);
    }
    return { host, mirror, guestId };
}

test('a guest builds the same world, moves its own soldier at once, and agrees with the host', () => {
    const { host, mirror, guestId } = pair(240, i => ({ ...Sim.IDLE, mx: i < 120 ? 1 : 0, mz: i < 120 ? 0 : 1, aim: 1 }));
    const h = host.byId.get(guestId), m = mirror.byId.get(guestId);
    assert.ok(Math.hypot(h.x - m.x, h.z - m.z) < 0.05, `own soldier: host ${h.x.toFixed(2)},${h.z.toFixed(2)} guest ${m.x.toFixed(2)},${m.z.toFixed(2)}`);
    assert.ok(Math.abs(h.aim - m.aim) < 1e-6);
    // Others are drawn a little behind (net.interpDelay), never far off.
    for (const u of host.units) {
        if (u.id === guestId) continue;
        const v = mirror.byId.get(u.id);
        assert.ok(Math.hypot(u.x - v.x, u.z - v.z) < 0.8, `${u.name} drawn near where the host has it`);
        assert.strictEqual(v.hp, u.hp);
    }
    same(mirror.pickups.map(p => [p.id, p.kind]), host.pickups.map(p => [p.id, p.kind]));
});

test('a guest sees what the host decides: shots, damage, a kill and the dropped loot', () => {
    const opts = { mode: 'duo', map: 'small', seed: 7, difficulty: 'normal', players: PLAYERS };
    const host = Sim.create({ ...opts, localSlot: 0 }), mirror = Sim.create({ ...opts, localSlot: 1 });
    const sync = NetSync.guest(mirror, mirror.localId);
    const [a, , c] = host.units; // the host (team 0) and the bot (team 1)
    c.isBot = false; c.brain = null;
    a.x = 20.5; a.z = 23.5; c.x = 26.5; c.z = 23.5; c.armor = 0;
    const shooter = a; shooter.weapons[1].ammo = 12;
    let rev = -1, events = [];
    const send = () => { const s = NetSync.snapshot(host, rev); rev = host.pickupRev; const ev = wire(host.events); host.events.length = 0; events.push(...sync.receive(wire({ ...s, ev, go: true, ack: 0 }), host.time)); };
    send();
    for (let i = 0; i < 600 && c.alive; i++) {
        Sim.step(host, STEP, { [a.id]: { ...Sim.IDLE, aim: 0, fire: true }, [host.units[1].id]: Sim.IDLE, [c.id]: Sim.IDLE });
        send();
        sync.step(STEP, Sim.IDLE);
        sync.frame(host.time);
    }
    assert.strictEqual(c.alive, false, 'the host killed the target');
    const mc = mirror.byId.get(c.id);
    assert.strictEqual(mc.alive, false);
    assert.strictEqual(mirror.byId.get(a.id).stats.kills, 1);
    assert.ok(events.some(e => e.t === 'shot' && Array.isArray(e.pellets)), 'shots carry their pellets');
    assert.ok(events.some(e => e.t === 'hit' && e.id === c.id && typeof e.hp === 'number'), 'hits carry the health part');
    assert.ok(events.some(e => e.t === 'death' && e.id === c.id));
    same(mirror.pickups.map(p => p.id).sort(), host.pickups.map(p => p.id).sort(), 'the dropped loot is there too');
});

// ---- rooms over an in-memory link ----
function hub() {
    const rooms = new Map(), queue = [];
    let n = 0;
    const flush = () => { while (queue.length) queue.shift()(); };
    function make(on) {
        let mode = null, code = null, key = null;
        return {
            kind: 'test',
            async host(c) { if (rooms.has(c)) throw Object.assign(new Error('taken'), { code: 'taken' }); rooms.set(c, { on, guests: new Map() }); mode = 'host'; code = c; },
            async join(c) {
                const r = rooms.get(c);
                if (!r) throw new Error('no such room');
                key = 'g' + (++n); r.guests.set(key, on); mode = 'guest'; code = c;
                queue.push(() => r.on.open(key), () => on.open('host'));
            },
            send(to, msg) {
                const r = rooms.get(code), data = wire(msg);
                if (!r) return false;
                if (mode === 'host') { const gs = r.guests.get(to); if (!gs) return false; queue.push(() => gs.message('host', data)); }
                else if (r.guests.has(key)) queue.push(() => r.on.message(key, data));
                return true;
            },
            drop(k) { const r = rooms.get(code), gs = r?.guests.get(k); r?.guests.delete(k); if (gs) queue.push(() => gs.close('host')); },
            close() {
                const r = rooms.get(code);
                if (!r) return;
                if (mode === 'host') { rooms.delete(code); for (const gs of r.guests.values()) queue.push(() => gs.close('host')); }
                else if (r.guests.delete(key)) queue.push(() => r.on.close(key));
            }
        };
    }
    return { make, flush, rooms };
}

test('a guest sees a grenade thrown, the smoke it leaves and whoever is aiming, and its own throw reaches the host', () => {
    const opts = { mode: 'duo', map: 'small', seed: 7, difficulty: 'normal', players: PLAYERS };
    const host = Sim.create({ ...opts, localSlot: 0 }), mirror = Sim.create({ ...opts, localSlot: 1 });
    const sync = NetSync.guest(mirror, mirror.localId), q = NetSync.inputs();
    const a = host.units[0], me = host.units[1];
    for (const u of host.units) { u.isBot = false; u.brain = null; }
    let rev = -1, events = [], flying = false;
    const step = (hostInput, mine) => {
        const packed = sync.step(STEP, { ...Sim.IDLE, ...mine });
        if (packed) q.push(me.id, [wire(packed)]);
        Sim.step(host, STEP, { [a.id]: { ...Sim.IDLE, ...hostInput }, [me.id]: q.take(me.id) || Sim.IDLE });
        const s = NetSync.snapshot(host, rev); rev = host.pickupRev;
        const ev = wire(host.events); host.events.length = 0;
        events.push(...sync.receive(wire({ ...s, ev, go: true, ack: q.acked(me.id) }), host.time));
        sync.frame(host.time);
        flying = flying || mirror.nades.length > 0;
    };
    step({ nade: 'smoke', nadeD: 6 }, {});
    for (let i = 0; i < 110; i++) step({ ads: true }, {});
    assert.ok(flying, 'the grenade is in the air on the guest too');
    assert.strictEqual(mirror.nades.length, 0, 'and gone once it went off');
    same(mirror.smokes.map(s => s.id), host.smokes.map(s => s.id), 'the same cloud');
    assert.strictEqual(mirror.smokes.length, 1);
    assert.ok(mirror.byId.get(a.id).ads > 0.9, 'the host is seen aiming');
    const before = me.nades.frag;
    step({}, { nade: 'frag', nadeD: 5 });
    for (let i = 0; i < 160; i++) step({}, {});
    assert.strictEqual(me.nades.frag, before - 1, "the guest's throw happened on the host");
    assert.strictEqual(mirror.byId.get(me.id).nades.frag, before - 1);
    assert.ok(events.some(e => e.t === 'explosion'), 'and its blast came back');
});

test('rooms: guests join free slots, move, the host sets slots; a match starts the same round everywhere', async () => {
    const net = hub(), t = { now: 0 };
    const seen = { host: [], a: [], b: [] }, worlds = {};
    const mk = who => Room.create({
        makeLink: net.make, now: () => t.now,
        hooks: {
            lobby: v => seen[who].push(v),
            round: (setup, role) => { worlds[who] = Sim.create(setup); worlds[who].role = role; return worlds[who]; },
            snapshot: m => { seen[who].snap = m; }, score: s => { seen[who].score = s; }, notice: () => {}, closed: why => { seen[who].closed = why; }
        }
    });
    const host = mk('host'), a = mk('a'), b = mk('b');
    await host.host({ name: '房主', pistol: { muzzle: 'suppressor' } });
    const code = host.code;
    await a.join(code, { name: '甲', pistol: { optic: 'laser' } }); net.flush();
    await b.join(code, { name: '乙' }); net.flush();
    let v = seen.host[seen.host.length - 1];
    same(v.slots.map(s => s.kind), ['human', 'human', 'human', 'ai']);
    assert.strictEqual(seen.a[seen.a.length - 1].you, 1);
    assert.strictEqual(seen.b[seen.b.length - 1].you, 2);

    b.seat(3); net.flush();
    host.toggleSlot(2); net.flush();
    host.setMode('duo'); net.flush();
    v = seen.b[seen.b.length - 1];
    same(v.slots.map(s => s.kind), ['human', 'human', 'empty', 'human']);
    assert.strictEqual(v.you, 3);
    assert.strictEqual(v.mode, 'duo');
    a.seat(0); net.flush(); // taken: nothing happens
    assert.strictEqual(seen.a[seen.a.length - 1].you, 1);

    assert.ok(host.start()); net.flush();
    assert.strictEqual(worlds.host.mapId, 'small');
    assert.strictEqual(worlds.a.seed, worlds.host.seed);
    same(worlds.a.units.map(u => [u.slot, u.team, u.x, u.z]), worlds.host.units.map(u => [u.slot, u.team, u.x, u.z]));
    assert.strictEqual(worlds.a.byId.get(worlds.a.localId).name, '甲');
    assert.strictEqual(worlds.b.byId.get(worlds.b.localId).slot, 3);
    assert.strictEqual(host.remoteUnits().length, 2);

    // A guest leaves mid-round: a bot plays its soldier on; its seat is a bot's from now on.
    const gone = worlds.host.units.find(u => u.slot === 3);
    b.leave(); net.flush();
    assert.strictEqual(gone.isBot, true);
    assert.strictEqual(host.remoteUnits().length, 1);
    v = seen.host[seen.host.length - 1];
    assert.strictEqual(v.slots[3].kind, 'ai');

    // The round: countdown, play to the end, scores, and the next map.
    const w = worlds.host;
    host.hostFrame(w, 0.01); net.flush();
    assert.strictEqual(seen.a.snap?.t, 'snap', 'the guest reads the snapshots');
    assert.ok(a.round.cd > 0 && a.round.phase === 'count', 'and counts down with the host');
    t.now += 10; host.hostFrame(w, 10); // the countdown is over
    assert.strictEqual(host.running, true);
    t.now += 0.1; host.hostFrame(w, 0.1); net.flush();
    assert.strictEqual(a.round.phase, 'play');
    for (const u of w.units) { if (u.slot === 0) u.alive = false; }
    w.over = true; w.result = { winner: 1 };
    host.hostFrame(w, 0.01); host.hostFrame(w, 10); net.flush();
    assert.strictEqual(seen.a.score.winner, 1);
    assert.strictEqual(seen.a.score.next, 'medium');
    host.hostFrame(w, 30); net.flush();
    assert.strictEqual(worlds.a.mapId, 'medium', 'the next round is on the next map');
    host.leave(); net.flush();
    assert.ok(seen.a.closed, 'the guest is told the room closed');
});

test('a guest of another version is refused', async () => {
    const net = hub();
    let why = null;
    const host = Room.create({ makeLink: net.make, now: () => 0, hooks: {} });
    await host.host({ name: 'H' });
    // This guest's game has other rules: its hello carries another fingerprint.
    const other = on => { const l = net.make(on), send = l.send; l.send = (to, msg) => send(to, msg.t === 'hello' ? { ...msg, rules: 'other' } : msg); return l; };
    const a = Room.create({ makeLink: other, now: () => 0, hooks: { closed: w => { why = w; } } });
    await a.join(host.code, { name: 'A' });
    net.flush();
    assert.match(String(why), /版本/);
    assert.strictEqual(host.view.slots.filter(s => s.kind === 'human').length, 1, 'no seat was given');
    host.leave();
});
