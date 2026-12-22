// The heads-up display: health and armour, weapon and ammo, healing, zone
// or wave status, minimap, kill feed, announcements, the crosshair (with a
// reload ring), hit markers, damage numbers, the direction of damage taken
// and of noises off screen. Works for both views: `view` in update() says
// which, and directions are measured from the screen centre in first person.
const Hud = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    const cache = {};
    let els = null, mini = null, miniBase = null, pings = [];
    const numbers = [], dirs = [], edges = [];
    let hmT = 0, hmKill = false, announceT = 0, toastT = 0, hurtT = 0, frame = 0;
    const RING = 2 * Math.PI * 15; // reload ring circumference (r = 15)

    function init() {
        els = {
            hud: $('hud'), top: $('hud-top'), status: $('status'), feed: $('killfeed'), annBig: document.querySelector('#announce .big'), annSmall: document.querySelector('#announce .small'),
            announce: $('announce'), hp: document.querySelector('.bar.hp i'), hpGhost: document.querySelector('.bar.hp b'), hpText: $('hp-num'),
            armor: document.querySelector('.bar.armor i'), armorWrap: document.querySelector('.bar.armor'), buffs: $('buffs'), noise: $('noise-ind'), noiseBar: document.querySelector('#noise-ind .meter i'), noiseText: document.querySelector('#noise-ind em'),
            wName: $('wpn-name'), wMods: $('wpn-mods'), ammoCur: $('ammo-cur'), ammoMax: $('ammo-max'), ammoMags: $('ammo-mags'), alt: $('wpn-alt'),
            prompt: $('prompt'), pick: $('btn-pick'), cross: $('crosshair'), xh: $('xh'), reloadRing: document.querySelector('#xh-reload circle.p'), hm: document.querySelector('#crosshair .hm'),
            vignette: $('vignette'), hurt: $('hurtflash'), toast: $('toast'), lockHint: $('lock-hint'), nades: $('wpn-nades'), scope: $('scope'), btnFrag: $('btn-frag'), btnSmoke: $('btn-smoke')
        };
        els.xh.innerHTML = Settings.crosshairHtml();
        els.reloadRing.style.strokeDasharray = `${RING}`;
        mini = $('minimap').getContext('2d');
        for (let i = 0; i < 24; i++) { const d = document.createElement('div'); d.className = 'num'; $('numbers').appendChild(d); numbers.push({ el: d, t: 0 }); }
        for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'dmgdir'; $('dmgdir').appendChild(d); dirs.push({ el: d, t: 0, a: 0 }); }
        for (let i = 0; i < 10; i++) { const d = document.createElement('div'); d.className = 'edge'; $('edges').appendChild(d); edges.push({ el: d, t: 0, x: 0, z: 0 }); }
        restyle();
    }
    // Crosshair look from the settings.
    function restyle() { if (els) Settings.styleCrosshair(els.xh); }
    function text(el, key, value) { if (cache[key] !== value) { cache[key] = value; el.textContent = value; } }
    function style(el, key, prop, value) { const k = key + prop; if (cache[k] !== value) { cache[k] = value; el.style[prop] = value; } }
    function show(on) { els.hud.hidden = !on; }
    const clock = t => { const s = Math.max(0, Math.ceil(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

    function reset(w) {
        for (const k in cache) delete cache[k];
        els.feed.innerHTML = ''; pings = [];
        for (const n of numbers) { n.t = 0; n.el.style.opacity = 0; }
        for (const d of dirs) { d.t = 0; d.el.style.opacity = 0; }
        for (const e of edges) { e.t = 0; e.el.style.opacity = 0; }
        announceT = 0; els.announce.style.opacity = 0;
        // Static minimap: walls, crates, bushes.
        const n = w.map.n, S = 3;
        miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = n * S;
        const g = miniBase.getContext('2d');
        g.fillStyle = '#12161c'; g.fillRect(0, 0, n * S, n * S);
        for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
            const t = w.map.tiles[z * n + x];
            if (t === GameMap.FLOOR) continue;
            g.fillStyle = t === GameMap.WALL ? '#6b7480' : t === GameMap.COVER ? '#5a4a34' : t === GameMap.BUSH ? '#2c4a28' : '#2a2520';
            g.fillRect(x * S, z * S, S, S);
        }
    }

    function announce(big, small = '', time = 2.4) {
        els.annBig.textContent = big; els.annSmall.textContent = small;
        announceT = time; els.announce.style.opacity = 1;
        els.announce.classList.remove('pop'); void els.announce.offsetWidth; els.announce.classList.add('pop');
    }
    function toast(msg) { els.toast.textContent = msg; toastT = 1.6; els.toast.style.opacity = 1; }
    function killfeed(html) {
        const d = document.createElement('div');
        d.innerHTML = html;
        els.feed.prepend(d);
        while (els.feed.children.length > 5) els.feed.lastChild.remove();
        setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 400); }, 5000);
    }
    function hitmarker(kill) { hmT = kill ? 0.35 : 0.16; hmKill = kill; }
    function number(x, z, dmg, kind) {
        let best = numbers[0];
        for (const n of numbers) if (n.t < best.t) best = n;
        best.t = 0.8; best.x = x + (Math.random() - 0.5) * 0.5; best.z = z; best.y = 1.9;
        best.el.textContent = Math.max(1, Math.round(dmg));
        best.el.className = 'num ' + kind;
    }
    // Damage taken from the direction (dx, dz) in the world.
    function damageFrom(dx, dz) {
        let best = dirs[0];
        for (const d of dirs) if (d.t < best.t) best = d;
        best.t = 1; best.a = Math.atan2(dz, dx);
        hurtT = 0.25;
    }
    // A heard noise; drawn on the minimap, and at the screen edge if off screen.
    function heard(x, z, kind) {
        pings.push({ x, z, kind, t: 1.6 });
        if (pings.length > 40) pings.shift();
        let best = edges[0];
        for (const e of edges) if (e.t < best.t) best = e;
        best.t = 1.2; best.x = x; best.z = z; best.kind = kind;
    }
    function ping(x, z, kind) { pings.push({ x, z, kind, t: kind === 'supply' ? 6 : 1.6 }); }

    const PING = { step: '#ffa040', shot: '#ff4040', shotQuiet: '#ff9a9a', zstep: '#9cff6a', groan: '#7cff4a', blast: '#ff9a40', supply: '#ffe066', pop: '#c8d4e0' };

    // Per frame. `v`: the soldier the screen follows, `me` the local one.
    // view: { fps, yaw, fov (vertical, radians), scoped (looking through a scope), round (online: '1/3', else null) }.
    function update(dt, w, v, me, visibleIds, view) {
        frame++;
        const u = me;
        // Health, armour, healing.
        style(els.hp, 'hp', 'width', `${(u.hp / u.maxHp) * 100}%`);
        style(els.hpGhost, 'hpg', 'width', `${(Math.min(u.maxHp, u.hp + u.heal) / u.maxHp) * 100}%`);
        text(els.hpText, 'hpt', String(Math.ceil(u.hp)));
        style(els.armor, 'ar', 'width', `${(u.armor / C().unit.maxArmor) * 100}%`);
        style(els.armorWrap, 'arw', 'opacity', u.armor > 0 ? '1' : '0.35');
        const layers = Math.ceil(u.armor / C().items.armor.armor - 1e-6);
        const buffs = (layers > 0 ? `<span style="--k:#7ab8ff">护甲 +${layers}</span>` : '') + (u.heal > 0 ? '<span style="--k:#6fe08a">治疗中</span>' : '');
        if (cache.buffs !== buffs) { cache.buffs = buffs; els.buffs.innerHTML = buffs; }
        els.status.classList.toggle('low', u.alive && u.hp / u.maxHp < 0.35);
        // Footsteps: the meter fills with how far they carry now (silent at sneaking speed or slower).
        const loud = u.alive ? Sim.stepLoudness(u.speedNow) : 0;
        style(els.noiseBar, 'nb', 'width', `${Math.round(loud * 100)}%`);
        text(els.noiseText, 'noise', !u.alive ? '' : loud > 0 ? `${Math.round(C().hearing.stepRange * loud)} m 可闻` : u.speedNow > 0.3 ? '静步 · 无声' : '静止');
        els.noise.className = loud > 0 ? 'loud' : 'quiet';

        // Weapon: magazine / reserve.
        const wpn = u.weapons[u.cur], s = wpn.s, res = Weapons.reserve(u, wpn);
        text(els.wName, 'wn', s.name);
        const mods = Weapons.SLOTS.filter(k => wpn.mods[k]).map(k => `<i class="lv${Weapons.level(wpn, k)}">${Weapons.modShort(k, wpn.mods[k])}+${Weapons.level(wpn, k)}</i>`).join('');
        if (cache.wm !== mods) { cache.wm = mods; els.wMods.innerHTML = mods; }
        text(els.ammoCur, 'ac', String(wpn.ammo));
        text(els.ammoMax, 'am', res === Infinity ? '/ ∞' : `/ ${res}`);
        els.ammoCur.classList.toggle('low', wpn.ammo <= Math.ceil(s.mag * 0.25));
        els.ammoMax.classList.toggle('low', res !== Infinity && res < s.mag);
        // Reserve magazines: one fills the standard magazine of whichever gun is in hand.
        text(els.ammoMags, 'amg', s.free ? '' : `备用弹匣 ${(Math.floor(u.mags * 10 + 1e-6) / 10).toFixed(1)}`);
        const other = u.weapons[1 - u.cur];
        const key = Input.touch ? '' : u.cur === 0 ? '[2] ' : '[1] ';
        text(els.alt, 'alt', other ? `${key}${other.s.short} ${other.ammo}${Weapons.reserve(u, other) === Infinity ? '' : ' / ' + Weapons.reserve(u, other)}` : '主武器：空（地上捡）');

        // Grenades left.
        const N = C().nades, nk = Input.touch ? ['', ''] : ['[G] ', '[T] '];
        const nd = Nades.KINDS.map((k, i) => `<span class="${u.nades[k] > 0 ? '' : 'none'}">${nk[i]}${N[k].short} <b>${u.nades[k]}</b></span>`).join('');
        if (cache.nd !== nd) { cache.nd = nd; els.nades.innerHTML = nd; }
        Nades.KINDS.forEach((k, i) => { const b = i ? els.btnSmoke : els.btnFrag, t = `${N[k].short.slice(-2)}|${u.nades[k]}`; if (cache['b' + k] !== t) { cache['b' + k] = t; b.innerHTML = `${N[k].short}<em>${u.nades[k]}</em>`; b.classList.toggle('none', !(u.nades[k] > 0)); } });

        // Pick-up prompt.
        const p = u.alive ? Sim.nearestInteract(w, u) : null;
        const pt = p ? `${Input.touch ? '' : '[E] '}拾取 ${Sim.pickupLabel(p)}${p.kind === 'weapon' ? (u.weapons[0] ? '（替换主武器）' : '（主武器）') : p.kind === 'mod' ? (wpn.mods[p.slot] === p.mod ? `（${s.short} 升到 +${Math.min(Weapons.MAX_LEVEL, Weapons.level(wpn, p.slot) + (p.level || 1))}）` : `（装到 ${s.short} · ${C().modSlots[p.slot]}）`) : ''}` : '';
        text(els.prompt, 'pr', Input.touch ? '' : pt);
        els.pick.hidden = !p;
        if (p) text(els.pick, 'pk', `拾取 ${p.kind === 'weapon' ? p.weapon.s.short : Sim.pickupLabel(p)}`);

        // Top centre: cells of [label, value, class].
        let cells = [];
        if (w.zone) {
            const z = w.zone, alive = new Set(w.units.filter(x => x.kind === 'soldier' && x.alive).map(x => x.team)).size;
            cells = [
                [w.mode === 'duo' ? '存活队伍' : '存活', alive],
                z.state === 'wait' ? ['安全区收缩倒计时', clock(z.t), 'main' + (z.t < 6 ? ' warn' : '')]
                    : z.state === 'shrink' ? ['安全区收缩中', clock(z.t), 'main warn'] : ['安全区', '已闭合', 'main warn'],
                ['击杀', u.stats.kills]
            ];
            // An online match: which round this is.
            if (view.round) cells.unshift(['局', view.round]);
        } else if (w.waves) {
            const W = w.waves;
            cells = [
                ['波次', W.n || '—'],
                W.state === 'break' ? ['下一波', clock(W.t), 'main' + (W.t < 4 ? ' warn' : '')] : ['剩余僵尸', W.left, 'main'],
                ['击杀', W.kills], ['得分', W.score]
            ];
        }
        else if (w.range) {
            const r = Range.report(w);
            cells = [['命中率', r.shots ? `${Math.round(r.accuracy * 100)}%` : '—'], ['每秒伤害', r.dps ? Math.round(r.dps) : '—', 'main'], ['总伤害', Math.round(r.damage)], ['击倒', r.downs]];
        }
        const top = cells.map(([k, v, c]) => `<div class="cell ${c || ''}"><small>${k}</small><b>${v}</b></div>`).join('');
        if (cache.top !== top) { cache.top = top; els.top.innerHTML = top; }

        // Vignettes.
        const low = u.alive && u.hp / u.maxHp < 0.35, outside = w.zone && u.alive && !Zone.inside(w.zone, u.x, u.z);
        els.vignette.className = low ? 'low' : outside ? 'zone' : '';
        hurtT = Math.max(0, hurtT - dt);
        style(els.hurt, 'hurt', 'opacity', String(hurtT * 2.4));
        toastT = Math.max(0, toastT - dt);
        if (toastT <= 0) style(els.toast, 'toast', 'opacity', '0'); else cache.toastopacity = '';
        announceT -= dt;
        if (announceT <= 0) style(els.announce, 'ann', 'opacity', '0'); else cache.annopacity = '';
        els.scope.hidden = !(view.fps && view.scoped && u.alive);
        els.lockHint.hidden = !(view.fps && !Input.touch && !Input.locked && u.alive);

        crosshair(dt, u, view);
        floating(dt, v, view);
        if (frame % 2 === 0) minimap(w, v, u, visibleIds);
    }

    // The crosshair: '+' arms that open with the spread, and a ring that fills while reloading.
    // Top-down it sits on the mouse; first person at the centre; on a phone from above only the ring shows, round you.
    function crosshair(dt, u, view) {
        const wpn = u.weapons[u.cur], s = wpn.s;
        const touchTop = Input.touch && !view.fps, on = u.alive && (!touchTop || wpn.reloadT > 0);
        els.cross.style.display = on ? 'block' : 'none';
        if (!on) return;
        const spread = Weapons.spread(u, wpn);
        let x, y, gap;
        if (view.fps) {
            x = innerWidth / 2; y = innerHeight / 2;
            gap = (Math.tan(spread) / Math.tan(view.fov / 2)) * (innerHeight / 2);
        } else if (touchTop) {
            const p = WorldView.project(u.x, 1, u.z); x = p.x; y = p.y; gap = 0;
        } else {
            const m = Input.mouse; x = m.x; y = m.y;
            const g = WorldView.screenToGround(x, y, 1.1), d = g ? Math.hypot(g.x - u.x, g.z - u.z) : 5;
            gap = (d * Math.tan(spread)) / WorldView.metresPerPixel();
        }
        els.cross.style.transform = `translate(${x}px, ${y}px)`;
        els.cross.classList.toggle('ringonly', touchTop || !!view.scoped);
        els.xh.style.setProperty('--gap', `${Math.max(4, Math.min(80, gap))}px`);
        const reloading = wpn.reloadT > 0;
        els.cross.classList.toggle('reloading', reloading);
        if (reloading) {
            // Shell by shell: the ring shows how full the gun is; otherwise the time left.
            const done = s.shell ? (wpn.ammo + (wpn.reloadStage === 'shell' ? 1 - wpn.reloadT / s.reload : 0)) / s.mag : 1 - wpn.reloadT / (wpn.reloadDur || s.reload);
            els.reloadRing.style.strokeDashoffset = `${RING * (1 - M.clamp(done, 0, 1))}`;
        }
        hmT = Math.max(0, hmT - dt);
        els.hm.style.opacity = hmT > 0 ? '1' : '0';
        els.hm.classList.toggle('kill', hmKill);
        els.hm.style.transform = `translate(-50%, -50%) scale(${1 + hmT * 1.5})`;
    }

    // Screen angle (0 = right, clockwise) from the player toward a world point.
    function screenAngle(view, v, x, z, c) {
        if (view.fps) return M.angleDiff(view.yaw, Math.atan2(z - v.z, x - v.x)) - Math.PI / 2;
        const p = WorldView.project(x, 0, z);
        return Math.atan2(p.y - c.y, p.x - c.x);
    }
    function floating(dt, v, view) {
        for (const n of numbers) {
            if (n.t <= 0) continue;
            n.t -= dt; n.y += dt * 1.6;
            const p = WorldView.project(n.x, n.y, n.z);
            n.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${n.t > 0.65 ? 1.35 : 1})`;
            n.el.style.opacity = p.front ? Math.min(1, n.t * 3) : 0;
        }
        const c = view.fps || !v ? { x: innerWidth / 2, y: innerHeight / 2 } : WorldView.project(v.x, 1, v.z);
        for (const d of dirs) {
            if (d.t <= 0) { if (d.el.style.opacity !== '0') d.el.style.opacity = 0; continue; }
            d.t -= dt;
            const a = view.fps ? M.angleDiff(view.yaw, d.a) : d.a + Math.PI / 2;
            d.el.style.transform = `translate(${c.x}px, ${c.y}px) rotate(${a}rad)`;
            d.el.style.opacity = Math.min(1, d.t * 1.5);
        }
        const pad = 34, W = innerWidth, H = innerHeight;
        for (const e of edges) {
            if (e.t <= 0) { if (e.el.style.opacity !== '0') e.el.style.opacity = 0; continue; }
            e.t -= dt;
            let px, py, ang;
            if (view.fps) {
                // First person: always a ring of arrows round the centre.
                ang = screenAngle(view, v, e.x, e.z, c);
                const R = Math.min(W, H) * 0.3;
                px = c.x + Math.cos(ang) * R; py = c.y + Math.sin(ang) * R;
            } else {
                const p = WorldView.project(e.x, 0, e.z);
                if (p.x > pad && p.x < W - pad && p.y > pad && p.y < H - pad) { e.el.style.opacity = 0; continue; }
                ang = Math.atan2(p.y - c.y, p.x - c.x);
                // Slide along the ray from the player until it meets the padded screen edge.
                const kx = Math.cos(ang) > 0 ? (W - pad - c.x) / Math.cos(ang) : (pad - c.x) / Math.cos(ang);
                const ky = Math.sin(ang) > 0 ? (H - pad - c.y) / Math.sin(ang) : (pad - c.y) / Math.sin(ang);
                const k = Math.min(Math.abs(kx), Math.abs(ky));
                px = c.x + Math.cos(ang) * k; py = c.y + Math.sin(ang) * k;
            }
            e.el.style.transform = `translate(${px}px, ${py}px) rotate(${ang}rad)`;
            e.el.style.opacity = Math.min(1, e.t * 1.6);
            e.el.style.setProperty('--c', PING[e.kind] || '#ffa040');
        }
    }

    function minimap(w, view, me, visibleIds) {
        const g = mini, size = g.canvas.width, n = w.map.n, k = size / n;
        g.drawImage(miniBase, 0, 0, size, size);
        if (w.zone) {
            const z = w.zone;
            g.save();
            g.fillStyle = 'rgba(200,30,50,0.35)';
            g.beginPath(); g.rect(0, 0, size, size); g.arc(z.cx * k, z.cz * k, Math.max(0, z.r) * k, 0, Math.PI * 2, true); g.fill('evenodd');
            g.restore();
            g.strokeStyle = 'rgba(255,90,110,0.9)'; g.lineWidth = 1.5;
            g.beginPath(); g.arc(z.cx * k, z.cz * k, Math.max(0, z.r) * k, 0, Math.PI * 2); g.stroke();
            if (z.state === 'wait' && z.to < z.r) { g.strokeStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(z.cx * k, z.cz * k, z.to * k, 0, Math.PI * 2); g.stroke(); }
        }
        for (let i = pings.length - 1; i >= 0; i--) {
            const p = pings[i];
            p.t -= 0.033;
            if (p.t <= 0) { pings.splice(i, 1); continue; }
            g.globalAlpha = Math.min(1, p.t);
            g.fillStyle = PING[p.kind] || '#ffa040';
            g.beginPath(); g.arc(p.x * k, p.z * k, p.kind === 'shot' || p.kind === 'supply' ? 3.5 : 2.2, 0, Math.PI * 2); g.fill();
        }
        g.globalAlpha = 1;
        for (const u of w.units) {
            if (!u.alive) continue;
            const mine = view && u.team === view.team;
            if (!mine && !visibleIds.has(u.id)) continue;
            g.fillStyle = mine ? (u.id === me.id ? '#ffffff' : '#5aa8ff') : u.kind === 'zombie' ? '#8cff5a' : '#ff4a4a';
            const r = u.kind === 'zombie' ? (u.ztype === 'brute' ? 3 : 1.8) : 2.8;
            if (mine) {
                g.save(); g.translate(u.x * k, u.z * k); g.rotate(u.aim);
                g.beginPath(); g.moveTo(5, 0); g.lineTo(-3.5, 3); g.lineTo(-3.5, -3); g.closePath(); g.fill();
                g.restore();
            } else { g.beginPath(); g.arc(u.x * k, u.z * k, r, 0, Math.PI * 2); g.fill(); }
        }
    }

    return { init, show, reset, update, restyle, announce, toast, killfeed, hitmarker, number, damageFrom, heard, ping };
})();
