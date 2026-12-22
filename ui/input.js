// Player input for both views. Turns keyboard/mouse or touch into the
// simulation's input for the local soldier:
//   { mx, mz, aim, fire, sneak, ads, reload, swap, interact, look, nade, nadeD }
// The right mouse button aims down the sights while held; a short click of
// it still picks up. A grenade key (G frag, T smoke) shows where it would
// land while held and throws on release, at the cursor (first person: where
// you look); on a phone its button is dragged like a stick, a tap throws
// along the aim, and dragging back onto the button calls it off.
// Top-down: the mouse cursor aims; on a phone two sticks: the left moves
// (a small push walks silently) and only drifts the aim, the right only
// turns the aim line, at a limited rate.
// First person: the mouse turns the view under pointer lock; on a phone
// dragging the right side turns it and a fire button shoots. Look movement
// is collected here and handed to the camera rig (takeLook).
// On a phone the gun also fires by itself at an enemy on the aim line (AutoFire).
const Input = (() => {
    const keys = new Set();
    const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false, right: 0 }; // right: when it went down (ms), 0 = up
    const edges = { reload: false, swap: false, interact: false, look: false, slot: -1, nade: '', nadeD: 0 };
    const sticks = { move: null, aim: null };
    const look = { mouse: { x: 0, y: 0 }, touch: { x: 0, y: 0 } };
    const T = () => gameConfig.touch, STICK_R = gameConfig.touch.stick;
    let touchMode = matchMedia('(pointer: coarse)').matches, view = 'top', lastAim = null, aimDist = 1, touchFire = false, autoTarget = null, touchAds = false;
    // A grenade being aimed: { kind, key (keyboard) | dx, dy, far (a dragged button) }; after the
    // throw the aim is held a moment on a phone, until it has left the hand.
    let nade = null, holdAim = null, holdT = 0, at = { x: 0, z: 0 };
    let opts = { onPause() {}, onView() {}, canLock: () => false };
    const $ = id => document.getElementById(id);
    let canvas, unlockedAt = -1e9;
    const locked = () => document.pointerLockElement === canvas;

    function init(o) {
        opts = { ...opts, ...o };
        canvas = $('game');
        window.addEventListener('keydown', e => {
            if (e.repeat) return;
            keys.add(e.code);
            if (e.code === 'KeyR') edges.reload = true;
            if (e.code === 'KeyQ') edges.swap = true;
            if (e.code === 'Digit1') edges.slot = 0;
            if (e.code === 'Digit2') edges.slot = 1;
            if (e.code === 'KeyE' || e.code === 'KeyF') edges.interact = true;
            if (e.code === 'KeyI') edges.look = true;
            if (e.code === 'KeyG') nade = { kind: 'frag', key: e.code };
            if (e.code === 'KeyT') nade = { kind: 'smoke', key: e.code };
            if (e.code === 'KeyV') opts.onView();
            // The Esc that just released the mouse already paused (pointerlockchange); do not toggle back.
            if ((e.code === 'Escape' && !locked() && performance.now() - unlockedAt > 400) || e.code === 'KeyP') opts.onPause();
            if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        });
        window.addEventListener('keyup', e => { keys.delete(e.code); if (nade && nade.key === e.code) nade.go = true; });
        window.addEventListener('blur', () => { keys.clear(); mouse.down = false; mouse.right = 0; nade = null; });
        window.addEventListener('mousemove', e => {
            mouse.x = e.clientX; mouse.y = e.clientY;
            if (locked()) { look.mouse.x += e.movementX; look.mouse.y += e.movementY; }
            if (!e.sourceCapabilities?.firesTouchEvents) setTouchMode(false);
        });
        canvas.addEventListener('mousedown', e => {
            // First person: the first click only captures the mouse.
            if (view === 'fps' && !locked()) { if (opts.canLock()) lock(); return; }
            if (e.button === 0) mouse.down = true;
            // (with a grenade in hand: put it away)
            if (e.button === 2) { if (nade) nade = null; else mouse.right = performance.now(); }
        });
        window.addEventListener('mouseup', e => {
            if (e.button === 0) mouse.down = false;
            if (e.button === 2) { if (mouse.right && performance.now() - mouse.right < gameConfig.ads.tap * 1000) edges.interact = true; mouse.right = 0; }
        });
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        canvas.addEventListener('wheel', e => { edges.swap = true; e.preventDefault(); }, { passive: false });
        // Losing the mouse in first person (Esc) pauses the game.
        document.addEventListener('pointerlockchange', () => { if (!locked()) { unlockedAt = performance.now(); mouse.down = false; mouse.right = 0; if (view === 'fps' && opts.canLock()) opts.onPause(); } });

        bindStick($('zone-move'), 'move', $('stick-move'));
        bindAimZone($('zone-aim'), $('stick-aim'));
        const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
        tap('btn-reload', () => { edges.reload = true; });
        tap('btn-swap', () => { edges.swap = true; });
        tap('btn-pick', () => { edges.interact = true; });
        tap('btn-view', () => opts.onView());
        bindFire($('btn-fire'));
        bindNade($('btn-frag'), 'frag'); bindNade($('btn-smoke'), 'smoke');
        tap('btn-ads', () => { touchAds = !touchAds; $('btn-ads').classList.toggle('on', touchAds); });
        window.addEventListener('touchstart', () => setTouchMode(true), { passive: true });
        setTouchMode(touchMode);
    }
    // Keep a finger's events on the control it started on (the finger may already be gone).
    function capture(el, id) { try { el.setPointerCapture(id); } catch (_) { /* not an active pointer */ } }
    function lock() { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) { /* not allowed now */ } }
    function unlock() { if (locked()) document.exitPointerLock(); }
    function setTouchMode(on) {
        if (touchMode === on && document.body.classList.contains('touch') === on) return;
        touchMode = on;
        document.body.classList.toggle('touch', on);
        $('touch').hidden = !on;
    }
    function setView(v) {
        view = v;
        document.body.classList.toggle('fps', v === 'fps');
        if (v !== 'fps') unlock();
        release();
    }

    function bindStick(zone, name, el) {
        const knob = el.querySelector('.knob');
        const place = s => {
            el.style.left = `${s.ox}px`; el.style.top = `${s.oy}px`;
            knob.style.transform = `translate(${s.vx * STICK_R}px, ${s.vy * STICK_R}px)`;
            const m = Math.hypot(s.vx, s.vy);
            // The thumb is in the silent range (no footsteps).
            el.classList.toggle('sneak', name === 'move' && m > 0.08 && Sim.stepLoudness(Sim.moveSpeed(m, false)) <= 0);
        };
        const s0 = e => ({ id: e.pointerId, ox: e.clientX, oy: e.clientY, vx: 0, vy: 0 });
        zone.addEventListener('pointerdown', e => {
            if (sticks[name] || (name === 'aim' && view === 'fps')) return;
            e.preventDefault(); capture(zone, e.pointerId);
            sticks[name] = s0(e); el.classList.add('active'); place(sticks[name]);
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
            sticks[name] = null; el.classList.remove('active', 'sneak');
        };
        zone.addEventListener('pointerup', end);
        zone.addEventListener('pointercancel', end);
    }
    // The right side: an aim stick from above, a drag-to-look pad in first person.
    function bindAimZone(zone, el) {
        bindStick(zone, 'aim', el);
        let dragId = null, lx = 0, ly = 0;
        zone.addEventListener('pointerdown', e => {
            if (view !== 'fps' || dragId !== null) return;
            e.preventDefault(); capture(zone, e.pointerId);
            dragId = e.pointerId; lx = e.clientX; ly = e.clientY;
        });
        zone.addEventListener('pointermove', e => {
            if (e.pointerId !== dragId) return;
            look.touch.x += e.clientX - lx; look.touch.y += e.clientY - ly; lx = e.clientX; ly = e.clientY;
        });
        const end = e => { if (e.pointerId === dragId) dragId = null; };
        zone.addEventListener('pointerup', end);
        zone.addEventListener('pointercancel', end);
    }
    // First-person fire button: hold to shoot, drag it to keep turning while firing.
    function bindFire(btn) {
        let id = null, lx = 0, ly = 0;
        btn.addEventListener('pointerdown', e => {
            e.preventDefault(); e.stopPropagation();
            if (id !== null) return;
            capture(btn, e.pointerId); id = e.pointerId; lx = e.clientX; ly = e.clientY; touchFire = true;
            btn.classList.add('on');
        });
        btn.addEventListener('pointermove', e => {
            if (e.pointerId !== id) return;
            look.touch.x += e.clientX - lx; look.touch.y += e.clientY - ly; lx = e.clientX; ly = e.clientY;
        });
        const end = e => { if (e.pointerId === id) { id = null; touchFire = false; btn.classList.remove('on'); } };
        btn.addEventListener('pointerup', end);
        btn.addEventListener('pointercancel', end);
    }

    // A grenade button: drag it like a stick to pick the spot (from above), let go to throw.
    function bindNade(btn, kind) {
        let id = null, ox = 0, oy = 0;
        btn.addEventListener('pointerdown', e => {
            e.preventDefault(); e.stopPropagation();
            if (id !== null || nade) return;
            capture(btn, e.pointerId); id = e.pointerId; ox = e.clientX; oy = e.clientY;
            nade = { kind, dx: 0, dy: 0, far: false }; btn.classList.add('on');
        });
        btn.addEventListener('pointermove', e => {
            if (e.pointerId !== id || !nade) return;
            nade.dx = e.clientX - ox; nade.dy = e.clientY - oy;
            if (Math.hypot(nade.dx, nade.dy) > NADE_DEAD) nade.far = true;
        });
        const end = ok => e => {
            if (e.pointerId !== id) return;
            id = null; btn.classList.remove('on');
            // Dragged out and back onto the button: called off.
            if (nade) { if (ok && !(nade.far && Math.hypot(nade.dx, nade.dy) <= NADE_DEAD)) nade.go = true; else nade = null; }
        };
        btn.addEventListener('pointerup', end(true));
        btn.addEventListener('pointercancel', end(false));
    }
    const NADE_DEAD = 14; // px a finger may wander on a grenade button and still count as a tap
    // The grenade being aimed: which way and how far, for the line on the ground and for the throw.
    function aimNade(me, rig, inp, world, dt) {
        if (holdT > 0) { holdT -= dt; if (holdAim !== null) inp.aim = lastAim = holdAim; }
        if (!nade || !me) return;
        const N = gameConfig.nades;
        if (!(me.nades[nade.kind] > 0)) { if (nade.go) edges.nade = nade.kind; nade = null; return; } // (an empty hand: told so)
        let aim = inp.aim, d;
        if (view === 'fps') d = rig.pitch < -0.02 ? gameConfig.fps.eye / Math.tan(-rig.pitch) : N.range;
        else if (nade.key) d = Math.hypot(at.x - me.x, at.z - me.z);
        else if (nade.far) { aim = Math.atan2(nade.dy, nade.dx); d = M.lerp(N.min, N.range, M.clamp((Math.hypot(nade.dx, nade.dy) - NADE_DEAD) / (T().stick * 1.3), 0, 1)); }
        else { const n = world && AutoFire.nearest(world, me, aim ?? me.aim, Math.PI / 5); if (n) aim = n.angle; d = n ? Math.hypot(n.target.x - me.x, n.target.z - me.z) : N.range * 0.6; }
        nade.aim = aim ?? me.aim; nade.d = M.clamp(d, N.min, N.range);
        if (!nade.go) return;
        edges.nade = nade.kind; edges.nadeD = nade.d;
        if (touchMode && view !== 'fps') { inp.aim = lastAim = holdAim = nade.aim; holdT = N.throwTime * N.release + 0.1; }
        nade = null;
    }

    // The input for this frame. `me`: the local soldier; `rig`: the first-person rig (its yaw is the aim);
    // `dt`: the frame time (touch aiming turns at a limited rate); `world`: for auto-fire on a phone.
    function command(me, rig, dt = 1 / 60, world = null) {
        const inp = { mx: 0, mz: 0, aim: null, fire: false, reload: false, swap: false, interact: false, sneak: false, ads: false };
        const k = c => (keys.has(c) ? 1 : 0);
        if (view === 'fps') {
            let fwd, strafe;
            if (touchMode) { const m = sticks.move; fwd = m ? -m.vy : 0; strafe = m ? m.vx : 0; inp.fire = touchFire; inp.ads = touchAds; }
            else {
                fwd = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
                strafe = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
                const l = Math.hypot(fwd, strafe); if (l > 1) { fwd /= l; strafe /= l; }
                inp.fire = mouse.down && locked(); inp.ads = mouse.right > 0 && locked();
                inp.sneak = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('ControlLeft');
            }
            const w = rig.toWorld(fwd, strafe);
            inp.mx = w.x; inp.mz = w.z; inp.aim = rig.yaw;
            aimDist = 1;
        } else if (touchMode) {
            const m = sticks.move, a = sticks.aim, t = T(), sens = Settings.get('touchSens');
            const cone = gameConfig.autoFire.assistCone * M.DEG, lean = dir => (cone > 0 && world && me ? AutoFire.nearest(world, me, dir, cone) : null);
            if (m) { inp.mx = m.vx; inp.mz = m.vy; }
            if (lastAim === null) lastAim = me ? me.aim : 0;
            // Where the aim should go, and how fast it may turn there. The right
            // stick points it (onto an enemy it points near); let go, the aim
            // stays on an enemy it is already near, or else drifts toward the walk.
            let want = null, rate = 0;
            if (a && Math.hypot(a.vx, a.vy) > t.deadzone) {
                want = Math.atan2(a.vy, a.vx); rate = t.aimTurn * sens;
                const n = lean(want);
                if (n) want = n.angle;
            } else {
                const n = lean(lastAim);
                if (n) { want = n.angle; rate = gameConfig.autoFire.track; }
                else if (m && Math.hypot(m.vx, m.vy) > 0.3) { want = Math.atan2(m.vy, m.vx); rate = t.moveTurn * sens; }
            }
            if (want !== null) lastAim = M.wrap(lastAim + M.clamp(M.angleDiff(lastAim, want), -rate * dt, rate * dt));
            // The camera stays on you (aiming does not swing it about).
            aimDist = gameConfig.camera.touchLead;
            inp.aim = lastAim;
        } else {
            inp.mx = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft');
            inp.mz = k('KeyS') + k('ArrowDown') - k('KeyW') - k('ArrowUp');
            const l = Math.hypot(inp.mx, inp.mz);
            if (l > 1) { inp.mx /= l; inp.mz /= l; }
            inp.sneak = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('ControlLeft');
            inp.fire = mouse.down; inp.ads = mouse.right > 0;
            const g = me && WorldView.screenToGround(mouse.x, mouse.y, 1.1);
            if (g) {
                at.x = g.x; at.z = g.z;
                inp.aim = Math.atan2(g.z - me.z, g.x - me.x);
                aimDist = M.clamp((Math.hypot(g.x - me.x, g.z - me.z) * 0.22) / gameConfig.camera.lookAhead, 0, 1);
            }
        }
        aimNade(me, rig, inp, world, dt);
        // A phone pulls the trigger for you while an enemy is on the aim line (not while a grenade is in hand).
        autoTarget = touchMode && !nade && holdT <= 0 && world && me && inp.aim !== null ? AutoFire.check(world, me, inp.aim) : null;
        if (autoTarget) inp.fire = true;
        if (me && edges.slot >= 0 && edges.slot !== me.cur) edges.swap = true;
        return inp;
    }
    // The one-shot presses since last asked.
    function takeEdges() {
        const e = { reload: edges.reload, swap: edges.swap, interact: edges.interact, look: edges.look, nade: edges.nade, nadeD: edges.nadeD };
        edges.reload = edges.swap = edges.interact = edges.look = false; edges.slot = -1; edges.nade = '';
        return e;
    }
    // Look movement since last asked, in pixels, mouse and touch apart (they have their own sensitivity).
    function takeLook() {
        const r = { mx: look.mouse.x, my: look.mouse.y, tx: look.touch.x, ty: look.touch.y };
        look.mouse.x = look.mouse.y = look.touch.x = look.touch.y = 0;
        return r;
    }
    function release() {
        mouse.down = false; mouse.right = 0; touchFire = touchAds = false; nade = null; holdT = 0; $('btn-ads').classList.remove('on'); sticks.move = sticks.aim = null; lastAim = null; autoTarget = null;
        document.querySelectorAll('.stick').forEach(s => s.classList.remove('active', 'sneak'));
    }
    return {
        init, command, takeEdges, takeLook, release, setView, lock, unlock,
        get touch() { return touchMode; }, get mouse() { return mouse; }, get aimDist() { return aimDist; }, get locked() { return locked(); },
        // The right stick is held (the aim line shows brighter).
        get aiming() { return !!sticks.aim; },
        // A grenade being aimed: { kind, aim, d }, or null.
        get nade() { return nade && nade.d ? nade : null; },
        // The enemy auto-fire is shooting at this frame, or null.
        get autoTarget() { return autoTarget; }
    };
})();
