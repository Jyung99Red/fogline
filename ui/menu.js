// The title screen: mode, bot difficulty and the gunsmith (pick a primary
// and one attachment per slot, with its stats shown). Choices are kept in
// localStorage when the browser allows it.
const Menu = (() => {
    const C = () => gameConfig;
    const $ = id => document.getElementById(id);
    const KEY = 'fogline.menu.v1';
    let st = { mode: 'ffa', difficulty: 'normal', loadout: { type: 'rifle', mods: {} } }, onStart = () => {};

    function load() {
        try {
            const s = JSON.parse(localStorage.getItem(KEY) || 'null');
            if (s && C().weapons[s.loadout?.type]) st = { ...st, ...s, loadout: { type: s.loadout.type, mods: { ...s.loadout.mods } } };
        } catch (_) { /* storage unavailable: defaults */ }
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) { /* ignore */ } }

    function init(opts) {
        onStart = opts.onStart;
        load();
        document.querySelectorAll('#menu .mode').forEach(b => b.addEventListener('click', () => { st.mode = b.dataset.mode; save(); Sfx.unlock(); Sfx.ui(); render(); }));
        document.querySelectorAll('#diff button').forEach(b => b.addEventListener('click', () => { st.difficulty = b.dataset.v; save(); Sfx.unlock(); Sfx.ui(); render(); }));
        $('btn-start').addEventListener('click', () => { Sfx.unlock(); save(); onStart({ mode: st.mode, difficulty: st.difficulty, loadout: JSON.parse(JSON.stringify(st.loadout)) }); });
        render();
    }

    // Stat bars: each 0..1 against the best gun.
    function bars(type, mods) {
        const s = Weapons.stats(type, mods), all = C().primaries.concat('pistol').map(t => Weapons.stats(t, {}));
        const dps = x => (x.dmg * x.pellets) / x.interval, max = f => Math.max(...all.map(f));
        return [
            ['伤害', (s.dmg * s.pellets) / max(x => x.dmg * x.pellets), `${Math.round(s.dmg)}${s.pellets > 1 ? '×' + s.pellets : ''}`],
            ['射速', (1 / s.interval) / max(x => 1 / x.interval), `${Math.round(60 / s.interval)}/分`],
            ['火力', dps(s) / max(dps), `${Math.round(dps(s))}/秒`],
            ['精准', 1 - Math.min(1, (s.spread + s.bloomMax * 0.5) / max(x => x.spread + x.bloomMax * 0.5)), `${(s.spread / M.DEG).toFixed(1)}°`],
            ['射程', s.range / max(x => x.range), `${Math.round(s.range)}m`],
            ['弹匣', s.mag / max(x => x.mag), `${s.mag}`],
            ['换弹', 1 - s.reload / 3, `${s.reload.toFixed(1)}s`],
            ['视野', (C().vision.range * s.visionRange) / 25, `${Math.round(C().vision.range * s.visionRange)}m / ${Math.round(C().vision.fov * s.visionFov)}°`],
            ['隐蔽', 1.08 - s.noise / C().hearing.shotRange, `枪声 ${Math.round(s.noise)}m`]
        ];
    }

    function render() {
        document.querySelectorAll('#menu .mode').forEach(b => b.classList.toggle('on', b.dataset.mode === st.mode));
        document.querySelectorAll('#diff button').forEach(b => b.classList.toggle('on', b.dataset.v === st.difficulty));
        $('diff-row').style.visibility = st.mode === 'zombie' ? 'hidden' : 'visible';
        const lo = st.loadout;
        $('smith-guns').innerHTML = C().primaries.map(t => `<button data-t="${t}" class="${t === lo.type ? 'on' : ''}">${C().weapons[t].name}</button>`).join('');
        $('smith-guns').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { lo.type = b.dataset.t; save(); Sfx.ui(); render(); }));
        $('smith-slots').innerHTML = Weapons.SLOTS.map(slot => {
            const opts = Object.entries(C().mods[slot]);
            return `<div class="slot"><label>${C().modSlots[slot]}</label><div class="opts">` +
                `<button data-s="${slot}" data-m="" class="${!lo.mods[slot] ? 'on' : ''}">无</button>` +
                opts.map(([id, m]) => `<button data-s="${slot}" data-m="${id}" class="${lo.mods[slot] === id ? 'on' : ''}" title="${m.desc}">${m.name}</button>`).join('') +
                `</div><div class="desc">${lo.mods[slot] ? C().mods[slot][lo.mods[slot]].desc : ''}</div></div>`;
        }).join('');
        $('smith-slots').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            if (b.dataset.m) lo.mods[b.dataset.s] = b.dataset.m; else delete lo.mods[b.dataset.s];
            save(); Sfx.ui(); render();
        }));
        const base = bars(lo.type, {});
        $('smith-stats').innerHTML = bars(lo.type, lo.mods).map(([name, v, label], i) => {
            const d = v - base[i][1], cls = Math.abs(d) < 0.005 ? '' : d > 0 ? 'up' : 'down';
            return `<div class="stat ${cls}"><span>${name}</span><div class="sb"><i style="width:${M.clamp(v, 0.03, 1) * 100}%"></i></div><em>${label}</em></div>`;
        }).join('');
    }

    function show(on) { $('menu').hidden = !on; if (on) render(); }
    return { init, show };
})();
