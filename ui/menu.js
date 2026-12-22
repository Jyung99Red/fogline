// The title screen: tabs down the left, each showing the current choice,
// and the open tab's page on the right: the mode (bot difficulty and map),
// the gunsmith, and online play (ui/online.js; while a room is open the big
// button is the room's). The gunsmith
// keeps one set of attachments per gun: the pistol's are used in every
// mode (PvP starts with the pistol only); the starred primary is carried
// into zombie mode and the practice range. Choices are kept in localStorage when the browser allows.
const Menu = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    const KEY = 'fogline.menu.v2', OLD = 'fogline.menu.v1';
    const GUNS = () => ['pistol', ...C().primaries];
    const TABS = ['mode', 'smith', 'online'];
    let st = { mode: 'ffa', difficulty: 'normal', map: 'medium', tab: 'pistol', open: 'mode', loadout: { primary: 'rifle', mods: {} } }, onStart = () => {};
    let focus = null; // the attachment slot last touched: its effect is described under the slots

    function load() {
        try {
            const s = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (s) { st = { ...st, ...s, loadout: { primary: s.loadout?.primary || 'rifle', mods: { ...(s.loadout?.mods || {}) } } }; return; }
            // The first version kept a single primary and its attachments.
            const o = JSON.parse(localStorage.getItem(OLD) || 'null');
            if (o && C().weapons[o.loadout?.type]) st = { ...st, mode: o.mode || st.mode, difficulty: o.difficulty || st.difficulty, loadout: { primary: o.loadout.type, mods: { [o.loadout.type]: { ...o.loadout.mods } } } };
        } catch (_) { /* storage unavailable: defaults */ }
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) { /* ignore */ } }

    function init(opts) {
        onStart = opts.onStart;
        load();
        if (!GUNS().includes(st.tab)) st.tab = 'pistol';
        if (!C().maps[st.map] || C().maps[st.map].hidden) st.map = 'medium';
        if (!TABS.includes(st.open)) st.open = 'mode'; // (drawers could all be folded)
        document.querySelectorAll('#menu .mode').forEach(b => b.addEventListener('click', () => { st.mode = b.dataset.mode; save(); Sfx.unlock(); Sfx.ui(); render(); }));
        document.querySelectorAll('#diff button').forEach(b => b.addEventListener('click', () => { st.difficulty = b.dataset.v; save(); Sfx.unlock(); Sfx.ui(); render(); }));
        document.querySelectorAll('#map button').forEach(b => b.addEventListener('click', () => { st.map = b.dataset.v; save(); Sfx.unlock(); Sfx.ui(); render(); }));
        $('btn-start').addEventListener('click', () => {
            Sfx.unlock(); save();
            if (onlineButton()) { Online.primary(); return; }
            onStart({ mode: st.mode, difficulty: st.difficulty, map: st.map, loadout: JSON.parse(JSON.stringify(st.loadout)) });
        });
        $('btn-menu-settings').addEventListener('click', () => { Sfx.unlock(); Sfx.ui(); Settings.open(); });
        $('btn-help').addEventListener('click', () => { Sfx.unlock(); Sfx.ui(); $('help').hidden = false; });
        $('btn-help-close').addEventListener('click', () => { Sfx.ui(); $('help').hidden = true; });
        document.querySelectorAll('#menu .tab').forEach(t => t.addEventListener('click', () => {
            if (st.open === t.dataset.dr) return;
            st.open = t.dataset.dr; save(); Sfx.unlock(); Sfx.ui(); render();
        }));
        render();
    }

    // Stat rows: [name, base, now, label], `base` without attachments and `now` with
    // them, each 0..1 and higher is better. Ratings against the best gun use the
    // same scale for both (and stretch it when attachments go past that gun).
    function bars(type, mods) {
        const b = Weapons.stats(type, {}), s = Weapons.stats(type, mods), all = GUNS().map(t => Weapons.stats(t, {}));
        const dps = x => (x.dmg * x.pellets) / x.interval;
        const rel = f => { const top = Math.max(f(s), ...all.map(f)); return [f(b) / top, f(s) / top]; };
        const reloadTime = x => (x.shell ? x.reloadStart + x.mag * x.reload : x.reload);
        const inacc = x => x.spread + x.bloomMax * 0.5, worst = Math.max(...all.map(inacc), inacc(s));
        const vision = x => (C().vision.range * x.visionRange) / 25;
        return [
            ['伤害', ...rel(x => x.dmg * x.pellets), `${Math.round(s.dmg)}${s.pellets > 1 ? '×' + s.pellets : ''}`],
            ['射速', ...rel(x => 1 / x.interval), `${Math.round(60 / s.interval)}/分`],
            ['火力', ...rel(dps), `${Math.round(dps(s))}/秒`],
            ['精准', 1 - Math.min(1, inacc(b) / worst), 1 - Math.min(1, inacc(s) / worst), `${(s.spread / M.DEG).toFixed(1)}°`],
            ['射程', ...rel(x => x.range), `${Math.round(s.range)}m`],
            ['弹匣', ...rel(x => x.mag), s.free ? `${s.mag} · 弹药无限` : `${s.mag}`],
            // A shell-by-shell gun is rated by a full reload from empty.
            // (with rounds left / from empty)
            ['换弹', 1 - reloadTime(b) / 3.5, 1 - reloadTime(s) / 3.5, s.shell ? `逐发 ${s.reload.toFixed(2)}s` : `${s.reload.toFixed(1)} / ${(s.reload * s.emptyK).toFixed(1)}s`],
            ['视野', vision(b), vision(s), `${Math.round(C().vision.range * s.visionRange)}m / ${Math.round(C().vision.fov * s.visionFov)}°`],
            ['隐蔽', 1.08 - b.noise / C().hearing.shotRange, 1.08 - s.noise / C().hearing.shotRange, `枪声 ${Math.round(s.noise)}m`]
        ];
    }

    function render() {
        document.querySelectorAll('#menu .mode').forEach(b => b.classList.toggle('on', b.dataset.mode === st.mode));
        document.querySelectorAll('#diff button').forEach(b => b.classList.toggle('on', b.dataset.v === st.difficulty));
        document.querySelectorAll('#map button').forEach(b => b.classList.toggle('on', b.dataset.v === st.map));
        $('diff-grp').style.visibility = st.mode === 'zombie' || st.mode === 'range' ? 'hidden' : ''; // ('' inherits: hidden with its tab)
        $('map-grp').style.visibility = st.mode === 'range' ? 'hidden' : '';
        document.querySelectorAll('#menu .tab, #menu .pane').forEach(d => d.classList.toggle('open', d.dataset.dr === st.open));
        const lo = st.loadout, tab = st.tab;
        const mods = lo.mods[tab] || (lo.mods[tab] = {});
        const modList = t => Weapons.SLOTS.filter(k => lo.mods[t]?.[k]).map(k => Weapons.modShort(k, lo.mods[t][k])).join(' · ') || '无配件';
        // The tabs: what is chosen now.
        const pick = sel => document.querySelector(sel)?.textContent || '';
        $('sum-mode').textContent = pick(`#menu .mode[data-mode="${st.mode}"] b`) + (st.mode === 'range' ? ' · 没有敌人' : (st.mode === 'zombie' ? '' : ` · AI ${pick(`#diff button[data-v="${st.difficulty}"]`)}`) + ` · ${C().maps[st.map].name}`);
        $('sum-smith').innerHTML = `<em>★</em>${C().weapons[lo.primary].short} <i>${modList(lo.primary)}</i><span>${C().weapons.pistol.short} <i>${modList('pistol')}</i></span>`;
        // The guns top to bottom: short name and class, and the attachments each one has.
        $('smith-guns').innerHTML = GUNS().map(t => {
            const g = C().weapons[t], kind = g.name.split(' ').slice(1).join(' ') || g.name;
            return `<button data-t="${t}" class="${t === tab ? 'on' : ''}"><span class="gn"><b>${t === lo.primary ? '<em>★</em>' : ''}${g.short}</b><small>${kind}</small></span><span class="gm">${modList(t)}</span></button>`;
        }).join('');
        $('smith-guns').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            st.tab = b.dataset.t; focus = null;
            // Picking a primary to work on also makes it the one carried into zombie mode.
            if (st.tab !== 'pistol') lo.primary = st.tab;
            save(); Sfx.ui(); render();
        }));
        $('smith-note').textContent = tab === 'pistol'
            ? 'PvP 开局只有手枪，主武器在地图上捡 · 弹药无限'
            : '★ 僵尸模式和训练场携带这把 · PvP 捡到的枪不套用这里的配件';
        if (!focus || !mods[focus]) focus = Weapons.SLOTS.find(k => mods[k]) || null;
        $('smith-slots').innerHTML = Weapons.SLOTS.map(slot => {
            const opts = Object.entries(C().mods[slot]);
            return `<div class="slot${slot === focus ? ' focus' : ''}"><label>${C().modSlots[slot]}</label><div class="opts">` +
                `<button data-s="${slot}" data-m="" class="none ${!mods[slot] ? 'on' : ''}">无</button>` +
                // (the full name, and the short one for narrow phones)
                opts.map(([id, m]) => `<button data-s="${slot}" data-m="${id}" class="${mods[slot] === id ? 'on' : ''}" title="+1：${Weapons.describe(slot, id, 1)}"><span class="mn">${m.name}</span><span class="ms">${m.short}</span></button>`).join('') +
                `</div></div>`;
        }).join('');
        $('smith-slots').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            if (b.dataset.m) mods[b.dataset.s] = b.dataset.m; else delete mods[b.dataset.s];
            focus = b.dataset.s;
            save(); Sfx.ui(); render();
        }));
        // What the attachment in the focused slot does, at +1 and at +2.
        const m = focus && mods[focus];
        $('smith-desc').innerHTML = m
            ? `<b>${C().mods[focus][m].name}</b><i>+1：${Weapons.describe(focus, m, 1)}</i><br><span>局内再捡同款升 +2：${Weapons.describe(focus, m, 2)}</span>`
            : '点选配件查看效果 · 局内再捡到同款配件可升到 +2';
        // The bar: white up to the gun's own value, then the attachments' change on top
        // of it in green (better) or cut out of it in red (worse).
        const pct = x => `${(M.clamp(x, 0.03, 1) * 100).toFixed(1)}%`;
        $('smith-stats').innerHTML = bars(tab, mods).map(([name, b, v, label]) => {
            const d = M.clamp(v, 0.03, 1) - M.clamp(b, 0.03, 1), cls = Math.abs(d) < 0.005 ? '' : d > 0 ? 'up' : 'down';
            const lo = Math.min(b, v), hi = Math.max(b, v);
            const delta = cls ? `<b style="left:${pct(lo)};width:calc(${pct(hi)} - ${pct(lo)})"></b>` : '';
            return `<div class="stat ${cls}"><span>${name}</span><div class="sb"><i style="width:${pct(lo)}"></i>${delta}</div><em>${label}</em></div>`;
        }).join('');
        updateStart();
    }

    // The big button: the online room's (Online.primaryInfo) while a room is
    // open or the online tab is, else the match chosen in the other tabs.
    const onlineButton = () => Online.inRoom || st.open === 'online';
    function updateStart() {
        const b = $('btn-start');
        const info = onlineButton() ? Online.primaryInfo() : { label: '开始游戏', disabled: false };
        if (b.textContent !== info.label) b.textContent = info.label;
        b.disabled = info.disabled;
    }
    function open(name) { st.open = name; save(); render(); }
    // The pistol's attachments: a player brings them into an online room.
    const pistolMods = () => ({ ...(st.loadout.mods.pistol || {}) });

    function show(on) { $('menu').hidden = !on; if (on) render(); }
    return { init, show, updateStart, open, pistolMods };
})();
