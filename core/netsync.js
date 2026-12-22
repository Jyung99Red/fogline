// Keeping the machines of an online match in step. The host runs the real
// simulation (Sim.step) and decides everything; each guest sends its input
// and draws the host's snapshots. No DOM and no network here: messages are
// plain objects made and read by these functions, so Node tests can play
// both ends.
//
// Host: `snapshot(w)` is the world's state to send (the pick-ups only when
// they changed); `inputs()` keeps each guest's inputs and hands the
// simulation one per step, so a guest moves as many steps as it played.
//
// Guest: `guest(w, localId)` mirrors the world built from the same opts
// and seed (Sim.create). Its own soldier moves at once (Sim.moveSoldier on
// its own inputs) and, at each snapshot, starts again from where the host
// has it and replays the inputs the host has not had yet; the difference
// is eased out. Everyone else is drawn a little behind the newest
// snapshot (net.interpDelay), between the two snapshots either side, so
// uneven arrival does not show. Bullets are drawn from the host's shot
// events (each pellet's line is in the event) and stop at walls, at their
// range, or where the host says they hit.
const NetSync = (() => {
    const C = () => gameConfig;
    const N = () => gameConfig.net;
    const r3 = v => Math.round(v * 1000) / 1000, r2 = v => Math.round(v * 100) / 100;
    const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, num(v)));

    // ---- what is sent ----
    // [type, mods, lv, ammo, reloadT, cd, reloadStage, bloom, bonusTaken, reloadDur, reloadKind, loaded, tailT, cycT]
    const encodeWeapon = g => g && [g.type, g.mods, g.lv, g.ammo, r3(g.reloadT), r3(g.cd), g.reloadStage || '', r3(g.bloom), g.bonusTaken ? 1 : 0,
        r3(g.reloadDur), g.reloadKind === 'empty' ? 1 : 0, g.loaded ? 1 : 0, r3(g.tailT), r3(g.cycT)];
    function encodeUnit(u) {
        return {
            id: u.id, x: r3(u.x), z: r3(u.z), vx: r3(u.vx), vz: r3(u.vz), a: r3(u.aim), hp: r2(u.hp), ar: r2(u.armor), he: r2(u.heal),
            al: u.alive ? 1 : 0, c: u.cur, sw: r3(u.swapT), mg: r3(u.mags), sn: u.sneaking ? 1 : 0, ib: u.inBush ? 1 : 0, rv: r3(u.revealT),
            f: u.firing ? 1 : 0, k: u.stats.kills, d: r2(u.stats.damage), pl: u.place, s: [...(u.seen || [])], w: u.weapons.map(encodeWeapon),
            b: u.isBot ? 1 : 0, lh: u.lastHitBy, dt: u.deathT ?? null,
            ad: r3(u.ads), th: r3(u.throwT), tk: u.throwKind, nd: [u.nades.frag, u.nades.smoke], lk: r3(u.lookT), lo: r3(u.lookOut)
        };
    }
    function encodePickup(p) {
        const o = { id: p.id, k: p.kind, x: r3(p.x), z: r3(p.z), bo: p.born };
        if (p.kind === 'weapon') o.w = encodeWeapon(p.weapon);
        else if (p.kind === 'mod') { o.sl = p.slot; o.m = p.mod; o.lv = p.level || 1; }
        else if (p.kind === 'ammo') o.mg = p.mags;
        else o.it = p.item;
        return o;
    }
    const ZONE_KEYS = ['cx', 'cz', 'r', 'from', 'to', 'phase', 'state', 't', 'dur', 'dps', 'tickT'];

    // Host: the world as it stands. `sentRev`: the pick-up revision the
    // guests already have (the pick-ups are added when it differs).
    function snapshot(w, sentRev = -1) {
        const s = {
            time: r3(w.time), tick: w.tick, over: w.over, result: w.result,
            u: w.units.filter(u => u.kind === 'soldier').map(encodeUnit),
            zone: w.zone ? Object.fromEntries(ZONE_KEYS.map(k => [k, typeof w.zone[k] === 'number' ? r3(w.zone[k]) : w.zone[k]])) : null,
            rev: w.pickupRev,
            // Clouds of smoke (they hide people, so everyone must have the same) and the grenades in the air.
            sm: w.smokes.map(c => [c.id, r3(c.x), r3(c.z), r3(c.t)]),
            nd: w.nades.map(n => [n.id, n.kind === 'smoke' ? 1 : 0, r3(n.x), r3(n.z), r3(n.y), r3(n.vx), r3(n.vz), r3(n.vy), r3(n.t), n.owner])
        };
        if (w.pickupRev !== sentRev) s.pk = w.pickups.map(encodePickup);
        return s;
    }

    // ---- inputs ----
    // A guest's input for one step, as sent: short keys, rounded.
    function packInput(seq, inp) {
        return {
            s: seq, x: r3(inp.mx || 0), z: r3(inp.mz || 0), a: inp.aim === null || inp.aim === undefined ? null : r3(inp.aim),
            f: inp.fire ? 1 : 0, n: inp.sneak ? 1 : 0, r: inp.reload ? 1 : 0, w: inp.swap ? 1 : 0, i: inp.interact ? 1 : 0,
            d: inp.ads ? 1 : 0, l: inp.look ? 1 : 0, g: Nades.KINDS.indexOf(inp.nade) + 1, gd: r2(inp.nadeD || 0)
        };
    }
    // ... and back, checked: whatever came over the wire.
    function unpackInput(p) {
        const mx = clamp(p.x, -1, 1), mz = clamp(p.z, -1, 1), l = Math.hypot(mx, mz);
        return {
            mx: l > 1 ? mx / l : mx, mz: l > 1 ? mz / l : mz, aim: typeof p.a === 'number' && Number.isFinite(p.a) ? p.a : null,
            fire: !!p.f, sneak: !!p.n, reload: !!p.r, swap: !!p.w, interact: !!p.i,
            ads: !!p.d, look: !!p.l, nade: Nades.KINDS[num(p.g) - 1] || '', nadeD: clamp(p.gd, 0, 100)
        };
    }
    // Host: each remote soldier's inputs, one per simulation step. Late ones
    // are waited for by repeating the last (a moment only: then it stands
    // still); a backlog is cut down to net.inputQueue, keeping its presses.
    function inputs() {
        const queues = new Map(); // unit id -> { list, last, applied, starved }
        const q = id => { let v = queues.get(id); if (!v) queues.set(id, v = { list: [], last: null, got: 0, applied: 0, starved: 0 }); return v; };
        return {
            push(id, list) {
                if (!Array.isArray(list)) return;
                const v = q(id);
                for (const p of list) {
                    if (!p || !Number.isSafeInteger(p.s) || p.s <= v.got) continue;
                    v.got = p.s; v.list.push(p);
                }
            },
            // The input for unit `id` this step.
            take(id) {
                const v = q(id);
                while (v.list.length > N().inputQueue) {
                    // Drop the oldest, carrying its presses into the next.
                    const old = v.list.shift(), next = v.list[0];
                    next.r ||= old.r; next.w ||= old.w; next.i ||= old.i; next.l ||= old.l;
                    if (!next.g && old.g) { next.g = old.g; next.gd = old.gd; }
                    v.applied = old.s;
                }
                const p = v.list.shift();
                if (p) { v.last = p; v.applied = p.s; v.starved = 0; return unpackInput(p); }
                if (!v.last) return null;
                // Nothing new: go on as before for a moment, without the presses.
                const held = ++v.starved <= N().holdSteps;
                const inp = unpackInput(v.last);
                inp.reload = inp.swap = inp.interact = inp.look = false; inp.nade = '';
                if (!held) { inp.mx = inp.mz = 0; inp.fire = inp.ads = false; }
                return inp;
            },
            // The last input of `id` the simulation has used (the guest's `ack`).
            acked: id => (queues.get(id)?.applied || 0),
            forget(id) { queues.delete(id); }
        };
    }

    // ---- the guest's mirror ----
    function guest(w, localId) {
        const STEP = C().sim.step;
        const buf = []; // recent snapshots: { t, units: Map(id -> {x, z, a, vx, vz}) }
        let offset = null, seq = 0, pending = [], hostTime = 0, live = false, lastRev = -1;
        const weaponKey = g => g[0] + JSON.stringify(g[1]) + JSON.stringify(g[2]);
        function decodeWeapon(g, old) {
            if (!Array.isArray(g) || !C().weapons[g[0]]) return old || null;
            const mods = Weapons.cleanMods(g[1]), lv = g[2] && typeof g[2] === 'object' ? g[2] : {};
            const wpn = old && old._key === weaponKey(g) ? old : Weapons.make(g[0], mods, lv);
            wpn._key = weaponKey(g);
            wpn.ammo = num(g[3]); wpn.reloadT = num(g[4]); wpn.cd = num(g[5]); wpn.reloadStage = g[6] || undefined; wpn.bloom = num(g[7]); wpn.bonusTaken = !!g[8];
            wpn.reloadDur = num(g[9]); wpn.reloadKind = g[10] ? 'empty' : 'tac'; wpn.loaded = !!g[11]; wpn.tailT = num(g[12]); wpn.cycT = num(g[13]);
            wpn.reloadStage ||= '';
            return wpn;
        }
        function decodePickup(o) {
            const p = { id: o.id, kind: o.k, x: num(o.x), z: num(o.z), born: num(o.bo) };
            if (o.k === 'weapon') { p.weapon = decodeWeapon(o.w, null); if (!p.weapon) return null; }
            else if (o.k === 'mod') { if (!C().mods[o.sl]?.[o.m]) return null; p.slot = o.sl; p.mod = o.m; p.level = o.lv; }
            else if (o.k === 'ammo') p.mags = num(o.mg);
            else if (o.k === 'item') { if (!C().items[o.it]) return null; p.item = o.it; }
            else return null;
            return p;
        }
        // Everything but where others stand (that is drawn from the buffer).
        function applyUnit(u, s) {
            const me = u.id === localId;
            u.hp = num(s.hp); u.armor = num(s.ar); u.heal = num(s.he); u.alive = !!s.al; u.cur = s.c === 0 ? 0 : 1; u.swapT = num(s.sw);
            u.mags = num(s.mg); u.revealT = num(s.rv); u.firing = !!s.f; u.place = num(s.pl); u.lastHitBy = num(s.lh);
            u.stats.kills = num(s.k); u.stats.damage = num(s.d); u.isBot = !!s.b;
            if (s.dt !== null) u.deathT = num(s.dt);
            u.ads = clamp(s.ad, 0, 1); u.throwT = num(s.th); u.throwKind = s.tk === 'smoke' ? 'smoke' : 'frag'; u.lookT = num(s.lk); u.lookOut = num(s.lo);
            if (Array.isArray(s.nd)) { u.nades.frag = num(s.nd[0]); u.nades.smoke = num(s.nd[1]); }
            u.seen = new Set(Array.isArray(s.s) ? s.s : []);
            if (Array.isArray(s.w)) { u.weapons[0] = s.w[0] ? decodeWeapon(s.w[0], u.weapons[0]) : null; u.weapons[1] = decodeWeapon(s.w[1], u.weapons[1]) || u.weapons[1]; }
            if (!me || !u.alive || !live) {
                // Not predicted here: these follow the host (positions come from the buffer).
                u.vx = num(s.vx); u.vz = num(s.vz); u.speedNow = Math.hypot(u.vx, u.vz); u.sneaking = !!s.sn; u.inBush = !!s.ib;
                if (me) { u.x = u.px = num(s.x, u.x); u.z = u.pz = num(s.z, u.z); u.aim = u.pa = num(s.a, u.aim); }
            }
        }
        // The own soldier: from where the host has it, replay what it has not had yet.
        function reconcile(u, s, ack) {
            pending = pending.filter(p => p.seq > ack);
            const px = u.x, pz = u.z;
            u.x = num(s.x, u.x); u.z = num(s.z, u.z); u.vx = num(s.vx); u.vz = num(s.vz);
            for (const p of pending) Sim.moveSoldier(w, u, p.inp, STEP);
            const dx = u.x - px, dz = u.z - pz, d = Math.hypot(dx, dz);
            if (d < N().snapDistance) {
                // Ease toward it: most of a small error stays for now, and goes over the next snapshots.
                const k = N().correct;
                u.x = px + dx * k; u.z = pz + dz * k;
                GameMap.collide(w.map, u);
            }
            u.px = u.x - (px - u.px); u.pz = u.z - (pz - u.pz);
            if (d >= N().snapDistance) { u.px = u.x; u.pz = u.z; }
        }
        // Bullets as the host fired them, for drawing only.
        function shot(e) {
            if (!Array.isArray(e.pellets)) return;
            e.pellets.forEach((p, i) => {
                if (!Array.isArray(p)) return;
                w.bullets.push({
                    id: e.first + i, owner: e.id, team: e.team, kind: 'bullet', weapon: e.weapon, x: e.x, z: e.z,
                    dx: num(p[0], 1), dz: num(p[1]), speed: num(p[2], 60), range: num(p[3], 10), travel: 0, start: num(e.start, 0.6)
                });
            });
        }
        const dropBullet = id => { const i = w.bullets.findIndex(b => b.id === id); if (i >= 0) w.bullets.splice(i, 1); };
        function stepBullets(dt) {
            for (let i = w.bullets.length - 1; i >= 0; i--) {
                const b = w.bullets[i];
                let move = b.speed * dt;
                if (b.travel + move > b.range) move = b.range - b.travel;
                const wall = GameMap.raycast(w.map, b.x, b.z, b.dx, b.dz, move, GameMap.shotBlock);
                if (wall < move) { w.bullets.splice(i, 1); continue; }
                b.x += b.dx * move; b.z += b.dz * move; b.travel += move;
                if (b.travel >= b.range - 1e-6) w.bullets.splice(i, 1);
            }
        }
        // Between snapshots the hands go on: the same clocks the host counts down.
        function stepHands(u, dt) {
            const g = u.weapons && u.weapons[u.cur], down = v => (v > 0 ? Math.max(1e-3, v - dt) : 0);
            if (!g || !u.alive) return;
            g.cd = Math.max(0, g.cd - dt); g.reloadT = down(g.reloadT); g.tailT = down(g.tailT); g.cycT = down(g.cycT);
            u.swapT = down(u.swapT); u.throwT = down(u.throwT); u.lookOut = down(u.lookOut);
            if (u.lookT > 0 && u.lookOut <= 0) u.lookT += dt;
        }
        // The grenades in the air and the smoke, as the host has them.
        function applyNades(msg) {
            if (Array.isArray(msg.nd)) {
                const had = new Map(w.nades.map(n => [n.id, n]));
                w.nades = msg.nd.filter(Array.isArray).map(a => {
                    const old = had.get(a[0]), n = { id: a[0], kind: a[1] ? 'smoke' : 'frag', x: num(a[2]), z: num(a[3]), y: num(a[4]), vx: num(a[5]), vz: num(a[6]), vy: num(a[7]), t: num(a[8]), owner: num(a[9]) };
                    n.px = old ? old.x : n.x; n.pz = old ? old.z : n.z; n.py = old ? old.y : n.y;
                    return n;
                });
            }
            if (Array.isArray(msg.sm)) w.smokes = msg.sm.filter(Array.isArray).map(a => ({ id: a[0], x: num(a[1]), z: num(a[2]), t: num(a[3]) }));
        }
        // The host's clock as this machine guesses it.
        const hostNow = now => (offset === null ? hostTime : now + offset);

        return {
            get live() { return live; },
            // A snapshot from the host. msg: { ...snapshot(), ack, go (the host's world is running), ev (events) }.
            // Returns the events for this machine to show.
            receive(msg, now) {
                if (!msg || !Array.isArray(msg.u)) return [];
                const t = num(msg.time);
                if (t < hostTime - 1e-6 && live) return [];
                hostTime = t;
                const wasLive = live;
                live = !!msg.go;
                // The clock offset, while the host's clock runs: follows the samples
                // slowly, but catches up fast with an early one (a late one is the network).
                const sample = t - now;
                if (!live) offset = null;
                else offset = offset === null ? sample : sample > offset ? offset + (sample - offset) * 0.5 : offset + (sample - offset) * 0.05;
                const units = new Map();
                for (const s of msg.u) {
                    const u = w.byId.get(s.id);
                    if (!u || u.kind !== 'soldier') continue;
                    units.set(s.id, { x: num(s.x), z: num(s.z), a: num(s.a), vx: num(s.vx), vz: num(s.vz) });
                    applyUnit(u, s);
                    if (u.id === localId && u.alive && live && wasLive) reconcile(u, s, num(msg.ack));
                    else if (u.id === localId) pending = [];
                }
                buf.push({ t, units });
                while (buf.length > 2 && buf[1].t < t - 1) buf.shift();
                if (msg.zone && w.zone) for (const k of ZONE_KEYS) if (k in msg.zone) w.zone[k] = msg.zone[k];
                applyNades(msg);
                w.over = !!msg.over; w.result = msg.result || null;
                if (Array.isArray(msg.pk) && msg.rev !== lastRev) {
                    lastRev = msg.rev;
                    w.pickups = msg.pk.map(decodePickup).filter(Boolean);
                }
                const events = Array.isArray(msg.ev) ? msg.ev.filter(e => e && typeof e.t === 'string') : [];
                for (const e of events) {
                    if (e.t === 'shot') shot(e);
                    else if ((e.t === 'hit' || e.t === 'impact') && e.bid) dropBullet(e.bid);
                }
                return events;
            },
            // One step of this machine's own play: predict the own soldier and
            // fly the bullets. Returns the input to send (packed), or null.
            step(dt, inp) {
                stepBullets(dt);
                if (live) {
                    for (const u of w.units) stepHands(u, dt);
                    for (const n of w.nades) Nades.fly(w.map, n, dt);
                    Nades.stepSmoke(w, dt);
                }
                const me = w.byId.get(localId);
                if (!me) return null;
                me.px = me.x; me.pz = me.z; me.pa = me.aim;
                if (!live || !me.alive) return null;
                Sim.moveSoldier(w, me, inp, dt);
                const packed = packInput(++seq, inp);
                pending.push({ seq, inp: { ...inp } });
                if (pending.length > 240) pending.shift();
                return packed;
            },
            // Per frame: everyone else where they stood `interpDelay` ago on the host's clock.
            frame(now) {
                const want = live ? hostNow(now) - N().interpDelay : hostTime;
                w.time = Math.max(w.time, hostNow(now));
                if (!buf.length) return;
                let a = buf[0], b = buf[buf.length - 1];
                for (let i = buf.length - 1; i > 0; i--) if (buf[i - 1].t <= want) { a = buf[i - 1]; b = buf[i]; break; }
                const k = b.t > a.t ? M.clamp((want - a.t) / (b.t - a.t), 0, 1) : 1;
                while (buf.length > 3 && buf[1].t <= want) buf.shift();
                for (const u of w.units) {
                    if (u.id === localId && live && u.alive) continue;
                    const sa = a.units.get(u.id), sb = b.units.get(u.id);
                    if (!sa && !sb) continue;
                    const p = sa && sb ? sa : sb, q = sb || sa;
                    u.x = u.px = M.lerp(p.x, q.x, k); u.z = u.pz = M.lerp(p.z, q.z, k);
                    u.aim = u.pa = p.a + M.angleDiff(p.a, q.a) * k;
                    u.inBush = GameMap.isBush(w.map, u.x, u.z);
                }
            }
        };
    }

    // The rules both ends must agree on, as one short fingerprint: a
    // different version of the game gives a different one (only what each
    // player may set for themselves is left out).
    function rules(protocol) {
        const { camera, fps, touch, autoFire, net, ...shared } = gameConfig;
        const text = JSON.stringify([protocol, shared]);
        let a = 0x811c9dc5, b = 0x01000193;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            a = Math.imul(a ^ c, 0x01000193) >>> 0;
            b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
        }
        return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
    }

    return { snapshot, packInput, unpackInput, inputs, guest, rules };
})();
