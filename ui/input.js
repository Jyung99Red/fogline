// Player input: keyboard and mouse on a computer, two thumb sticks on a
// phone. Turns them into the simulation's input for the local soldier:
// { mx, mz, aim, fire, reload, swap, interact, sneak }.
// On a phone a small push of the move stick walks silently, and pushing
// the aim stick past its ring fires.
const Input = (() => {
    const keys = new Set();
    const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false, inside: false };
    const edges = { reload: false, swap: false, interact: false, slot: -1 };
    const sticks = { move: null, aim: null };
    const STICK_R = 62, FIRE_AT = 0.62;
    let touchMode = matchMedia('(pointer: coarse)').matches, lastAim = null, aimDist = 1, onPause = () => {};
    const $ = id => document.getElementById(id);

    function init(opts) {
        onPause = opts.onPause;
        window.addEventListener('keydown', e => {
            if (e.repeat) return;
            keys.add(e.code);
            if (e.code === 'KeyR') edges.reload = true;
            if (e.code === 'KeyQ') edges.swap = true;
            if (e.code === 'Digit1') edges.slot = 0;
            if (e.code === 'Digit2') edges.slot = 1;
            if (e.code === 'KeyE' || e.code === 'KeyF') edges.interact = true;
            if (e.code === 'Escape' || e.code === 'KeyP') onPause();
            if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        });
        window.addEventListener('keyup', e => keys.delete(e.code));
        window.addEventListener('blur', () => { keys.clear(); mouse.down = false; });
        const canvas = $('game');
        window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; if (!e.sourceCapabilities?.firesTouchEvents) setTouchMode(false); });
        canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; if (e.button === 2) edges.interact = true; });
        window.addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        canvas.addEventListener('wheel', e => { edges.swap = true; e.preventDefault(); }, { passive: false });

        bindStick($('zone-move'), 'move', $('stick-move'));
        bindStick($('zone-aim'), 'aim', $('stick-aim'));
        const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
        tap('btn-reload', () => { edges.reload = true; });
        tap('btn-swap', () => { edges.swap = true; });
        tap('btn-pick', () => { edges.interact = true; });
        window.addEventListener('touchstart', () => setTouchMode(true), { passive: true });
        setTouchMode(touchMode);
    }
    function setTouchMode(on) {
        if (touchMode === on && document.body.classList.contains('touch') === on) return;
        touchMode = on;
        document.body.classList.toggle('touch', on);
        $('touch').hidden = !on;
    }

    function bindStick(zone, name, el) {
        const knob = el.querySelector('.knob');
        const place = s => {
            el.style.left = `${s.ox}px`; el.style.top = `${s.oy}px`;
            knob.style.transform = `translate(${s.vx * STICK_R}px, ${s.vy * STICK_R}px)`;
            el.classList.toggle('firing', name === 'aim' && Math.hypot(s.vx, s.vy) > FIRE_AT);
            el.classList.toggle('sneak', name === 'move' && Math.hypot(s.vx, s.vy) > 0.08 && Math.hypot(s.vx, s.vy) < gameConfig.unit.sneakStick);
        };
        zone.addEventListener('pointerdown', e => {
            if (sticks[name]) return;
            e.preventDefault();
            zone.setPointerCapture(e.pointerId);
            const s = { id: e.pointerId, ox: e.clientX, oy: e.clientY, vx: 0, vy: 0 };
            sticks[name] = s; el.classList.add('active'); place(s);
        });
        zone.addEventListener('pointermove', e => {
            const s = sticks[name];
            if (!s || s.id !== e.pointerId) return;
            let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
            const d = Math.hypot(dx, dy);
            // The origin follows a thumb dragged far past the rim.
            if (d > STICK_R * 1.4) { const k = (d - STICK_R * 1.4) / d; s.ox += dx * k; s.oy += dy * k; dx = e.clientX - s.ox; dy = e.clientY - s.oy; }
            const l = Math.min(STICK_R, Math.hypot(dx, dy)) / (Math.hypot(dx, dy) || 1);
            s.vx = (dx * l) / STICK_R; s.vy = (dy * l) / STICK_R;
            place(s);
        });
        const end = e => {
            const s = sticks[name];
            if (!s || s.id !== e.pointerId) return;
            sticks[name] = null; el.classList.remove('active', 'firing', 'sneak');
        };
        zone.addEventListener('pointerup', end);
        zone.addEventListener('pointercancel', end);
    }

    // The input for this frame. `me` is the local soldier, `view` the world view.
    function command(me) {
        const inp = { mx: 0, mz: 0, aim: null, fire: false, reload: false, swap: false, interact: false, sneak: false };
        if (touchMode) {
            const m = sticks.move, a = sticks.aim;
            if (m) { inp.mx = m.vx; inp.mz = m.vy; }
            if (a && Math.hypot(a.vx, a.vy) > 0.18) {
                lastAim = Math.atan2(a.vy, a.vx);
                inp.fire = Math.hypot(a.vx, a.vy) > FIRE_AT;
                aimDist = 1;
            } else {
                // No aim stick: face the way you walk, as long as you walk.
                if (m && Math.hypot(m.vx, m.vy) > 0.3) lastAim = Math.atan2(m.vy, m.vx);
                aimDist = 0.6;
            }
            inp.aim = lastAim;
        } else {
            const k = c => (keys.has(c) ? 1 : 0);
            inp.mx = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
            inp.mz = k('KeyS') + k('ArrowDown') - k('KeyW') - k('ArrowUp');
            const l = Math.hypot(inp.mx, inp.mz);
            if (l > 1) { inp.mx /= l; inp.mz /= l; }
            inp.sneak = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('ControlLeft');
            inp.fire = mouse.down;
            const g = me && WorldView.screenToGround(mouse.x, mouse.y, 1.1);
            if (g) {
                inp.aim = Math.atan2(g.z - me.z, g.x - me.x);
                aimDist = M.clamp((Math.hypot(g.x - me.x, g.z - me.z) * 0.22) / gameConfig.camera.lookAhead, 0, 1);
            }
        }
        if (me && edges.slot >= 0 && edges.slot !== me.cur) edges.swap = true;
        return inp;
    }
    // The one-shot presses since last asked.
    function takeEdges() {
        const e = { reload: edges.reload, swap: edges.swap, interact: edges.interact };
        edges.reload = edges.swap = edges.interact = false; edges.slot = -1;
        return e;
    }
    function release() { mouse.down = false; sticks.move = sticks.aim = null; document.querySelectorAll('.stick').forEach(s => s.classList.remove('active', 'firing', 'sneak')); }
    return { init, command, takeEdges, release, get touch() { return touchMode; }, get mouse() { return mouse; }, get aimDist() { return aimDist; } };
})();
