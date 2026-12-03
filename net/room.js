// An online room: up to four players, the host's machine runs every round.
// The host keeps the room: four slots (a player, a bot, or nobody), the
// mode (free-for-all or 2v2: slots 0-1 against 2-3) and the bots'
// difficulty. Starting plays a match (core/match.js): a round per map in
// gameConfig.mapOrder until a side has won enough. Each round the host
// builds the world, every guest builds the same one from the same opts and
// seed, and from then on the host sends snapshots and events and the guests
// send their inputs (core/netsync.js). A guest who leaves is replaced by a
// bot, in the round under way too. No DOM: the page gives `hooks` and the
// link (net/link.js).
//
// Messages, guest to host: hello { protocol, rules, name, pistol }, seat
// { slot }, in { l: packed inputs }, beat, leave. Host to guest: room (the
// room as that guest sees it), reject { why }, round (the opts of a new
// round), snap (a snapshot, its events, `go` once the round runs, `cd` the
// countdown left, `ack` that guest's last input used), score (a round is
// over: the standings), beat, close.
//
// hooks: lobby(view) the room changed; round(setup, role) build and show a
// round (the host's call returns its world); snapshot(msg) for the guest's
// world; score(view) a round is over; notice(text); closed(why) the room is
// gone for this machine.
const Room = (() => {
    const PROTOCOL = 1;
    const C = () => gameConfig;
    const clock = () => performance.now() / 1000;
    const HUMAN = 'human';
    const fail = (message, code) => Object.assign(new Error(message), { code });

    function create({ hooks = {}, makeLink = on => NetLink.create(on), now = clock } = {}) {
        let role = null, link = null, code = null, profile = null, closed = false, timer = null, lastSent = 0;
        // host: the room, and each guest: key -> { ok, heard, slot, name, pistol, unit }
        let st = null, match = null, round = null;
        const peers = new Map();
        // guest: the room as last told, and when the host was last heard
        let view = null, hostHeard = 0;

        const send = (key, msg) => { lastSent = now(); return !!link?.send(key, msg); };
        function toGuests(make) { for (const [key, p] of peers) if (p.ok) send(key, typeof make === 'function' ? make(key, p) : make); }
        const hostSlot = () => st.slots.findIndex(s => s.kind === HUMAN && s.peer === 'host');
        const cleanName = n => String(n || '').replace(/[<>&"]/g, '').trim().slice(0, 12);

        // ---- the room ----
        function viewFor(slot) {
            return {
                code, mode: st.mode, difficulty: st.difficulty, phase: st.phase, you: slot, role: slot === hostSlot() ? 'host' : 'guest',
                slots: st.slots.map(s => ({ kind: s.kind, name: s.name || '', host: s.peer === 'host' })),
                playable: Match.playable(st.mode, st.slots)
            };
        }
        function publish() {
            view = viewFor(hostSlot());
            hooks.lobby?.(view);
            toGuests((key, p) => ({ t: 'room', ...viewFor(p.slot) }));
        }
        function seatFree(slot) { return slot >= 0 && slot < 4 && st.slots[slot].kind !== HUMAN; }
        // Move whoever is at `from` to the free slot `to`; the slot left takes what `to` was (a bot or nobody).
        function move(from, to) {
            const was = st.slots[to];
            st.slots[to] = st.slots[from]; st.slots[from] = { kind: was.kind === 'empty' ? 'empty' : 'ai' };
        }

        // ---- the host's rounds ----
        function playersOf() {
            return st.slots.map(s => (s.kind === HUMAN ? { kind: HUMAN, name: s.name, pistol: s.pistol } : { kind: s.kind }));
        }
        function nextRound() {
            const n = match.round, map = Match.mapFor(n), seed = (Math.random() * 4294967296) >>> 0;
            const setup = { mode: st.mode, difficulty: st.difficulty, map, seed, players: playersOf(), round: n, rounds: C().match.rounds };
            round = { n, map, setup, phase: 'count', t: C().match.countdown, ins: NetSync.inputs(), outbox: [], snapT: -1, sentRev: -1, world: null, remote: new Map() };
            round.world = hooks.round?.({ ...setup, localSlot: hostSlot() }, 'host') || null;
            if (round.world) for (const u of round.world.units) {
                const s = st.slots[u.slot];
                if (s && s.kind === HUMAN && s.peer !== 'host' && peers.has(s.peer)) { round.remote.set(u.id, s.peer); peers.get(s.peer).unit = u.id; }
            }
            toGuests((key, p) => ({ t: 'round', ...setup, you: p.slot }));
        }
        // A side's name: the player in it (2v2: the team's colour), with who was in it.
        function sideView(side, w) {
            const names = side.slots.map(slot => {
                const s = st.slots[slot], u = w?.units.find(x => x.slot === slot);
                return s.kind === HUMAN ? s.name : u ? `${u.name}（AI）` : 'AI';
            });
            return {
                id: side.id, wins: side.wins, kills: side.kills, damage: Math.round(side.damage), members: names,
                label: match.mode === 'duo' ? (side.id === 0 ? '蓝队' : '红队') : names[0]
            };
        }
        function finishRound() {
            const w = round.world;
            Match.record(match, { winner: w?.result ? w.result.winner : -1, units: (w?.units || []).filter(u => u.kind === 'soldier').map(u => ({ team: u.team, kills: u.stats.kills, damage: u.stats.damage })) });
            const score = {
                round: round.n + 1, rounds: C().match.rounds, map: round.map, winner: match.rounds[match.rounds.length - 1].winner,
                mode: match.mode, sides: Match.standings(match).map(s => sideView(s, w)), done: match.done, champion: match.champion,
                next: match.done ? null : Match.mapFor(match.round), wait: C().match.between
            };
            round.phase = 'score'; round.t = C().match.between;
            hooks.score?.(score);
            toGuests({ t: 'score', ...score });
        }
        function snapshot() {
            const w = round.world, go = round.phase === 'play' || round.phase === 'after';
            const common = NetSync.snapshot(w, round.sentRev);
            round.sentRev = w.pickupRev;
            const ev = round.outbox; round.outbox = [];
            toGuests((key, p) => ({ t: 'snap', n: round.n, ...common, ev, go, cd: round.phase === 'count' ? Math.max(0, round.t) : 0, ack: round.ins.acked(p.unit || 0) }));
        }

        // A guest is gone: its seat goes to a bot (in the round under way too).
        function gone(key, why = 'left') {
            const p = peers.get(key);
            if (!p) return;
            peers.delete(key);
            try { link?.drop(key); } catch (_) { /* gone */ }
            if (p.slot >= 0 && st.slots[p.slot]?.peer === key) st.slots[p.slot] = { kind: 'ai' };
            if (round?.world && p.unit) { Sim.botify(round.world, p.unit); round.remote.delete(p.unit); round.ins.forget(p.unit); }
            if (p.ok) hooks.notice?.(`${p.name} ${why === 'timeout' ? '掉线了' : '离开了'}${st.phase === 'match' ? '，由 AI 接替' : ''}`);
            publish();
        }

        function hostMessage(key, msg) {
            const p = peers.get(key);
            if (!p || !msg || typeof msg.t !== 'string') return;
            p.heard = now();
            if (msg.t === 'hello') {
                if (p.ok) return;
                if (msg.protocol !== PROTOCOL || msg.rules !== NetSync.rules(PROTOCOL)) { send(key, { t: 'reject', why: '游戏版本不一致：请双方都刷新页面' }); return later(() => gone(key)); }
                if (st.phase !== 'lobby') { send(key, { t: 'reject', why: '比赛已经开始了' }); return later(() => gone(key)); }
                const slot = st.slots.findIndex(s => s.kind !== HUMAN);
                if (slot < 0) { send(key, { t: 'reject', why: '房间已满' }); return later(() => gone(key)); }
                Object.assign(p, { ok: true, slot, name: cleanName(msg.name) || `玩家${slot + 1}`, pistol: Weapons.cleanMods(msg.pistol) });
                st.slots[slot] = { kind: HUMAN, peer: key, name: p.name, pistol: p.pistol };
                hooks.notice?.(`${p.name} 加入了房间`);
                publish();
                return;
            }
            if (!p.ok) return;
            if (msg.t === 'leave') gone(key);
            else if (msg.t === 'seat' && st.phase === 'lobby' && seatFree(msg.slot)) { move(p.slot, msg.slot); p.slot = msg.slot; publish(); }
            else if (msg.t === 'in' && round && p.unit) round.ins.push(p.unit, msg.l);
        }
        // Let a refused guest read why before the channel closes.
        const later = fn => setTimeout(fn, 400);

        // ---- the guest ----
        function guestMessage(msg) {
            if (!msg || typeof msg.t !== 'string') return;
            hostHeard = now();
            if (msg.t === 'room') { view = msg; hooks.lobby?.(view); }
            else if (msg.t === 'reject') end(msg.why || '无法加入房间');
            else if (msg.t === 'full') end('房间已满');
            else if (msg.t === 'close' || msg.t === 'kick') end('房主关闭了房间');
            else if (msg.t === 'round') {
                if (!view || !Array.isArray(msg.players) || msg.players.length !== 4 || !C().maps[msg.map]) return;
                round = { n: msg.round, map: msg.map, phase: 'count' };
                hooks.round?.({ mode: msg.mode === 'duo' ? 'duo' : 'ffa', difficulty: msg.difficulty, map: msg.map, seed: msg.seed >>> 0, players: msg.players, localSlot: msg.you, round: msg.round, rounds: msg.rounds }, 'guest');
            } else if (msg.t === 'snap') {
                if (round && msg.n === round.n) { round.phase = msg.go ? 'play' : 'count'; round.cd = msg.cd || 0; hooks.snapshot?.(msg); }
            } else if (msg.t === 'score') {
                if (round) round.phase = 'score';
                hooks.score?.(msg);
            }
        }

        // ---- the clock: timeouts and heartbeats, also while the page is hidden ----
        function pulse() {
            if (closed || !role) return;
            const t = now();
            if (role === 'host') {
                for (const [key, p] of peers) if (t - p.heard > C().net.timeoutSeconds) gone(key, 'timeout');
                if (t - lastSent > C().net.heartbeat) toGuests({ t: 'beat' });
            } else {
                if (t - hostHeard > C().net.timeoutSeconds) end('房主没有响应，连接已断开');
                else if (t - lastSent > C().net.heartbeat) send('host', { t: 'beat' });
            }
        }
        function end(why) {
            if (closed) return;
            closed = true;
            clearInterval(timer);
            try { link?.close(); } catch (_) { /* gone */ }
            link = null; round = null;
            hooks.closed?.(why);
        }
        function openLink() {
            closed = false;
            link = makeLink({
                open: key => { if (role === 'host') peers.set(key, { ok: false, heard: now(), slot: -1, name: '', unit: 0 }); else { hostHeard = now(); send('host', { t: 'hello', protocol: PROTOCOL, rules: NetSync.rules(PROTOCOL), name: profile.name, pistol: profile.pistol }); } },
                message: (key, msg) => { if (closed) return; if (role === 'host') hostMessage(key, msg); else if (key === 'host') guestMessage(msg); },
                close: key => { if (closed) return; if (role === 'host') gone(key); else if (key === 'host') end('与房主的连接断开了'); },
                status: text => hooks.notice?.(text)
            });
            timer = setInterval(pulse, 250);
        }

        return {
            get role() { return role; }, get code() { return code; }, get view() { return view; }, get active() { return !!role && !closed; },
            // The round as this machine knows it: { n, map, phase ('count' | 'play' | 'after' | 'score' | 'final'), cd }.
            get round() { return round && { n: round.n, map: round.map, phase: round.phase, cd: role === 'host' ? (round.phase === 'count' ? Math.max(0, round.t) : 0) : round.cd || 0 }; },
            // The host's world runs (after the countdown, until the scores).
            get running() { return !!round && (round.phase === 'play' || round.phase === 'after'); },
            get matchDone() { return !!match?.done; },
            PROTOCOL,

            // Open a room; profile: { name, pistol }.
            async host(p) {
                role = 'host'; profile = { name: cleanName(p.name) || '房主', pistol: Weapons.cleanMods(p.pistol) };
                st = { mode: 'ffa', difficulty: 'normal', phase: 'lobby', slots: [{ kind: HUMAN, peer: 'host', name: profile.name, pistol: profile.pistol }, { kind: 'ai' }, { kind: 'ai' }, { kind: 'ai' }] };
                for (let tries = 0; ; tries++) {
                    code = NetLink.randomCode();
                    openLink();
                    try { await link.host(code); break; } catch (e) {
                        clearInterval(timer); try { link.close(); } catch (_) { /* gone */ }
                        if (e.code !== 'taken' || tries >= 4) { role = null; closed = true; throw e; }
                    }
                }
                publish();
            },
            async join(roomCode, p) {
                if (!/^\d{4}$/.test(String(roomCode))) throw fail('房间号是 4 位数字');
                role = 'guest'; code = String(roomCode); profile = { name: cleanName(p.name) || '玩家', pistol: Weapons.cleanMods(p.pistol) };
                openLink();
                try { await link.join(code); } catch (e) { clearInterval(timer); try { link.close(); } catch (_) { /* gone */ } role = null; closed = true; throw e; }
            },
            leave() {
                if (!role || closed) return;
                if (role === 'host') toGuests({ t: 'close' }); else send('host', { t: 'leave' });
                const l = link;
                closed = true; clearInterval(timer); link = null; round = null; role = null;
                // Give the goodbye a moment to leave before the channel closes.
                setTimeout(() => { try { l?.close(); } catch (_) { /* gone */ } }, 200);
            },

            // ---- the host's controls ----
            setMode(m) { if (role === 'host' && st.phase === 'lobby' && (m === 'ffa' || m === 'duo')) { st.mode = m; publish(); } },
            setDifficulty(d) { if (role === 'host' && st.phase === 'lobby' && C().bots[d]) { st.difficulty = d; publish(); } },
            // A seat nobody plays: a bot, or nobody.
            toggleSlot(i) { if (role === 'host' && st.phase === 'lobby' && seatFree(i)) { st.slots[i] = { kind: st.slots[i].kind === 'ai' ? 'empty' : 'ai' }; publish(); } },
            // Sit somewhere else (a free seat).
            seat(i) {
                if (role === 'host') { if (st.phase === 'lobby' && seatFree(i)) { move(hostSlot(), i); publish(); } }
                else if (role === 'guest' && view?.phase === 'lobby' && view.slots[i] && view.slots[i].kind !== HUMAN) send('host', { t: 'seat', slot: i });
            },
            start() {
                if (role !== 'host' || st.phase !== 'lobby' || !Match.playable(st.mode, st.slots)) return false;
                match = Match.create(st.mode, st.slots);
                st.phase = 'match';
                publish();
                nextRound();
                return true;
            },
            // After the last round: everyone back to the room.
            toLobby() {
                if (role !== 'host') return;
                st.phase = 'lobby'; match = null; round = null;
                for (const p of peers.values()) p.unit = 0;
                publish();
            },

            // ---- the host's frame ----
            // The input of a remote soldier for this step, or null (a local or bot soldier).
            takeInput(unitId) { return round?.remote.has(unitId) ? round.ins.take(unitId) : null; },
            remoteUnits() { return round ? [...round.remote.keys()] : []; },
            // After the steps of a frame, before its events are shown and cleared.
            hostFrame(w, dt) {
                if (role !== 'host' || !round || round.world !== w) return;
                for (const e of w.events) round.outbox.push(e);
                if (round.outbox.length > 4000) round.outbox.splice(0, round.outbox.length - 4000);
                round.t -= dt;
                if (round.phase === 'count' && round.t <= 0) round.phase = 'play';
                else if (round.phase === 'play' && w.over) { round.phase = 'after'; round.t = C().match.afterRound; }
                else if (round.phase === 'after' && round.t <= 0) { snapshot(); finishRound(); return; }
                else if (round.phase === 'score' && round.t <= 0) { if (match.done) round.phase = 'final'; else nextRound(); return; }
                const t = now();
                if ((round.phase === 'count' || round.phase === 'play' || round.phase === 'after') && t - round.snapT >= 1 / C().net.snapshotRate - 1e-4) { round.snapT = t; snapshot(); }
                // Heartbeats from the frame too: a browser slows the timer of a page in the background.
                else if (t - lastSent > C().net.heartbeat) toGuests({ t: 'beat' });
            },

            // ---- the guest's frame ----
            // (With nothing to send, as when dead, a heartbeat now and then.)
            sendInputs(list) {
                if (role !== 'guest' || closed) return;
                if (list.length) send('host', { t: 'in', l: list });
                else if (now() - lastSent > C().net.heartbeat) send('host', { t: 'beat' });
            }
        };
    }
    return { create, PROTOCOL };
})();
