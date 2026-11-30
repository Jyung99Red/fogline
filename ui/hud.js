// The heads-up display: health and armour, weapon and ammo, buffs, zone
// or wave status, minimap, kill feed, announcements, hit markers, damage
// numbers, the direction of damage taken and of noises off screen.
const Hud = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    const cache = {};
    let els = null, mini = null, miniBase = null, pings = [], world = null;
    const numbers = [], dirs = [], edges = [];
    let hmT = 0, hmKill = false, announceT = 0, toastT = 0, hurtT = 0, frame = 0;

    function init() {
        els = {
            hud: $('hud'), mode: $('mode-line'), zone: $('zone-line'), feed: $('killfeed'), annBig: document.querySelector('#announce .big'), annSmall: document.querySelector('#announce .small'),
            announce: $('announce'), hp: document.querySelector('.bar.hp i'), hpGhost: document.querySelector('.bar.hp b'), hpText: document.querySelector('.bar.hp span'),
            armor: document.querySelector('.bar.armor i'), armorWrap: document.querySelector('.bar.armor'), buffs: $('buffs'), noise: $('noise-ind'),
            wName: $('wpn-name'), wMods: $('wpn-mods'), ammoCur: $('ammo-cur'), ammoMax: $('ammo-max'), reload: document.querySelector('#reload-bar i'), reloadWrap: $('reload-bar'), alt: $('wpn-alt'),
            prompt: $('prompt'), pick: $('btn-pick'), cross: $('crosshair'), ring: document.querySelector('#crosshair .ring'), hm: document.querySelector('#crosshair .hm'),
            vignette: $('vignette'), hurt: $('hurtflash'), toast: $('toast')
        };
        mini = $('minimap').getContext('2d');
        for (let i = 0; i < 24; i++) { const d = document.createElement('div'); d.className = 'num'; $('numbers').appendChild(d); numbers.push({ el: d, t: 0 }); }
        for (let i = 0; i < 6; i++) { const d = document.createElement('div'); d.className = 'dmgdir'; $('dmgdir').appendChild(d); dirs.push({ el: d, t: 0, a: 0 }); }
        for (let i = 0; i < 10; i++) { const d = document.createElement('div'); d.className = 'edge'; $('edges').appendChild(d); edges.push({ el: d, t: 0, x: 0, z: 0 }); }
    }
    function text(el, key, value) { if (cache[key] !== value) { cache[key] = value; el.textContent = value; } }
    function style(el, key, prop, value) { const k = key + prop; if (cache[k] !== value) { cache[k] = value; el.style[prop] = value; } }
    function show(on) { els.hud.hidden = !on; }

    function reset(w) {
        world = w;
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

    const BUFF = { speed: ['加速', '#ffd84a'], rage: ['狂暴', '#ff5a4a'], radar: ['雷达', '#4ae8ff'], silent: ['静音', '#b46cff'] };
    const PING = { step: '#ffa040', shot: '#ff4040', shotQuiet: '#ff9a9a', zstep: '#9cff6a', groan: '#7cff4a', blast: '#ff9a40', supply: '#ffe066' };

    // Per frame. `view` is the soldier the screen follows, `me` the local one.
    function update(dt, w, view, me, visibleIds) {
        frame++;
        const u = me;
        // Health, armour, buffs.
        style(els.hp, 'hp', 'width', `${(u.hp / u.maxHp) * 100}%`);
        style(els.hpGhost, 'hpg', 'width', `${(Math.min(u.maxHp, u.hp + u.heal) / u.maxHp) * 100}%`);
        text(els.hpText, 'hpt', String(Math.ceil(u.hp)));
        style(els.armor, 'ar', 'width', `${(u.armor / C().unit.maxArmor) * 100}%`);
        style(els.armorWrap, 'arw', 'opacity', u.armor > 0 ? '1' : '0.35');
        const buffs = Object.entries(u.buffs).filter(([, t]) => t > 0).map(([k, t]) => `<span style="--c:${BUFF[k][1]}">${BUFF[k][0]} ${Math.ceil(t)}</span>`).join('') + (u.heal > 0 ? '<span style="--c:#5ee07a">治疗中</span>' : '');
        if (cache.buffs !== buffs) { cache.buffs = buffs; els.buffs.innerHTML = buffs; }
        const loud = u.alive && u.speedNow > C().unit.sneakSpeed * 1.12 && !(u.buffs.silent > 0);
        const nz = !u.alive ? '' : loud ? '● 奔跑 · 脚步可被听见' : u.speedNow > 0.3 ? '○ 静步 · 无声' : '';
        text(els.noise, 'noise', nz);
        els.noise.className = loud ? 'loud' : 'quiet';

        // Weapon.
        const wpn = u.weapons[u.cur], s = wpn.s;
        text(els.wName, 'wn', s.name);
        const mods = Weapons.SLOTS.filter(k => wpn.mods[k]).map(k => `<i>${Weapons.modShort(k, wpn.mods[k])}</i>`).join('');
        if (cache.wm !== mods) { cache.wm = mods; els.wMods.innerHTML = mods; }
        text(els.ammoCur, 'ac', String(wpn.ammo));
        text(els.ammoMax, 'am', `/ ${s.mag}`);
        els.ammoCur.classList.toggle('low', wpn.ammo <= Math.ceil(s.mag * 0.25));
        style(els.reloadWrap, 'rw', 'opacity', wpn.reloadT > 0 ? '1' : '0');
        if (wpn.reloadT > 0) style(els.reload, 'rl', 'width', `${(1 - wpn.reloadT / s.reload) * 100}%`);
        const other = u.weapons[1 - u.cur];
        text(els.alt, 'alt', `${Input.touch ? '' : u.cur === 0 ? '[2] ' : '[1] '}${other.s.short} ${other.ammo}/${other.s.mag}`);

        // Pick-up prompt.
        const p = u.alive ? Sim.nearestInteract(w, u) : null;
        const pt = p ? `${Input.touch ? '' : '[E] '}拾取 ${Sim.pickupLabel(p)}${p.kind === 'weapon' ? '（替换主武器）' : p.kind === 'mod' ? `（${C().modSlots[p.slot]}）` : ''}` : '';
        text(els.prompt, 'pr', pt);
        els.pick.hidden = !p;

        // Top-left status.
        if (w.zone) {
            const z = w.zone, alive = new Set(w.units.filter(x => x.kind === 'soldier' && x.alive).map(x => x.team)).size;
            text(els.mode, 'ml', `${w.mode === 'duo' ? '存活队伍' : '存活'} ${alive}  ·  击杀 ${u.stats.kills}`);
            const zt = z.state === 'wait' ? `安全区 ${Math.ceil(z.t)} 秒后收缩` : z.state === 'shrink' ? '安全区收缩中' : '安全区已闭合';
            text(els.zone, 'zl', zt);
            els.zone.classList.toggle('warn', z.state === 'shrink' || (z.state === 'wait' && z.t < 6));
        } else if (w.waves) {
            const W = w.waves;
            text(els.mode, 'ml', W.n ? `第 ${W.n} 波  ·  剩余 ${W.left}` : '准备');
            text(els.zone, 'zl', W.state === 'break' ? `下一波 ${Math.ceil(W.t)} 秒` : `击杀 ${W.kills}  ·  得分 ${W.score}`);
            els.zone.classList.toggle('warn', W.state === 'break' && W.t < 4);
        }

        // Vignettes.
        const low = u.alive && u.hp / u.maxHp < 0.35, outside = w.zone && u.alive && !Zone.inside(w.zone, u.x, u.z);
        els.vignette.className = low ? 'low' : outside ? 'zone' : '';
        hurtT = Math.max(0, hurtT - dt);
        style(els.hurt, 'hurt', 'opacity', String(hurtT * 2.4));
        toastT = Math.max(0, toastT - dt);
        if (toastT <= 0) style(els.toast, 'toast', 'opacity', '0'); else cache.toastopacity = '';

        announceT -= dt;
        if (announceT <= 0) style(els.announce, 'ann', 'opacity', '0'); else cache.annopacity = '';

        crosshair(dt, u);
        floating(dt, view);
        if (frame % 2 === 0) minimap(w, view, u, visibleIds);
    }

    function crosshair(dt, u) {
        const on = !Input.touch && u.alive;
        els.cross.style.display = on ? 'block' : 'none';
        if (!on) return;
        const m = Input.mouse;
        els.cross.style.transform = `translate(${m.x}px, ${m.y}px)`;
        const wpn = u.weapons[u.cur], s = wpn.s, g = WorldView.screenToGround(m.x, m.y, 1.1);
        const d = g ? Math.hypot(g.x - u.x, g.z - u.z) : 5;
        const spread = s.spread + s.moveSpread * Math.min(1, u.speedNow / C().unit.runSpeed) + wpn.bloom;
        const px = Math.max(7, (d * Math.tan(spread)) / WorldView.metresPerPixel());
        els.ring.style.width = els.ring.style.height = `${px * 2}px`;
        els.cross.classList.toggle('reloading', wpn.reloadT > 0);
        hmT = Math.max(0, hmT - dt);
        els.hm.style.opacity = hmT > 0 ? '1' : '0';
        els.hm.classList.toggle('kill', hmKill);
        els.hm.style.transform = `translate(-50%, -50%) scale(${1 + hmT * 1.5})`;
    }

    function floating(dt, view) {
        for (const n of numbers) {
            if (n.t <= 0) continue;
            n.t -= dt; n.y += dt * 1.6;
            const p = WorldView.project(n.x, n.y, n.z);
            n.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${n.t > 0.65 ? 1.35 : 1})`;
            n.el.style.opacity = Math.min(1, n.t * 3);
        }
        const c = view ? WorldView.project(view.x, 1, view.z) : { x: innerWidth / 2, y: innerHeight / 2 };
        for (const d of dirs) {
            if (d.t <= 0) { if (d.el.style.opacity !== '0') d.el.style.opacity = 0; continue; }
            d.t -= dt;
            d.el.style.transform = `translate(${c.x}px, ${c.y}px) rotate(${d.a + Math.PI / 2}rad)`;
            d.el.style.opacity = Math.min(1, d.t * 1.5);
        }
        const pad = 34, W = innerWidth, H = innerHeight;
        for (const e of edges) {
            if (e.t <= 0) { if (e.el.style.opacity !== '0') e.el.style.opacity = 0; continue; }
            e.t -= dt;
            const p = WorldView.project(e.x, 0, e.z);
            const on = p.x > pad && p.x < W - pad && p.y > pad && p.y < H - pad;
            if (on) { e.el.style.opacity = 0; continue; }
            const ang = Math.atan2(p.y - c.y, p.x - c.x);
            // Slide along the ray from the player until it meets the padded screen edge.
            const kx = Math.cos(ang) > 0 ? (W - pad - c.x) / Math.cos(ang) : (pad - c.x) / Math.cos(ang);
            const ky = Math.sin(ang) > 0 ? (H - pad - c.y) / Math.sin(ang) : (pad - c.y) / Math.sin(ang);
            const k = Math.min(Math.abs(kx), Math.abs(ky));
            e.el.style.transform = `translate(${c.x + Math.cos(ang) * k}px, ${c.y + Math.sin(ang) * k}px) rotate(${ang}rad)`;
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
        const radar = me.alive && me.buffs.radar > 0;
        for (const u of w.units) {
            if (!u.alive) continue;
            const mine = view && u.team === view.team;
            if (!mine && !visibleIds.has(u.id) && !radar) continue;
            g.fillStyle = mine ? (u.id === me.id ? '#ffffff' : '#5aa8ff') : u.kind === 'zombie' ? '#8cff5a' : '#ff4a4a';
            const r = u.kind === 'zombie' ? (u.ztype === 'brute' ? 3 : 1.8) : 2.8;
            if (mine) {
                g.save(); g.translate(u.x * k, u.z * k); g.rotate(u.aim);
                g.beginPath(); g.moveTo(5, 0); g.lineTo(-3.5, 3); g.lineTo(-3.5, -3); g.closePath(); g.fill();
                g.restore();
            } else { g.beginPath(); g.arc(u.x * k, u.z * k, r, 0, Math.PI * 2); g.fill(); }
        }
    }

    return { init, show, reset, update, announce, toast, killfeed, hitmarker, number, damageFrom, heard, ping };
})();
