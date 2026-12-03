// Start-up and the frame loop: runs the simulation on a fixed step, turns
// its events into effects, sound and HUD, and draws in the chosen view
// (top-down or first person). Also the pause, settings, result and
// spectate screens.
const App = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    let world = null, loop = null, state = 'menu', paused = false, last = 0;
    let localId = 0, viewId = 0, hitstop = 0, slowmo = 0, spectating = false, resultTimer = 0, resultShown = false;
    let cmd = { ...Sim.IDLE }, frozen = false, viewMode = 'top', demoT = 0;
    const pending = { reload: false, swap: false, interact: false };
    const MODE_NAME = { ffa: '4人乱斗', duo: '2v2 组队', zombie: '僵尸围城' };

    function start() {
        WorldView.init($('game'));
        Figures.init(WorldView.scene);
        Fx.init(WorldView.scene);
        Settings.init();
        Hud.init();
        Input.init({ onPause: togglePause, onView: toggleView, canLock: () => state === 'play' && !paused && !resultShown && viewMode === 'fps' && !Settings.isOpen });
        Menu.init({ onStart: startMatch });
        Settings.onChange((k, v) => {
            if (k === 'volume') Sfx.setVolume(v);
            if (k === 'fov') C().fps.fov = v;
            if (k.startsWith('cross')) Hud.restyle();
            if (k === 'view') { viewMode = v; Input.setView(state === 'play' ? v : 'top'); if (v === 'fps' && world) aimFpsAtLocal(); }
        });
        Settings.announce();
        $('btn-pause').addEventListener('click', togglePause);
        $('btn-resume').addEventListener('click', togglePause);
        $('btn-quit').addEventListener('click', toMenu);
        $('btn-pause-settings').addEventListener('click', () => { Sfx.ui(); $('pause').hidden = true; Settings.open(() => { $('pause').hidden = !paused; }); });
        $('btn-again').addEventListener('click', () => startMatch(world.opts));
        $('btn-menu').addEventListener('click', toMenu);
        $('btn-watch').addEventListener('click', () => { spectating = true; $('result').hidden = true; });
        document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play' && !paused) togglePause(); });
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
        Sfx.cancelReload();
    }

    function startMatch(opts) {
        Sfx.unlock();
        world = Sim.create({ ...opts, seed: undefined });
        localId = viewId = world.localId;
        prepareWorld();
        state = 'play'; paused = false;
        Sfx.setMuted(false);
        Menu.show(false); Hud.show(true);
        $('pause').hidden = true; $('result').hidden = true;
        Input.setView(viewMode);
        aimFpsAtLocal();
        if (viewMode === 'fps' && !Input.touch) Input.lock();
        if (world.mode === 'zombie') Hud.announce(MODE_NAME.zombie, '僵尸循声而来 · 枪声会引来更多', 3);
        else Hud.announce(MODE_NAME[world.mode], world.mode === 'duo' ? '与队友配合 · 消灭对面两人' : '开局只有手枪 · 搜枪搜子弹 · 注意脚步声', 3);
    }
    function aimFpsAtLocal() { const me = world && unit(localId); if (me) WorldView.fps.set(me.aim, -0.05); }
    function toMenu() {
        $('pause').hidden = true; $('result').hidden = true;
        Hud.show(false); Menu.show(true);
        paused = false;
        Input.unlock();
        demo();
    }
    function togglePause() {
        if (state !== 'play' || (resultShown && !spectating) || Settings.isOpen) return;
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

    function stepFn(dt) {
        const inp = { ...cmd, reload: cmd.reload || pending.reload, swap: cmd.swap || pending.swap, interact: cmd.interact || pending.interact };
        pending.reload = pending.swap = pending.interact = false;
        Sim.step(world, dt, { [localId]: inp });
    }

    // ---- who the screen shows ----
    const unit = id => world.byId.get(id);
    function viewUnit() {
        const me = unit(localId);
        if (state === 'demo') return demoUnit();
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
    const fpsNow = () => viewMode === 'fps' && state === 'play' && unit(localId).alive;

    // ---- events ----
    function handleEvents(seen, team) {
        const me = unit(localId), v = viewUnit(), F = C().feel, fps = fpsNow();
        // On a phone, seen from above, the camera shakes less.
        const shake = x => WorldView.addTrauma(x * (Input.touch && !fps ? C().camera.touchShake : 1));
        const trailY = C().fps.eye - 0.14; // first-person tracers run just under the eye, toward the crosshair
        const visible = id => { const u = unit(id); return !!u && (u.team === team || seen.has(id)); };
        for (const e of world.events) {
            switch (e.t) {
                case 'shot': {
                    const local = e.id === localId && state === 'play', vis = visible(e.id);
                    Fx.shot(e, vis, local && fps, fps ? 1 : C().camera.figureScale);
                    Figures.fire(e.id, Math.min(2.2, e.kick / 0.07));
                    const d = Math.hypot(e.x - v.x, e.z - v.z);
                    if (local || d < (e.suppressed ? 12 : 42)) {
                        // Your own gun also ticks when its magazine is nearly empty.
                        const w = local && me.weapons[me.cur], low = !!w && w.s.type === e.weapon && w.ammo <= Math.max(1, Math.floor(w.s.mag * 0.25));
                        Sfx.gun(e.sound, e.x, e.z, { suppressed: e.suppressed, local, low });
                    }
                    if (local) {
                        if (fps) {
                            WorldView.viewmodel.fire(); WorldView.addTrauma(e.shake * 0.5);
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
                        if (e.kind === 'zombie') {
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
                        if (e.killer === localId) { hitstop = Math.max(hitstop, e.ztype === 'brute' || gib && e.overkill > 40 ? F.hitstopHeavy : F.hitstopKill); shake(e.ztype === 'brute' ? 0.5 : F.shakeKill); }
                    } else {
                        Figures.die(e.id, e, false);
                        Fx.bodyPool(e.x, e.z, 1.2);
                        const victim = unit(e.id), killer = unit(e.killer);
                        const name = u => u ? `<b style="color:#${(C().teamColors[u.team] || 0xffffff).toString(16).padStart(6, '0')}">${u.name}</b>` : '';
                        const how = e.how === 'zone' ? '毒圈' : e.how === 'blast' ? '爆炸' : C().weapons[e.weapon]?.short || '';
                        Hud.killfeed(killer && killer !== victim ? `${name(killer)} <i>${how}</i> ${name(victim)}` : `${name(victim)} <i>${how || '阵亡'}</i>`);
                        if (e.killer === localId && state === 'play') { hitstop = F.hitstopHeavy; shake(0.3); Hud.announce('击杀', victim ? victim.name : '', 1.2); }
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
                case 'pickup':
                    if (e.id === localId && state === 'play') { Sfx.pickup(); Hud.toast(`+ ${e.label}`); Fx.sparkle(e.x, e.z, 0xffe080); }
                    break;
                case 'reload': {
                    Figures.reload(e.id, e.time, !!e.shell);
                    const u = unit(e.id);
                    if (e.id === localId && !e.shell && u) Sfx.reload(u.weapons[u.cur].s.sound, e.time);
                    break;
                }
                case 'shell': Figures.insert(e.id); if (e.id === localId) Sfx.shell(); break;
                case 'reloaded': {
                    Figures.finishReload(e.id);
                    const u = unit(e.id);
                    // A shell-by-shell reload ends with a pump, unless a shot cut it (the shot racks it).
                    if (e.id === localId && u && u.weapons[u.cur].s.shell && !e.cut) Sfx.pump();
                    break;
                }
                case 'swap': Figures.draw(e.id, e.time || C().unit.swapTime); if (e.id === localId) Sfx.draw(); break;
                case 'empty':
                    Figures.empty(e.id);
                    if (e.id === localId) { Sfx.dry(); if (e.dry && state === 'play') Hud.toast('没有弹药 · 去捡子弹'); }
                    break;
                case 'zoneShrink': if (state === 'play') { Hud.announce('安全区开始收缩', '尽快进入白圈内', 2.4); Sfx.alarm(); } break;
                case 'wave': Hud.announce(`第 ${e.n} 波`, `${e.count} 只僵尸来袭`, 2.6); Sfx.horn(); break;
                case 'waveClear': Hud.announce('本波清除', '补给已投放到附近（含弹药）', 2.4); break;
                case 'supply': Hud.ping(e.x, e.z, 'supply'); Fx.sparkle(e.x, e.z, 0xffe066); break;
                case 'explosion': {
                    Fx.explosion(e.x, e.z, e.radius, world.mode === 'zombie');
                    Sfx.explosion(e.x, e.z);
                    shake(M.clamp(1 - Math.hypot(e.x - v.x, e.z - v.z) / 16, 0, 0.9));
                    hitstop = Math.max(hitstop, 0.05);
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
        slowmo = 1.2;
        Sfx.cancelReload();
        WorldView.addTrauma(Input.touch ? 0.3 : 0.6);
        Input.unlock();
        if (world.mode === 'zombie') return;
        const me = unit(localId);
        const left = world.units.some(u => u.kind === 'soldier' && u.alive && u.team === me.team);
        Hud.announce('你被淘汰了', left ? '队友仍在战斗' : `第 ${me.place || '?'} 名`, 2.5);
        if (!world.over) resultTimer = 2.2;
    }
    function onOver(r) {
        if (world.mode === 'zombie') { resultTimer = 2.4; return; }
        if (r.win) { Hud.announce('胜利！', world.mode === 'duo' ? '你的队伍活到了最后' : '最后的幸存者', 3); slowmo = 1.0; }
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
            const over = world.over, place = over ? (r.win ? 1 : me.place) : me.place;
            title = over && r.win ? '胜利！' : `第 ${place || '?'} 名`;
            sub = over ? (r.win ? '你活到了最后' : '本局结束') : '你被淘汰了，比赛仍在继续';
            rows = [['名次', `${place || '?'} / ${world.mode === 'duo' ? 2 : 4}`], ['击杀', me.stats.kills], ['伤害', Math.round(me.stats.damage)], ['时长', time]];
        }
        el.querySelector('h2').textContent = title;
        el.querySelector('.sub').textContent = sub;
        el.querySelector('.rows').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
        $('btn-watch').hidden = world.over || world.mode === 'zombie';
        el.hidden = false;
        Input.release();
    }

    // ---- the frame ----
    function frame(now) {
        requestAnimationFrame(frame);
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000) || 0);
        last = now;
        if (!world) return;
        const me = unit(localId), rig = WorldView.fps;
        let simDt = 0;
        if (!paused && !frozen) {
            if (state === 'play') {
                // First-person look: mouse and touch each with their own sensitivity.
                const L = Input.takeLook();
                if (fpsNow()) {
                    const F = C().fps, ms = F.mouseLook * Settings.get('mouseSens'), ts = F.touchLook * Settings.get('touchSens');
                    rig.look(L.mx * ms + L.tx * ts, -(L.my * ms + L.ty * ts));
                }
                cmd = me.alive && !resultShown ? Input.command(me, rig, dt, world) : { ...Sim.IDLE };
                const ed = Input.takeEdges();
                pending.reload ||= ed.reload; pending.swap ||= ed.swap; pending.interact ||= ed.interact;
            }
            simDt = dt;
            if (hitstop > 0) { hitstop -= dt; simDt = 0; }
            else if (slowmo > 0) { slowmo -= dt; simDt *= 0.35; }
            loop.advance(simDt);
            demoT += dt;
            if (state === 'demo' && world.over && world.time - (world.result?.time || 0) > 4) { demo(); return; }
        } else Input.takeLook();
        const v = viewUnit(), team = v.team, seen = seenIds(team), fps = fpsNow();
        if (WorldView.mode !== (fps ? 'fps' : 'top')) WorldView.setMode(fps ? 'fps' : 'top');
        Sfx.setListener(v.x, v.z, fps ? rig.yaw : null, world.map);
        handleEvents(seen, team);
        if (state === 'play' && v.alive) flybys(v);
        if (resultTimer > 0 && !paused) { resultTimer -= dt; if (resultTimer <= 0 && state === 'play') showResult(); }

        // Who and what may be drawn.
        const visible = u => u.team === team || (u.kind === 'soldier' && !u.alive) || seen.has(u.id);
        const alpha = loop.alpha();
        Figures.update(world, alpha, simDt, visible, state === 'play' ? localId : -1, { fps, camera: WorldView.camera, hideId: fps ? localId : -1, scale: C().camera.figureScale });
        const viewers = world.units.filter(u => u.kind === 'soldier' && u.alive && u.team === team).slice(0, 2)
            .map(u => ({ unit: u, x: M.lerp(u.px, u.x, alpha), z: M.lerp(u.pz, u.z, alpha), aim: u.id === localId && state === 'play' && cmd.aim !== null ? cmd.aim : u.aim }));
        WorldView.renderVision(world, viewers);
        Fx.update(world, alpha, dt, simDt, team);
        // From above, a ring round you as far as your footsteps carry.
        const ringOn = state === 'play' && !fps && me && me.alive && v === me;
        Fx.selfRing(me ? M.lerp(me.px, me.x, alpha) : 0, me ? M.lerp(me.pz, me.z, alpha) : 0, ringOn ? Sim.stepLoudness(me.speedNow) * C().hearing.stepRange : null, dt);
        const fx = M.lerp(v.px, v.x, alpha), fz = M.lerp(v.pz, v.z, alpha);
        if (fps) {
            // The eye, its kick and the view model all follow the local figure's weapon pose.
            const pose = Figures.anim(localId)?.pose, speed01 = me.speedNow / C().unit.runSpeed;
            WorldView.updateFps(fx, fz, dt, speed01, pose ? { pitch: pose.camPitch, yaw: pose.camYaw } : null);
            const vm = WorldView.viewmodel, wpn = me.weapons[me.cur];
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
        if (state === 'play' && !fps && Input.touch && me.alive && v === me) {
            const aim = cmd.aim ?? me.aim, s = me.weapons[me.cur].s;
            const len = Math.min(s.range * C().touch.aimLine, GameMap.raycast(world.map, fx, fz, Math.cos(aim), Math.sin(aim), s.range, GameMap.shotBlock));
            WorldView.setAimLine(fx, fz, aim, len, Input.aiming, !!Input.autoTarget);
        } else WorldView.setAimLine(0, 0, 0, 0);
        // Spots the team sees now (its soldiers' cones), for the pick-ups on the floor.
        const eyes = world.units.filter(u => u.kind === 'soldier' && u.alive && u.team === team);
        const canSee = (x, z) => { spot.x = x; spot.z = z; return eyes.some(e => Perception.sees(world, e, spot)); };
        WorldView.render(world, dt, canSee, team);
        if (state === 'play') Hud.update(dt, world, v, me, seen, { fps, yaw: rig.yaw, fov: C().fps.fov * M.DEG });
    }

    // For the browser console: App.debug.world, App.debug.autopilot() lets a bot play you.
    const debug = {
        get world() { return world; },
        freeze(on = true) { frozen = on; },
        autopilot(on = true, difficulty = 'hard') { const me = unit(localId); me.isBot = on; me.brain = on ? Bot.brain(world, me, difficulty) : null; }
    };
    return { start, debug };
})();
