// Start-up and the frame loop: runs the simulation on a fixed step, turns
// its events into effects, sound and HUD, and draws in the chosen view
// (top-down or first person). Also the pause, settings, result and
// spectate screens, the death recap (who hurt you, and how much), and the
// rounds of an online match: the host steps the world and feeds it its
// guests' inputs; a guest mirrors the host's world (core/netsync.js).
const App = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    let world = null, loop = null, state = 'menu', paused = false, last = 0;
    let localId = 0, viewId = 0, hitstop = 0, slowmo = 0, spectating = false, resultTimer = 0, resultShown = false;
    let cmd = { ...Sim.IDLE }, frozen = false, viewMode = 'top', demoT = 0;
    // An online round: { role: 'host' | 'guest', room, setup, sync (guest), outbox (guest inputs), inbox (guest events), shownCd, score }
    let online = null;
    // Presses since the last step: each goes into one step's input.
    const NONE = { reload: false, swap: false, interact: false, look: false, nade: '', nadeD: 0 }, pending = { ...NONE };
    const MODE_NAME = { ffa: '4人乱斗', duo: '2v2 组队', zombie: '僵尸围城', range: '训练场' };
    const clockNow = () => performance.now() / 1000;

    function start() {
        WorldView.init($('game'));
        // Hands on a gun are heard: your own, and other soldiers' close by, seen or not.
        Figures.init(WorldView.scene, (u, sound, db) => {
            const local = u.id === localId && state === 'play';
            Sfx.foley(sound, db, local, u.x, u.z);
        });
        Fx.init(WorldView.scene);
        Settings.init();
        Hud.init();
        Input.init({ onPause: togglePause, onView: toggleView, canLock: () => state === 'play' && !paused && !resultShown && !scoreShown() && viewMode === 'fps' && !Settings.isOpen });
        Menu.init({ onStart: startMatch });
        Online.init();
        Settings.onChange((k, v) => {
            if (k === 'volume') Sfx.setVolume(v);
            if (k === 'fov') C().fps.fov = v;
            if (k.startsWith('cross')) Hud.restyle();
            if (k === 'view') { viewMode = v; Input.setView(state === 'play' ? v : 'top'); if (v === 'fps' && world) aimFpsAtLocal(); }
        });
        Settings.announce();
        $('btn-pause').addEventListener('click', togglePause);
        $('btn-resume').addEventListener('click', togglePause);
        $('btn-quit').addEventListener('click', () => (online ? Online.leave() : toMenu()));
        $('btn-pause-settings').addEventListener('click', () => { Sfx.ui(); $('pause').hidden = true; Settings.open(() => { $('pause').hidden = !paused; }); });
        $('btn-again').addEventListener('click', () => startMatch(world.opts));
        $('btn-menu').addEventListener('click', () => (online ? Online.leave() : toMenu()));
        $('btn-watch').addEventListener('click', () => { spectating = true; $('result').hidden = true; });
        $('btn-score-lobby').addEventListener('click', () => { Sfx.ui(); online?.room.toLobby(); });
        $('btn-score-leave').addEventListener('click', () => Online.leave());
        document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play' && !paused && !online) togglePause(); });
        fullscreenOnTouch();
        demo();
        requestAnimationFrame(frame);
    }
    // Phones: fullscreen (and landscape) on the first touch, and again on the
    // first touch after coming back from the background, which leaves it.
    // Fullscreen needs a user gesture; for touch, pointerup is one and
    // pointerdown is not. iPhone Safari has no element fullscreen: skipped.
    function fullscreenOnTouch() {
        const ask = e => {
            if (e.pointerType !== 'touch') return;
            window.removeEventListener('pointerup', ask, true);
            const el = document.documentElement;
            if (document.fullscreenElement || typeof el.requestFullscreen !== 'function') return;
            el.requestFullscreen({ navigationUI: 'hide' })
                .then(() => screen.orientation?.lock?.('landscape'))
                .catch(() => { /* refused or unsupported: the rotate hint still covers portrait */ });
        };
        const arm = () => window.addEventListener('pointerup', ask, true);
        arm();
        document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.fullscreenElement) arm(); });
    }
    // A silent all-bot match plays behind the menu.
    function demo() {
        world = Sim.create({ mode: 'ffa', difficulty: 'normal' });
        const me = Sim.local(world); me.isBot = true; me.brain = Bot.brain(world, me, 'normal');
        localId = viewId = me.id;
        prepareWorld();
        state = 'demo'; demoT = 0;
        Sfx.setMuted(true);
        Input.setView('top');
    }

    function prepareWorld() {
        WorldView.buildMap(world.map);
        Figures.clear(); Fx.reset(world.map); Hud.reset(world);
        loop = simLoop.create(stepFn);
        hitstop = slowmo = 0; spectating = false; resultShown = false; resultTimer = 0;
        passed.clear(); // bullet ids start over in a new world
        recap.clear();
        Object.assign(pending, NONE);
    }
    // Into play: the HUD instead of the menu, the chosen view.
    function enterPlay() {
        state = 'play'; paused = false;
        Sfx.setMuted(false);
        Menu.show(false); Hud.show(true);
        $('pause').hidden = true; $('result').hidden = true; $('score').hidden = true;
        Input.setView(viewMode);
        aimFpsAtLocal();
        if (viewMode === 'fps' && !Input.touch) Input.lock();
    }

    function startMatch(opts) {
        Sfx.unlock();
        online = null;
        world = Sim.create({ ...opts, seed: undefined });
        localId = viewId = world.localId;
        prepareWorld();
        enterPlay();
        const map = C().maps[world.mapId].name;
        if (world.mode === 'range') Hud.announce(MODE_NAME.range, Input.touch ? '地上的枪和配件随便拿 · 弹匣和手雷用不完' : '地上的枪和配件随便拿 · 弹匣和手雷用不完 · 右键瞄准 · G/T 投掷', 3.5);
        else if (world.mode === 'zombie') Hud.announce(MODE_NAME.zombie, `${map} · 僵尸循声而来 · 枪声会引来更多`, 3);
        else Hud.announce(MODE_NAME[world.mode], `${map} · ` + (world.mode === 'duo' ? '与队友配合 · 消灭对面两人' : '开局只有手枪 · 搜枪搜子弹 · 注意脚步声'), 3);
    }
    function aimFpsAtLocal() { const me = world && unit(localId); if (me) WorldView.fps.set(me.aim, -0.05); }
    function toMenu() {
        $('pause').hidden = true; $('result').hidden = true; $('score').hidden = true;
        Hud.show(false); Menu.show(true);
        paused = false; online = null;
        Input.unlock();
        demo();
    }
    function togglePause() {
        if (state !== 'play' || (resultShown && !spectating) || scoreShown() || Settings.isOpen) return;
        paused = !paused;
        $('pause').hidden = !paused;
        Input.release();
        if (paused) Input.unlock();
        else if (viewMode === 'fps' && !Input.touch) Input.lock(); // the click on 继续 allows this
        Sfx.ui();
    }
    function toggleView() {
        if (Settings.isOpen) return;
        Settings.set('view', viewMode === 'fps' ? 'top' : 'fps');
        if (viewMode === 'fps' && state === 'play' && !paused && !Input.touch) Input.lock();
    }

    // ---- online rounds ----
    // A new round of an online match (net/room.js): build the world from the
    // shared opts and seed. The host's world is returned for the room to run.
    function startOnline(setup, role, room) {
        Sfx.unlock();
        world = Sim.create(setup);
        localId = viewId = world.localId;
        prepareWorld();
        online = { role, room, setup, sync: null, outbox: [], inbox: [], shownCd: -1, score: null };
        if (role === 'guest') { online.sync = NetSync.guest(world, localId); loop = simLoop.create(guestStep); }
        enterPlay();
        $('pause').querySelector('#btn-quit').textContent = '离开房间';
        $('btn-menu').textContent = '离开房间';
        return world;
    }
    // A guest's snapshot: applied at once; its events are shown at the next frame.
    function onlineSnapshot(msg) {
        if (!online?.sync) return;
        for (const e of online.sync.receive(msg, clockNow())) online.inbox.push(e);
    }
    // A round is over: the standings, and when the next round starts (or who took the match).
    function onlineScore(s) {
        if (!online) return;
        online.score = { ...s, at: clockNow() };
        $('result').hidden = true; resultTimer = 0;
        $('pause').hidden = true; paused = false;
        Input.unlock(); Input.release();
        showScore();
    }
    // Back in the room (the match is over, or the host went back): the menu.
    function onlineEnded() {
        if (!online) return;
        $('btn-menu').textContent = '返回菜单';
        $('pause').querySelector('#btn-quit').textContent = '返回菜单';
        toMenu();
    }
    const scoreShown = () => !$('score').hidden;
    const sideColor = (mode, id) => '#' + (C().teamColors[mode === 'duo' ? id : id] || 0xffffff).toString(16).padStart(6, '0');
    function showScore() {
        const s = online.score, el = $('score'), me = unit(localId);
        const mine = me ? me.team : -2, mapName = id => C().maps[id]?.name || '';
        const champ = s.sides.find(x => x.id === s.champion), won = s.sides.find(x => x.id === s.winner);
        el.querySelector('h2').textContent = s.done ? (s.champion === mine ? '你赢得了比赛！' : `${champ ? champ.label : ''} 赢得比赛`) : `第 ${s.round} 局结束`;
        el.querySelector('.sub').textContent = s.done
            ? `共 ${s.round} 局 · ${C().match.wins} 胜者夺冠` + (champ && champ.wins < C().match.wins ? '（无人 2 胜，按胜局、击杀、伤害排名）' : '')
            : `${mapName(s.map)} · ${won ? (won.id === mine ? '你方胜出' : `${won.label} 胜出`) : '无人幸存'}`;
        el.querySelector('.standings').innerHTML = `<div class="st-head"><span>${s.mode === 'duo' ? '队伍' : '玩家'}</span><span>胜局</span><span>击杀</span><span>伤害</span></div>` +
            s.sides.map(x => `<div class="st-row${x.id === mine ? ' me' : ''}${s.done && x.id === s.champion ? ' champ' : ''}" style="--k:${sideColor(s.mode, x.id)}">` +
                `<span><b>${esc(x.label)}</b>${s.mode === 'duo' ? `<small>${x.members.map(esc).join(' · ')}</small>` : ''}</span>` +
                `<em class="wins">${'<i class="on"></i>'.repeat(x.wins)}${'<i></i>'.repeat(Math.max(0, C().match.wins - x.wins))}</em><em>${x.kills}</em><em>${x.damage}</em></div>`).join('');
        el.querySelector('.recap').innerHTML = recapHtml();
        const host = online.role === 'host';
        $('btn-score-lobby').hidden = !(s.done && host);
        el.querySelector('.wait').hidden = false;
        el.hidden = false;
        updateScore();
    }
    // The line under the standings: when the next round starts, or who brings everyone back.
    function updateScore() {
        const s = online?.score;
        if (!s || !scoreShown()) return;
        const left = Math.max(0, Math.ceil(s.wait - (clockNow() - s.at)));
        const text = s.done
            ? (online.role === 'host' ? '比赛结束 · 点「返回房间」再来一场' : '比赛结束 · 等房主返回房间')
            : `下一局：${C().maps[s.next]?.name || ''} · ${left} 秒后开始`;
        const w = $('score').querySelector('.wait');
        if (w.textContent !== text) w.textContent = text;
    }
    // The countdown before an online round, and the round number in the HUD.
    function onlineFrame() {
        const r = online.room.round;
        if (!r || r.n !== online.setup.round) return;
        if (r.phase === 'count') {
            const c = Math.ceil(r.cd);
            if (c !== online.shownCd && c > 0) { online.shownCd = c; Hud.announce(String(c), `第 ${r.n + 1} 局 · ${C().maps[r.map].name} · ${MODE_NAME[online.setup.mode]}`, 1.2); Sfx.ui(); }
        } else if (online.shownCd > 0) { online.shownCd = 0; Hud.announce('开始！', online.setup.mode === 'duo' ? '消灭对方队伍' : '活到最后', 1.2); }
        updateScore();
    }

    // This frame's input with the presses still to be handed over.
    function pressed() {
        const p = pending;
        return { ...cmd, reload: cmd.reload || p.reload, swap: cmd.swap || p.swap, interact: cmd.interact || p.interact, look: p.look, nade: p.nade, nadeD: p.nadeD };
    }
    function stepFn(dt) {
        const inp = pressed();
        Object.assign(pending, NONE);
        const inputs = { [localId]: inp };
        if (online?.role === 'host') for (const id of online.room.remoteUnits()) { const r = online.room.takeInput(id); if (r) inputs[id] = r; }
        Sim.step(world, dt, inputs);
    }
    // A guest's step: its own soldier moves now; the input goes to the host.
    function guestStep(dt) {
        const packed = online.sync.step(dt, pressed());
        if (packed) { online.outbox.push(packed); Object.assign(pending, NONE); }
    }

    // ---- who the screen shows ----
    const unit = id => world.byId.get(id);
    function viewUnit() {
        const me = unit(localId);
        if (state === 'demo') return demoUnit();
        if (!me) return unit(viewId) || world.units[0];
        if (me.alive || !spectating) return unit(viewId) || me;
        let v = unit(viewId);
        if (!v || !v.alive) {
            const alive = world.units.filter(u => u.kind === 'soldier' && u.alive);
            v = alive.find(u => u.team === me.team) || unit(me.lastHitBy) || alive[0] || me;
            if (v && !v.alive) v = alive[0] || me;
            viewId = v.id;
        }
        return v;
    }
    // Behind the menu the camera stays with one bot for a while, then moves on.
    function demoUnit() {
        let v = unit(viewId);
        if (!v || !v.alive || demoT > C().camera.demo.switchEvery) {
            const alive = world.units.filter(u => u.kind === 'soldier' && u.alive && u.id !== viewId);
            if (alive.length) { v = alive[Math.floor(Math.random() * alive.length)]; viewId = v.id; demoT = 0; }
        }
        return v || unit(localId);
    }
    function seenIds(team) {
        const s = new Set();
        for (const u of world.units) if (u.kind === 'soldier' && u.team === team && u.alive && u.seen) for (const id of u.seen) s.add(id);
        return s;
    }
    // First person only while you play and live; spectating and the menu stay top-down.
    const fpsNow = () => viewMode === 'fps' && state === 'play' && !!unit(localId)?.alive;
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const teamHex = team => '#' + (C().teamColors[team] || 0xffffff).toString(16).padStart(6, '0');

    // What did it, in a word: a gun, or a grenade.
    const weaponName = id => (id === 'frag' ? C().nades.frag.short : C().weapons[id]?.short || '');

    // ---- the death recap: damage taken, by whom ----
    // rows: key -> { label, color, weapons: Set, hits, hp, armor, killer }
    const recap = {
        rows: new Map(), killer: null, frameSrc: new Set(),
        clear() { this.rows.clear(); this.killer = null; this.frameSrc.clear(); },
        // A hit on the local soldier (a 'hit' event).
        take(e) {
            const src = unit(e.src);
            let key, label, color, weapon;
            if (e.how === 'zone') { key = 'zone'; label = '毒圈'; color = '#ff4d5a'; }
            else if (src && src.kind === 'soldier') { key = 's' + src.id; label = src.name; color = teamHex(src.team); weapon = weaponName(e.weapon); }
            else if (src && src.kind === 'zombie') { key = 'z' + src.ztype; label = C().zombies[src.ztype]?.name || '僵尸'; color = '#8cff5a'; weapon = e.how === 'blast' ? '爆炸' : e.how === 'acid' ? '酸液' : e.how === 'charge' ? '冲撞' : '抓挠'; }
            else if (e.how === 'blast') { key = 'blast'; label = '爆炸'; color = '#ff9a40'; }
            else { key = 'other'; label = '未知'; color = '#8c959e'; }
            let r = this.rows.get(key);
            if (!r) this.rows.set(key, r = { label, color, weapons: new Set(), hits: 0, hp: 0, armor: 0, killer: false });
            if (weapon) r.weapons.add(weapon);
            // Pellets of one shot count as one hit.
            if (!this.frameSrc.has(key)) { r.hits++; this.frameSrc.add(key); }
            const hp = e.hp ?? (e.armor ? 0 : e.dmg);
            r.hp += hp; r.armor += Math.max(0, e.dmg - hp);
            if (e.killed) { for (const x of this.rows.values()) x.killer = false; r.killer = true; this.killer = key; }
        }
    };
    function recapHtml() {
        const rows = [...recap.rows.values()].sort((a, b) => b.hp + b.armor - (a.hp + a.armor));
        if (!rows.length) return '';
        const n = v => Math.round(v);
        const total = rows.reduce((t, r) => ({ hp: t.hp + r.hp, armor: t.armor + r.armor, hits: t.hits + r.hits }), { hp: 0, armor: 0, hits: 0 });
        return `<h3>受到的伤害</h3><div class="rc-head"><span>来源</span><span>命中</span><span>护甲</span><span>血量</span><span>合计</span></div>` +
            rows.map(r => `<div class="rc-row${r.killer ? ' killer' : ''}" style="--k:${r.color}"><span><b>${esc(r.label)}</b>${r.weapons.size ? `<small>${[...r.weapons].map(esc).join(' · ')}</small>` : ''}${r.killer ? '<i>击杀你</i>' : ''}</span>` +
                `<em>${r.hits}</em><em class="ar">${n(r.armor)}</em><em class="hpv">${n(r.hp)}</em><em class="tot">${n(r.hp + r.armor)}</em></div>`).join('') +
            `<div class="rc-row sum"><span>合计</span><em>${total.hits}</em><em class="ar">${n(total.armor)}</em><em class="hpv">${n(total.hp)}</em><em class="tot">${n(total.hp + total.armor)}</em></div>`;
    }

    // ---- events ----
    function handleEvents(seen, team) {
        const me = unit(localId), v = viewUnit(), F = C().feel, fps = fpsNow();
        // On a phone, seen from above, the camera shakes less.
        const shake = x => WorldView.addTrauma(x * (Input.touch && !fps ? C().camera.touchShake : 1));
        const trailY = C().fps.eye - 0.14; // first-person tracers run just under the eye, toward the crosshair
        const visible = id => { const u = unit(id); return !!u && (u.team === team || seen.has(id)); };
        recap.frameSrc.clear();
        for (const e of world.events) {
            switch (e.t) {
                case 'shot': {
                    const local = e.id === localId && state === 'play', vis = visible(e.id);
                    // (a pump or a bolt throws the case as it is worked)
                    Fx.shot(e, vis, local && fps, fps ? 1 : C().camera.figureScale, vis ? Figures.muzzle(e.id, muzzleAt) : null, !C().weapons[e.weapon]?.cycle);
                    Figures.fire(e.id, e.weapon);
                    const d = Math.hypot(e.x - v.x, e.z - v.z);
                    if (local || d < (e.suppressed ? 12 : 42)) {
                        // Your own gun also ticks when its magazine is nearly empty.
                        const w = local && me.weapons[me.cur], low = !!w && w.s.type === e.weapon && w.ammo <= Math.max(1, Math.floor(w.s.mag * 0.25));
                        Sfx.gun(e.sound, e.x, e.z, { suppressed: e.suppressed, local, low });
                    }
                    if (local) {
                        if (fps) {
                            WorldView.viewmodel.fire(C().weapons[e.weapon]?.flash); WorldView.addTrauma(e.shake * 0.5);
                            // The bullets leave the barrel you see, then settle on their true line.
                            Fx.tagBullets(e.first, e.count, e.x, e.z, WorldView.fpsMuzzleWorld(), trailY);
                        } else if (!Input.touch) { WorldView.addTrauma(e.shake); WorldView.kick(Math.cos(e.aim), Math.sin(e.aim), e.kick * 2.2); }
                    }
                    break;
                }
                case 'hit': {
                    Figures.hit(e.id, e.dx, e.dz, e.dmg);
                    const mine = e.src === localId || (unit(e.src) && unit(e.src).team === team);
                    const show = mine || visible(e.id) || e.id === viewId;
                    if (e.how === 'zone') { if (e.id === localId) Hud.damageFrom(0, 0); }
                    else if (show) {
                        if (unit(e.id)?.dummy) { Fx.chips(e.x, e.z, e.dx, e.dz); Sfx.impact(e.x, e.z, true); }
                        else if (e.kind === 'zombie') {
                            Fx.blood(e.x, e.z, e.dx, e.dz, e.dmg, e.ztype === 'bloater' ? Fx.GREEN : Fx.BLOOD, e.how === 'blast' ? 1.3 : 1);
                            Sfx.flesh(e.x, e.z, e.dmg > 20, e.killed);
                        } else if (e.armor) { Fx.armorSpark(e.x, e.z, e.dx, e.dz); Sfx.armor(e.x, e.z); }
                        else { Fx.blood(e.x, e.z, e.dx, e.dz, e.dmg * 0.7); Sfx.flesh(e.x, e.z, e.dmg > 25, e.killed); }
                    }
                    if (e.src === localId && e.id !== localId && state === 'play') {
                        // Pellets of one shot add up to one number per target.
                        const h = myHits.get(e.id) || { dmg: 0, x: e.x, z: e.z, killed: false, armor: true, soldier: e.kind === 'soldier' };
                        h.dmg += e.dmg; h.x = e.x; h.z = e.z; h.killed ||= e.killed; h.armor &&= e.armor;
                        myHits.set(e.id, h);
                    }
                    if (e.id === localId && state === 'play') recap.take(e);
                    if (e.id === localId && state === 'play' && e.how !== 'zone') {
                        const src = unit(e.src);
                        if (src) Hud.damageFrom(src.x - me.x, src.z - me.z); else Hud.damageFrom(-e.dx, -e.dz);
                        shake(F.shakeHurt * M.clamp(e.dmg / 30, 0.3, 1));
                        Sfx.hurt();
                    }
                    break;
                }
                case 'death': {
                    if (e.kind === 'zombie') {
                        const gib = e.overkill >= F.gibOverkill || e.how === 'blast' || e.ztype === 'bloater' || (e.weapon === 'shotgun' && Math.random() < 0.55) || (e.weapon === 'marksman' && Math.random() < 0.5);
                        const cols = Figures.colors(e.id);
                        Figures.die(e.id, e, gib);
                        if (gib) Fx.gib(e.x, e.z, e.dx, e.dz, cols, e.ztype === 'brute' ? 2 : e.ztype === 'bloater' ? 1.3 : 1);
                        else Fx.bodyPool(e.x + e.dx * 0.8, e.z + e.dz * 0.8, e.ztype === 'brute' ? 1.8 : 1.1);
                        if (e.killer === localId && !online) { hitstop = Math.max(hitstop, e.ztype === 'brute' || gib && e.overkill > 40 ? F.hitstopHeavy : F.hitstopKill); shake(e.ztype === 'brute' ? 0.5 : F.shakeKill); }
                    } else {
                        Figures.die(e.id, e, false);
                        const victim = unit(e.id), killer = unit(e.killer);
                        if (victim?.dummy) { if (e.killer === localId) { hitstop = F.hitstopKill; shake(0.15); } break; }
                        Fx.bodyPool(e.x, e.z, 1.2);
                        const name = u => u ? `<b style="color:${teamHex(u.team)}">${esc(u.name || C().zombies[u.ztype]?.name || '')}</b>` : '';
                        const how = e.how === 'zone' ? '毒圈' : weaponName(e.weapon) || (e.how === 'blast' ? '爆炸' : '');
                        Hud.killfeed(killer && killer !== victim ? `${name(killer)} <i>${how}</i> ${name(victim)}` : `${name(victim)} <i>${how || '阵亡'}</i>`);
                        if (e.killer === localId && state === 'play') { if (!online) hitstop = F.hitstopHeavy; shake(0.3); Hud.announce('击杀', victim ? victim.name : '', 1.2); }
                        if (e.id === localId && state === 'play') onLocalDeath();
                    }
                    break;
                }
                case 'impact':
                    Fx.impact(e, fps && e.owner === localId ? trailY : 1.1);
                    if (e.kind === 'bullet') Sfx.impact(e.x, e.z, e.tile === GameMap.COVER);
                    break;
                case 'noise': {
                    // A footstep is as loud as its range says (they carry further the faster you go).
                    const loud = e.kind === 'step' ? e.range / C().hearing.stepRange : 1;
                    if (e.src === localId) { if (e.kind === 'step') Sfx.step(e.x, e.z, 'soldier', true, surface(e.x, e.z), loud); break; }
                    const d = Math.hypot(e.x - v.x, e.z - v.z);
                    if (d > e.range) break;
                    const src = unit(e.src);
                    if (e.kind === 'step') Sfx.step(e.x, e.z, 'soldier', false, surface(e.x, e.z), loud);
                    else if (e.kind === 'zstep') Sfx.step(e.x, e.z, src && src.ztype === 'brute' ? 'brute' : 'zombie');
                    else if (e.kind === 'groan') Sfx.groan(e.x, e.z, src ? src.ztype : 'walker');
                    if (e.team === team || e.kind === 'blast' || (src && visible(src.id))) break;
                    // Heard but not seen: show where it came from, a little off.
                    const j = C().hearing.markerJitter, x = e.x + (Math.random() - 0.5) * 2 * j, z = e.z + (Math.random() - 0.5) * 2 * j;
                    Fx.ripple(x, z, e.kind);
                    Hud.heard(x, z, e.kind);
                    break;
                }
                case 'throwing': break; // (the hands show and sound it)
                case 'throw': if (e.id === localId && state === 'play' && me) { const left = me.nades[e.n.kind]; if (world.mode !== 'range') Hud.toast(`${C().nades[e.n.kind].name} · 剩 ${left}`); } break;
                case 'clink': Sfx.clink(e.x, e.z, e.v); break;
                case 'smoke': Sfx.smoke(e.x, e.z); Fx.dust(e.x, e.z, 1); break;
                case 'pickup':
                    if (e.id === localId && state === 'play') { Sfx.pickup(); Hud.toast(`+ ${e.label}`); Fx.sparkle(e.x, e.z, 0xffe080); }
                    break;
                // (reloads, shells, swaps, pumps: the figures show and sound them from what the hands are doing)
                case 'empty':
                    if (e.id === localId) { Sfx.dry(); if (e.dry && state === 'play') Hud.toast('没有弹药 · 去捡子弹'); }
                    break;
                case 'zoneShrink': if (state === 'play') { Hud.announce('安全区开始收缩', '尽快进入白圈内', 2.4); Sfx.alarm(); } break;
                case 'wave': Hud.announce(`第 ${e.n} 波`, `${e.count} 只僵尸来袭`, 2.6); Sfx.horn(); break;
                case 'waveClear': Hud.announce('本波清除', '补给已投放到附近（含弹药）', 2.4); break;
                case 'supply': Hud.ping(e.x, e.z, 'supply'); Fx.sparkle(e.x, e.z, 0xffe066); break;
                case 'explosion': {
                    Fx.explosion(e.x, e.z, e.radius, world.mode === 'zombie' && !e.nid); // (a bloater bursts green)
                    Sfx.explosion(e.x, e.z);
                    shake(M.clamp(1 - Math.hypot(e.x - v.x, e.z - v.z) / 16, 0, 0.9));
                    if (!online) hitstop = Math.max(hitstop, 0.05);
                    break;
                }
                case 'zspawn': Fx.emerge(e.x, e.z); break;
                case 'zswing': Sfx.swipe(e.x, e.z); break;
                case 'zroar': Sfx.roar(e.x, e.z); break;
                case 'zslam': { Fx.dust(e.x, e.z, e.wall ? 1.2 : 0.8); shake(M.clamp(0.6 - Math.hypot(e.x - v.x, e.z - v.z) / 20, 0, 0.6)); break; }
                case 'zfuse': Sfx.hiss(e.x, e.z); break;
                case 'zspit': Sfx.spit(e.x, e.z); break;
                case 'over': if (state === 'play') onOver(e.result); break;
            }
        }
        world.events.length = 0;
        let anyKill = false, soldierKill = false;
        for (const h of myHits.values()) {
            Hud.number(h.x, h.z, h.dmg, h.killed ? 'kill' : h.armor ? 'armor' : h.dmg >= 40 ? 'big' : '');
            anyKill ||= h.killed; soldierKill ||= h.killed && h.soldier;
        }
        if (myHits.size) { Hud.hitmarker(anyKill); Sfx.hitmark(soldierKill); }
        myHits.clear();
    }
    const myHits = new Map();
    const muzzleAt = new THREE.Vector3();
    const spot = { x: 0, z: 0, r: 0.3, alive: true, inBush: false };
    // What a footstep at (x, z) lands on.
    function surface(x, z) {
        const t = GameMap.tileAt(world.map, x, z);
        return t === GameMap.INDOOR ? 'indoor' : t === GameMap.BUSH ? 'bush' : 'ground';
    }
    // Enemy rounds that pass close to the ears crack (fast ones) or whiz by, each once.
    const passed = new Map();
    function flybys(v) {
        const H = C().hearing;
        for (const b of world.bullets) {
            if (b.kind !== 'bullet' || b.team === v.team || passed.has(b.id)) continue;
            const rx = v.x - b.x, rz = v.z - b.z, along = rx * b.dx + rz * b.dz, side = Math.abs(rx * b.dz - rz * b.dx);
            // Just about to pass, or passed since the last frame (a fast round covers metres per frame).
            if (along > 1.5 || along < -6 || side > H.flyby || side < v.r) continue;
            passed.set(b.id, world.time);
            Sfx.flyby(b.x + b.dx * along, b.z + b.dz * along, b.speed >= H.supersonic);
        }
        if (passed.size > 64) for (const [id, t] of passed) if (world.time - t > 2) passed.delete(id);
    }

    function onLocalDeath() {
        if (!online) slowmo = 1.2;
        WorldView.addTrauma(Input.touch ? 0.3 : 0.6);
        Input.unlock();
        if (world.mode === 'zombie') return;
        const me = unit(localId);
        const left = world.units.some(u => u.kind === 'soldier' && u.alive && u.team === me.team);
        Hud.announce('你被淘汰了', left ? '队友仍在战斗' : online ? '等待本局结束' : `第 ${me.place || '?'} 名`, 2.5);
        if (!world.over) resultTimer = 2.2;
    }
    function onOver(r) {
        const me = unit(localId), win = !!me && r.winner === me.team;
        if (world.mode === 'zombie') { resultTimer = 2.4; return; }
        if (win) { Hud.announce(online ? '本局胜利！' : '胜利！', world.mode === 'duo' ? '你的队伍活到了最后' : '最后的幸存者', 3); if (!online) slowmo = 1.0; }
        else if (online) { const w = world.units.find(u => u.team === r.winner); Hud.announce('本局结束', w ? `${world.mode === 'duo' ? (r.winner === 0 ? '蓝队' : '红队') : w.name} 胜出` : '无人幸存', 3); }
        // Online, the room shows the scores next.
        if (online) { resultTimer = 0; return; }
        resultTimer = resultShown ? 2.5 : 2.8;
        resultShown = false;
    }
    function showResult() {
        resultShown = true;
        Input.unlock();
        const me = unit(localId), r = world.result, el = $('result');
        const t = Math.floor(world.time), time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        let title, sub, rows;
        if (world.mode === 'zombie') {
            title = '你倒下了'; sub = `撑到了第 ${r ? r.wave : world.waves.n} 波`;
            rows = [['波次', world.waves.n], ['击杀', world.waves.kills], ['得分', world.waves.score], ['存活', time]];
        } else {
            const over = world.over, win = over && r.winner === me.team, place = win ? 1 : me.place;
            const sides = new Set(world.units.filter(u => u.kind === 'soldier').map(u => u.team)).size;
            title = win ? '胜利！' : `第 ${place || '?'} 名`;
            sub = over ? (win ? '你活到了最后' : '本局结束') : online ? '你被淘汰了 · 可以继续观战，本局结束后进入下一局' : '你被淘汰了，比赛仍在继续';
            rows = [['名次', `${place || '?'} / ${sides}`], ['击杀', me.stats.kills], ['伤害', Math.round(me.stats.damage)], ['时长', time]];
        }
        el.querySelector('h2').textContent = title;
        el.querySelector('.sub').textContent = sub;
        el.querySelector('.rows').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
        el.querySelector('.recap').innerHTML = recapHtml();
        $('btn-watch').hidden = world.over || world.mode === 'zombie';
        $('btn-again').hidden = !!online;
        el.hidden = false;
        Input.release();
    }

    // A grenade key let go: thrown, or a word when there is none left.
    function throwPress(me, ed) {
        if (me && me.alive && !(me.nades[ed.nade] > 0)) { Hud.toast(`没有${C().nades[ed.nade].name}了`); return; }
        pending.nade = ed.nade; pending.nadeD = ed.nadeD;
    }

    // ---- the frame ----
    // Degrees the first-person view turned this frame [left, up], and the zoom of its last frame.
    const turn = [0, 0];
    let lastZoom = 1, fanHalf = -1; // (half the spread fan as drawn, radians)
    function frame(now) {
        requestAnimationFrame(frame);
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000) || 0);
        last = now;
        if (!world) return;
        const me = unit(localId), rig = WorldView.fps;
        let simDt = 0;
        turn[0] = turn[1] = 0;
        // Online the world never pauses: the pause screen only stops your own input.
        if ((!paused || online) && !frozen) {
            if (state === 'play') {
                // First-person look: mouse and touch each with their own sensitivity.
                const L = Input.takeLook();
                if (fpsNow() && !paused) {
                    const F = C().fps, ms = F.mouseLook * Settings.get('mouseSens'), ts = F.touchLook * Settings.get('touchSens');
                    // Slower through the sights, as everything on the screen is larger.
                    const k = 1 / lastZoom, dx = (L.mx * ms + L.tx * ts) * k, dy = -(L.my * ms + L.ty * ts) * k;
                    rig.look(dx, dy); turn[0] = -dx / M.DEG; turn[1] = dy / M.DEG;
                }
                cmd = me && me.alive && !resultShown && !paused && !scoreShown() ? Input.command(me, rig, dt, world) : { ...Sim.IDLE, aim: me ? me.aim : null };
                const ed = Input.takeEdges();
                if (!paused) { pending.reload ||= ed.reload; pending.swap ||= ed.swap; pending.interact ||= ed.interact; pending.look ||= ed.look; if (ed.nade) throwPress(me, ed); }
            }
            simDt = dt;
            if (!online) {
                if (hitstop > 0) { hitstop -= dt; simDt = 0; }
                else if (slowmo > 0) { slowmo -= dt; simDt *= 0.35; }
                loop.advance(simDt);
            } else if (online.role === 'host') {
                if (online.room.running) loop.advance(dt); else simDt = 0;
                online.room.hostFrame(world, dt);
            } else {
                loop.advance(dt);
                online.room.sendInputs(online.outbox.splice(0));
                online.sync.frame(clockNow());
                for (const e of online.inbox.splice(0)) world.events.push(e);
            }
            demoT += dt;
            if (state === 'demo' && world.over && world.time - (world.result?.time || 0) > 4) { demo(); return; }
        } else Input.takeLook();
        if (online && state === 'play') onlineFrame();
        const v = viewUnit(), team = v.team, seen = seenIds(team), fps = fpsNow();
        if (WorldView.mode !== (fps ? 'fps' : 'top')) WorldView.setMode(fps ? 'fps' : 'top');
        Sfx.setListener(v.x, v.z, fps ? rig.yaw : null, world.map);
        handleEvents(seen, team);
        if (state === 'play' && v.alive) flybys(v);
        if (resultTimer > 0 && (!paused || online)) { resultTimer -= dt; if (resultTimer <= 0 && state === 'play' && !scoreShown()) showResult(); }

        // Who and what may be drawn.
        const visible = u => u.team === team || (u.kind === 'soldier' && !u.alive) || seen.has(u.id);
        const alpha = loop.alpha();
        Figures.update(world, alpha, simDt, visible, state === 'play' ? localId : -1, { fps, camera: WorldView.camera, hideId: fps ? localId : -1, scale: C().camera.figureScale, turn });
        const viewers = world.units.filter(u => u.kind === 'soldier' && u.alive && u.team === team).slice(0, 2)
            .map(u => ({ unit: u, x: M.lerp(u.px, u.x, alpha), z: M.lerp(u.pz, u.z, alpha), aim: u.id === localId && state === 'play' && cmd.aim !== null ? cmd.aim : u.aim }));
        WorldView.renderVision(world, viewers);
        // Spots the team sees now (its soldiers' cones), for the pick-ups and grenades on the floor.
        const eyes = world.units.filter(u => u.kind === 'soldier' && u.alive && u.team === team);
        const canSee = (x, z) => { spot.x = x; spot.z = z; return eyes.some(e => Perception.sees(world, e, spot)); };
        Fx.update(world, alpha, dt, simDt, team, { canSee, scale: C().camera.figureScale, fps });
        // From above, a ring round you as far as your footsteps carry.
        const ringOn = state === 'play' && !fps && me && me.alive && v === me;
        Fx.selfRing(me ? M.lerp(me.px, me.x, alpha) : 0, me ? M.lerp(me.pz, me.z, alpha) : 0, ringOn ? Sim.stepLoudness(me.speedNow) * C().hearing.stepRange : null, dt);
        const fx = M.lerp(v.px, v.x, alpha), fz = M.lerp(v.pz, v.z, alpha);
        let fov = C().fps.fov * M.DEG, scoped = false;
        if (fps) {
            // The eye, its kick and the view model all follow the local figure's weapon pose.
            const pose = Figures.pose(localId), speed01 = me.speedNow / C().unit.runSpeed;
            const vm = WorldView.viewmodel, wpn = me.weapons[me.cur], A = C().weapons[wpn.type].aim, long = wpn.mods.optic === 'scope';
            lastZoom = M.lerp(1, long ? Math.max(A.zoom, C().ads.scopeZoom) : A.zoom, me.ads);
            fov = WorldView.updateFps(fx, fz, dt, speed01, pose ? { pitch: pose.camPitch, yaw: pose.camYaw } : null, lastZoom);
            // Through a scope the screen is the scope: the gun is out of the picture.
            scoped = (long || !!A.scope) && me.ads > 0.86;
            vm.visible = !scoped;
            vm.setWeapon(wpn.type, wpn.mods);
            vm.setColors(C().teamColors[me.team]);
            if (pose) vm.update(pose, dt, innerWidth / innerHeight);
        } else if (state === 'demo') {
            WorldView.updateTop(fx, fz, v.aim, dt, 0, C().camera.demo);
        } else {
            const aimDist = v.id === localId ? Input.aimDist : 0.7;
            // Everything that can see you, and everything you can see, is on the screen.
            const radius = Perception.vision(v).range + C().camera.sightMargin;
            WorldView.updateTop(fx, fz, v.id === localId && cmd.aim !== null ? cmd.aim : v.aim, dt, aimDist, { radius });
        }
        WorldView.setBushFade(v.inBush);
        // On a phone seen from above, a line shows where the gun points, out to the first wall or its range.
        if (state === 'play' && !fps && Input.touch && me && me.alive && v === me) {
            const aim = cmd.aim ?? me.aim, s = me.weapons[me.cur].s;
            const len = Math.min(s.range * C().touch.aimLine, GameMap.raycast(world.map, fx, fz, Math.cos(aim), Math.sin(aim), s.range, GameMap.shotBlock));
            WorldView.setAimLine(fx, fz, aim, len, Input.aiming, !!Input.autoTarget);
        } else WorldView.setAimLine(0, 0, 0, 0);
        // A grenade in hand: where it will go.
        const nd = state === 'play' && me && me.alive && v === me ? Input.nade : null;
        // From above, how far your shots may stray (in first person the crosshair says it).
        if (state === 'play' && !fps && me && me.alive && v === me && !nd) {
            const F = C().spreadFan, w = me.weapons[me.cur], s = w.s, half = Weapons.spread(me, w) * (s.pellets > 1 ? 1 : F.sigmas);
            fanHalf = fanHalf < 0 ? half : fanHalf + (half - fanHalf) * M.damp(F.ease, dt);
            const busy = me.swapT > 0 || me.throwT > 0 || (w.reloadT > 0 && !(s.shell && w.ammo > 0)) || w.ammo <= 0;
            WorldView.setSpread(world.map, fx, fz, cmd.aim ?? me.aim, fanHalf, s.range, busy ? F.busy : 1);
        } else { fanHalf = -1; WorldView.setSpread(world.map, 0, 0, 0, 0, 1, 0); }
        WorldView.setThrow(world.map, fx, fz, nd ? nd.aim : 0, nd ? nd.d : 0, nd ? nd.kind : null);
        WorldView.render(world, dt, canSee, team);
        if (state === 'play' && me) Hud.update(dt, world, v, me, seen, { fps, yaw: rig.yaw, fov, scoped, round: online ? `${online.setup.round + 1}/${online.setup.rounds}` : null });
    }

    // For the browser console: App.debug.world, App.debug.autopilot() lets a bot play you.
    const debug = {
        get world() { return world; },
        get online() { return online; },
        freeze(on = true) { frozen = on; },
        autopilot(on = true, difficulty = 'hard') { const me = unit(localId); me.isBot = on; me.brain = on ? Bot.brain(world, me, difficulty) : null; }
    };
    return {
        start, debug, startOnline, onlineSnapshot, onlineScore, onlineEnded,
        get inOnline() { return !!online; }, get playing() { return state === 'play'; }
    };
})();
