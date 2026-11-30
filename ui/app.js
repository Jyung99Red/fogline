// Start-up and the frame loop: runs the simulation on a fixed step, turns
// its events into effects, sound and HUD, and draws. Also the pause,
// result and spectate screens.
const App = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    let world = null, loop = null, state = 'menu', paused = false, last = 0;
    let localId = 0, viewId = 0, hitstop = 0, slowmo = 0, spectating = false, resultTimer = 0, resultShown = false;
    let cmd = { ...Sim.IDLE }, frozen = false;
    const pending = { reload: false, swap: false, interact: false };
    const MODE_NAME = { ffa: '4人乱斗', duo: '2v2 组队', zombie: '僵尸围城' };

    function start() {
        WorldView.init($('game'));
        Figures.init(WorldView.scene);
        Fx.init(WorldView.scene);
        Hud.init();
        Input.init({ onPause: togglePause });
        Menu.init({ onStart: startMatch });
        $('btn-pause').addEventListener('click', togglePause);
        $('btn-resume').addEventListener('click', togglePause);
        $('btn-quit').addEventListener('click', toMenu);
        $('btn-again').addEventListener('click', () => startMatch(world.opts));
        $('btn-menu').addEventListener('click', toMenu);
        $('btn-watch').addEventListener('click', () => { spectating = true; $('result').hidden = true; });
        $('vol').addEventListener('input', e => Sfx.setVolume(Number(e.target.value)));
        document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play' && !paused) togglePause(); });
        demo();
        requestAnimationFrame(frame);
    }
    // A silent all-bot match plays behind the menu.
    function demo() {
        world = Sim.create({ mode: 'ffa', difficulty: 'normal' });
        const me = Sim.local(world); me.isBot = true; me.brain = Bot.brain(world, me, 'normal');
        localId = viewId = me.id;
        prepareWorld();
        state = 'demo';
        Sfx.setMuted(true);
    }

    function prepareWorld() {
        WorldView.buildMap(world.map);
        Figures.clear(); Fx.reset(world.map); Hud.reset(world);
        loop = simLoop.create(stepFn);
        hitstop = slowmo = 0; spectating = false; resultShown = false; resultTimer = 0;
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
        Input.release();
        if (world.mode === 'zombie') Hud.announce(MODE_NAME.zombie, '僵尸循声而来 · 枪声会引来更多', 3);
        else Hud.announce(MODE_NAME[world.mode], world.mode === 'duo' ? '与队友配合 · 消灭对面两人' : '活到最后 · 注意脚步声', 3);
    }
    function toMenu() {
        $('pause').hidden = true; $('result').hidden = true;
        Hud.show(false); Menu.show(true);
        paused = false;
        demo();
    }
    function togglePause() {
        if (state !== 'play' || resultShown && !spectating) return;
        paused = !paused;
        $('pause').hidden = !paused;
        Input.release();
        Sfx.ui();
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
        if (state !== 'play' || me.alive || !spectating) return unit(viewId) || me;
        let v = unit(viewId);
        if (!v || !v.alive) {
            const alive = world.units.filter(u => u.kind === 'soldier' && u.alive);
            v = alive.find(u => u.team === me.team) || unit(me.lastHitBy) || alive[0] || me;
            if (v && !v.alive) v = alive[0] || me;
            viewId = v.id;
        }
        return v;
    }
    function viewTeam() { const v = viewUnit(); return v ? v.team : 0; }
    function seenIds(team) {
        const s = new Set();
        for (const u of world.units) if (u.kind === 'soldier' && u.team === team && u.alive && u.seen) for (const id of u.seen) s.add(id);
        return s;
    }

    // ---- events ----
    function handleEvents(seen, team) {
        const me = unit(localId), v = viewUnit(), F = C().feel;
        const visible = id => { const u = unit(id); return !!u && (u.team === team || seen.has(id)); };
        for (const e of world.events) {
            switch (e.t) {
                case 'shot': {
                    const local = e.id === localId, vis = visible(e.id);
                    Fx.shot(e, vis);
                    Figures.recoil(e.id);
                    const d = Math.hypot(e.x - v.x, e.z - v.z);
                    if (local || d < (e.suppressed ? 12 : 42)) Sfx.gun(e.sound, e.x, e.z, e.suppressed, local && state === 'play');
                    if (local && state === 'play') { WorldView.addTrauma(e.shake); WorldView.kick(Math.cos(e.aim), Math.sin(e.aim), e.kick * 2.2); }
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
                        WorldView.addTrauma(F.shakeHurt * M.clamp(e.dmg / 30, 0.3, 1));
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
                        if (e.killer === localId) { hitstop = Math.max(hitstop, e.ztype === 'brute' || gib && e.overkill > 40 ? F.hitstopHeavy : F.hitstopKill); WorldView.addTrauma(e.ztype === 'brute' ? 0.5 : F.shakeKill); }
                    } else {
                        Figures.die(e.id, e, false);
                        Fx.bodyPool(e.x, e.z, 1.2);
                        const victim = unit(e.id), killer = unit(e.killer);
                        const name = u => u ? `<b style="color:#${(C().teamColors[u.team] || 0xffffff).toString(16).padStart(6, '0')}">${u.name}</b>` : '';
                        const how = e.how === 'zone' ? '毒圈' : e.how === 'blast' ? '爆炸' : C().weapons[e.weapon]?.short || '';
                        Hud.killfeed(killer && killer !== victim ? `${name(killer)} <i>${how}</i> ${name(victim)}` : `${name(victim)} <i>${how || '阵亡'}</i>`);
                        if (e.killer === localId && state === 'play') { hitstop = F.hitstopHeavy; WorldView.addTrauma(0.3); Hud.announce('击杀', victim ? victim.name : '', 1.2); }
                        if (e.id === localId && state === 'play') onLocalDeath();
                    }
                    break;
                }
                case 'impact': Fx.impact(e); break;
                case 'noise': {
                    if (e.src === localId) { if (e.kind === 'step') Sfx.step(e.x, e.z, 'soldier', true); break; }
                    const d = Math.hypot(e.x - v.x, e.z - v.z);
                    if (d > e.range) break;
                    const src = unit(e.src);
                    if (e.kind === 'step') Sfx.step(e.x, e.z, 'soldier');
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
                case 'reload': if (e.id === localId) Sfx.reload(true); break;
                case 'empty': case 'swap': if (e.id === localId) Sfx.click(); break;
                case 'zoneShrink': if (state === 'play') { Hud.announce('安全区开始收缩', '尽快进入白圈内', 2.4); Sfx.alarm(); } break;
                case 'wave': Hud.announce(`第 ${e.n} 波`, `${e.count} 只僵尸来袭`, 2.6); Sfx.horn(); break;
                case 'waveClear': Hud.announce('本波清除', '补给已投放到附近', 2.4); break;
                case 'supply': Hud.ping(e.x, e.z, 'supply'); Fx.sparkle(e.x, e.z, 0xffe066); break;
                case 'explosion': {
                    Fx.explosion(e.x, e.z, e.radius, world.mode === 'zombie');
                    Sfx.explosion(e.x, e.z);
                    WorldView.addTrauma(M.clamp(1 - Math.hypot(e.x - v.x, e.z - v.z) / 16, 0, 0.9));
                    if (e.x !== undefined) hitstop = Math.max(hitstop, 0.05);
                    break;
                }
                case 'zspawn': Fx.emerge(e.x, e.z); break;
                case 'zswing': Sfx.swipe(e.x, e.z); break;
                case 'zroar': Sfx.roar(e.x, e.z); break;
                case 'zslam': { Fx.dust(e.x, e.z, e.wall ? 1.2 : 0.8); WorldView.addTrauma(M.clamp(0.6 - Math.hypot(e.x - v.x, e.z - v.z) / 20, 0, 0.6)); break; }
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

    function onLocalDeath() {
        slowmo = 1.2;
        WorldView.addTrauma(0.6);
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
        const me = unit(localId);
        let simDt = 0;
        if (!paused && !frozen) {
            if (state === 'play') {
                cmd = me.alive && !resultShown ? Input.command(me) : { ...Sim.IDLE };
                const ed = Input.takeEdges();
                pending.reload ||= ed.reload; pending.swap ||= ed.swap; pending.interact ||= ed.interact;
            }
            simDt = dt;
            if (hitstop > 0) { hitstop -= dt; simDt = 0; }
            else if (slowmo > 0) { slowmo -= dt; simDt *= 0.35; }
            loop.advance(simDt);
            if (state === 'demo' && world.over && world.time - (world.result?.time || 0) > 4) { demo(); return; }
        }
        const v = viewUnit(), team = v.team, seen = seenIds(team);
        handleEvents(seen, team);
        if (resultTimer > 0 && !paused) { resultTimer -= dt; if (resultTimer <= 0 && state === 'play') showResult(); }

        // Who and what may be drawn.
        const radar = me.alive && me.buffs.radar > 0 && state === 'play';
        const visible = u => u.team === team || (u.kind === 'soldier' && !u.alive) || seen.has(u.id) || (radar && u.alive);
        const alpha = loop.alpha();
        Figures.update(world, alpha, simDt, visible, state === 'play' ? localId : -1);
        const viewers = world.units.filter(u => u.kind === 'soldier' && u.alive && u.team === team).slice(0, 2)
            .map(u => ({ unit: u, x: M.lerp(u.px, u.x, alpha), z: M.lerp(u.pz, u.z, alpha), aim: u.id === localId && state === 'play' && cmd.aim !== null ? cmd.aim : u.aim }));
        WorldView.renderVision(world, viewers);
        Fx.update(world, alpha, dt, simDt, team);
        const fx = M.lerp(v.px, v.x, alpha), fz = M.lerp(v.pz, v.z, alpha);
        const aimDist = state === 'play' && v.id === localId ? Input.aimDist : 0.7;
        WorldView.updateCamera(fx, fz, v.id === localId && state === 'play' && cmd.aim !== null ? cmd.aim : v.aim, dt, aimDist);
        WorldView.setBushFade(v.inBush);
        Sfx.setListener(v.x, v.z);
        WorldView.render(world, dt);
        if (state === 'play') Hud.update(dt, world, v, me, seen);
    }

    // For the browser console: App.debug.world, App.debug.autopilot() lets a bot play you.
    const debug = {
        get world() { return world; },
        freeze(on = true) { frozen = on; },
        autopilot(on = true, difficulty = 'hard') { const me = unit(localId); me.isBot = on; me.brain = on ? Bot.brain(world, me, difficulty) : null; }
    };
    return { start, debug };
})();
