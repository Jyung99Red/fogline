// Player settings: view (top-down or first person), look sensitivity,
// first-person field of view, crosshair style / colour / size, volume.
// Kept in localStorage when the browser allows; listeners hear every change.
const Settings = (() => {
    const KEY = 'fogline.settings.v1';
    const DEFAULTS = { view: 'top', mouseSens: 1, touchSens: 1, fov: 75, crosshair: 'cross', crossColor: '#ffffff', crossSize: 1, volume: 0.8 };
    const STYLES = [['cross', '十字'], ['crossdot', '十字+点'], ['dot', '圆点'], ['circle', '圆环']];
    const COLORS = ['#ffffff', '#5ef08a', '#ffe14a', '#4ae8ff', '#ff5a6a', '#ff7ae0'];
    const $ = id => document.getElementById(id);
    let s = { ...DEFAULTS };
    const subs = [];
    let onClose = null;

    try { s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) { /* defaults */ }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* ignore */ } };
    const get = k => s[k];
    function set(k, v) {
        if (s[k] === v) return;
        s[k] = v; save();
        for (const f of subs) f(k, v);
        if (!$('settings').hidden) render();
    }
    const onChange = f => subs.push(f);
    // Tell every listener about every value (once, at start-up).
    const announce = () => { for (const k in s) for (const f of subs) f(k, s[k]); };

    // Crosshair markup shared by the HUD and the preview here.
    const crosshairHtml = () => '<i class="a t"></i><i class="a b"></i><i class="a l"></i><i class="a r"></i><i class="d"></i><i class="o"></i>';
    function styleCrosshair(el) {
        el.dataset.style = s.crosshair;
        el.style.setProperty('--xc', s.crossColor);
        el.style.setProperty('--xs', s.crossSize);
    }

    function slider(key, label, min, max, step, fmt = v => v.toFixed(2)) {
        return `<label class="set-row"><span>${label}</span><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}"><em>${fmt(s[key])}</em></label>`;
    }
    function seg(key, label, options) {
        return `<div class="set-row"><span>${label}</span><div class="seg">${options.map(([v, t]) => `<button data-k="${key}" data-v="${v}" class="${s[key] === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>`;
    }
    function render() {
        const body = $('settings-body');
        body.innerHTML =
            '<h3>视角</h3>' +
            seg('view', '视角', [['top', '俯视角'], ['fps', '第一人称']]) +
            slider('fov', '第一人称视野', 60, 100, 1, v => `${Math.round(v)}°`) +
            '<h3>灵敏度 <small>第一人称转视角 · 手机俯视角的转向速度</small></h3>' +
            slider('mouseSens', '鼠标', 0.1, 3, 0.05) +
            slider('touchSens', '触屏', 0.1, 3, 0.05) +
            '<h3>准星</h3>' +
            `<div class="set-row xh-preview-row"><span>预览</span><div class="xh-preview"><div class="xh" id="xh-preview" style="--gap:7px">${crosshairHtml()}</div></div></div>` +
            seg('crosshair', '样式', STYLES) +
            `<div class="set-row"><span>颜色</span><div class="swatches">${COLORS.map(c => `<button data-k="crossColor" data-v="${c}" class="sw ${s.crossColor === c ? 'on' : ''}" style="--k:${c}"></button>`).join('')}</div></div>` +
            slider('crossSize', '大小', 0.6, 1.8, 0.05, v => `${Math.round(v * 100)}%`) +
            '<h3>声音</h3>' +
            slider('volume', '音量', 0, 1, 0.05, v => `${Math.round(v * 100)}%`);
        styleCrosshair($('xh-preview'));
        body.querySelectorAll('input[type=range]').forEach(i => i.addEventListener('input', () => {
            const v = Number(i.value);
            i.nextElementSibling.textContent = { fov: x => `${Math.round(x)}°`, crossSize: x => `${Math.round(x * 100)}%`, volume: x => `${Math.round(x * 100)}%` }[i.dataset.k]?.(v) ?? v.toFixed(2);
            s[i.dataset.k] = v; save();
            for (const f of subs) f(i.dataset.k, v);
            styleCrosshair($('xh-preview'));
        }));
        body.querySelectorAll('button[data-k]').forEach(b => b.addEventListener('click', () => { Sfx.ui(); set(b.dataset.k, b.dataset.v); }));
    }
    function open(closed) {
        onClose = closed || null;
        render();
        $('settings').hidden = false;
    }
    function close() {
        $('settings').hidden = true;
        if (onClose) { const f = onClose; onClose = null; f(); }
    }
    function init() {
        $('btn-settings-done').addEventListener('click', () => { Sfx.ui(); close(); });
        $('btn-settings-reset').addEventListener('click', () => {
            Sfx.ui();
            for (const k in DEFAULTS) s[k] = DEFAULTS[k];
            save(); announce(); render();
        });
    }
    return { init, get, set, onChange, announce, open, close, crosshairHtml, styleCrosshair, get isOpen() { return !$('settings').hidden; } };
})();
