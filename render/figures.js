// Blocky figures for soldiers and zombies, their animation, their bodies
// after death, health bars and laser sights. Every figure is built facing
// +x (its right side is +z); a soldier's legs turn to where it walks and
// its torso to where it aims. A soldier's gun, magazine and both arms follow
// a WeaponAnim pose through a GunRig, the same motion the first-person view
// model uses, driven by what Weapons.action says the hands are doing.
const Figures = (() => {
    const C = () => gameConfig;
    const geoCache = new Map();
    function geo(w, h, d) {
        const k = `${w}|${h}|${d}`;
        let g = geoCache.get(k);
        if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(k, g); }
        return g;
    }
    // A coloured box mesh; `color` may be a material to share.
    function box(w, h, d, color, x = 0, y = 0, z = 0) {
        const m = new THREE.Mesh(geo(w, h, d), color.isMaterial ? color : VisShader.lambert({ color }));
        m.position.set(x, y, z);
        return m;
    }

    function soldier(u) {
        const team = new THREE.Color(C().teamColors[u.team] ?? 0x888888);
        const mats = [
            VisShader.lambert({ color: team }), VisShader.lambert({ color: team.clone().multiplyScalar(0.5) }),
            VisShader.lambert({ color: 0xe0b48a }), VisShader.lambert({ color: 0x24262b }), VisShader.lambert({ vertexColors: true, color: new THREE.Color().setScalar(C().figure.gunBright) }), VisShader.lambert({ color: 0x3a3d44 })
        ];
        const [mTeam, mDark, mSkin, mBoot, mGun, mGlove] = mats;
        const g = new THREE.Group(), legs = new THREE.Group(), torso = new THREE.Group();
        torso.rotation.order = 'YXZ'; // lean in the figure's own frame, then turn
        g.add(legs); g.add(torso);
        const leg = z => { const p = new THREE.Group(); p.position.set(0, 0.74, z); p.add(box(0.22, 0.7, 0.2, mDark, 0, -0.35, 0)); p.add(box(0.28, 0.12, 0.22, mBoot, 0.03, -0.68, 0)); legs.add(p); return p; };
        const legL = leg(-0.13), legR = leg(0.13);
        torso.position.y = 0.72;
        torso.add(box(0.4, 0.62, 0.56, mTeam, 0, 0.32, 0));
        torso.add(box(0.46, 0.38, 0.6, mDark, 0.01, 0.3, 0));
        torso.add(box(0.2, 0.4, 0.42, mDark, -0.3, 0.36, 0));
        const head = box(0.34, 0.34, 0.34, mSkin, 0.02, 0.84, 0);
        head.add(box(0.4, 0.14, 0.4, mDark, -0.02, 0.18, 0));
        head.add(box(0.06, 0.08, 0.26, mBoot, 0.17, 0.02, 0));
        torso.add(head);
        // The hands' frame: x right, y up, -z ahead, in gun metres (guns are drawn larger than the body).
        const S = C().figure, hold = new THREE.Group();
        hold.position.fromArray(S.chest); hold.rotation.y = -Math.PI / 2; hold.scale.setScalar(S.gunScale); torso.add(hold);
        const unit = geo(1, 1, 1), piece = m => { const b = new THREE.Mesh(unit, m); hold.add(b); return b; };
        const arm = side => ({ upper: piece(mTeam), fore: piece(mTeam), hand: piece(mGlove), shoulder: new THREE.Vector3(side * 0.27, 0.04, 0.04).divideScalar(S.gunScale), pole: new THREE.Vector3(side * 0.8, -0.55, 0.25).normalize() });
        const f = base(u, g, mats);
        Object.assign(f, { legs, legL, legR, torso, head, hold, armL: arm(-1), armR: arm(1), rig: null, gunType: '', gunMods: '', gunMat: mGun, legAngle: u.aim, anim: WeaponAnim.create(), clock: ActionClock.create(), jolts: ActionClock.create(), recoil: 0, twist: 0 });
        f.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 28), new THREE.MeshBasicMaterial({ color: team, transparent: true, opacity: 0.7, depthWrite: false }));
        f.ring.rotation.x = -Math.PI / 2; f.ring.position.y = 0.03; g.add(f.ring);
        return f;
    }

    // A practice dummy: a padded post with a head and a target on its chest.
    function dummy(u) {
        const mats = [VisShader.lambert({ color: 0xc9a56a }), VisShader.lambert({ color: 0xd8483a }), VisShader.lambert({ color: 0xf0ece2 }), VisShader.lambert({ color: 0x5a4632 })];
        const [mPad, mRed, mWhite, mWood] = mats, g = new THREE.Group(), torso = new THREE.Group();
        g.add(torso);
        torso.add(box(0.5, 0.1, 0.5, mWood, 0, 0.05, 0), box(0.12, 0.8, 0.12, mWood, 0, 0.4, 0));
        torso.add(box(0.34, 0.66, 0.56, mPad, 0, 1.04, 0), box(0.12, 0.12, 1.1, mWood, 0, 1.2, 0));
        torso.add(box(0.03, 0.4, 0.4, mWhite, 0.18, 1.06, 0), box(0.03, 0.24, 0.24, mRed, 0.195, 1.06, 0), box(0.03, 0.09, 0.09, mWhite, 0.21, 1.06, 0));
        const head = box(0.32, 0.32, 0.32, mPad, 0, 1.56, 0); head.add(box(0.36, 0.08, 0.36, mRed, 0, 0.06, 0)); torso.add(head);
        return Object.assign(base(u, g, mats), { torso, head, kind: 'dummy' });
    }

    function zombie(u) {
        const Z = C().zombies[u.ztype];
        const skin = new THREE.Color(Z.color), cloth = new THREE.Color(Z.cloth);
        const mats = [VisShader.lambert({ color: skin }), VisShader.lambert({ color: cloth }), VisShader.lambert({ color: skin.clone().multiplyScalar(0.6) })];
        const [mSkin, mCloth, mDark] = mats;
        const eyeMat = new THREE.MeshBasicMaterial({ color: u.ztype === 'runner' ? 0xff3020 : u.ztype === 'brute' ? 0xff7a20 : 0xe8ff60 });
        const g = new THREE.Group(), legs = new THREE.Group(), torso = new THREE.Group();
        torso.rotation.order = 'YXZ';
        g.add(legs); g.add(torso);
        const leg = z => { const p = new THREE.Group(); p.position.set(0, 0.7, z); p.add(box(0.22, 0.68, 0.2, mCloth, 0, -0.34, 0)); legs.add(p); return p; };
        const legL = leg(-0.13), legR = leg(0.13);
        torso.position.y = 0.66;
        const fat = u.ztype === 'bloater';
        torso.add(box(fat ? 0.8 : 0.36, fat ? 0.74 : 0.6, fat ? 0.82 : 0.52, fat ? mSkin : mCloth, fat ? 0.1 : 0, 0.32, 0));
        if (fat) for (let i = 0; i < 5; i++) torso.add(box(0.14, 0.14, 0.14, new THREE.MeshBasicMaterial({ color: 0xc8ff50 }), 0.38 + Math.random() * 0.15, 0.1 + Math.random() * 0.5, (Math.random() - 0.5) * 0.7));
        const head = box(0.34, 0.34, 0.34, mSkin, 0.08, fat ? 0.85 : 0.8, 0);
        head.add(box(0.04, 0.06, 0.07, eyeMat, 0.17, 0.04, -0.08));
        head.add(box(0.04, 0.06, 0.07, eyeMat, 0.17, 0.04, 0.08));
        head.add(box(0.04, 0.06, 0.18, mDark, 0.17, -0.1, 0));
        if (u.ztype === 'spitter') head.add(box(0.22, 0.22, 0.26, new THREE.MeshBasicMaterial({ color: 0x7cff5a }), 0.12, -0.24, 0));
        torso.add(head);
        const armL = new THREE.Group(), armR = new THREE.Group();
        armL.position.set(0.05, 0.52, -0.3); armR.position.set(0.05, 0.52, 0.3);
        const armW = u.ztype === 'brute' ? 0.2 : 0.12;
        armL.add(box(0.62, armW, armW, mSkin, 0.3, 0, 0)); armR.add(box(0.62, armW, armW, mSkin, 0.3, 0, 0));
        torso.add(armL); torso.add(armR);
        if (u.ztype === 'brute') { torso.add(box(0.5, 0.2, 0.9, mDark, 0, 0.62, 0)); }
        const f = base(u, g, mats);
        Object.assign(f, { legs, legL, legR, torso, head, armL, armR, eyeMat, lean: u.ztype === 'runner' ? 0.45 : 0.28 });
        g.scale.setScalar(u.ztype === 'brute' ? 1.75 : u.ztype === 'runner' ? 0.92 : 1);
        return f;
    }

    function base(u, g, mats) {
        const shadow = new THREE.Mesh(new THREE.CircleGeometry(u.r * 1.25, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
        shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
        g.add(shadow);
        return { id: u.id, kind: u.kind, group: g, mats, shadow, flash: 0, punch: 0, tiltX: 0, tiltZ: 0, walk: Math.random() * 6, dead: false, bar: null, laser: null, scale: 1, vs: 1 };
    }

    // ---- live figures ----
    const figs = new Map(), corpses = [];
    let scene = null, foley = null;
    // onFoley(unit, sound, dB): a sound of hands on a gun is due, for every soldier, seen or not.
    function init(s, onFoley) { scene = s; foley = onFoley || null; }
    function clear() {
        for (const f of figs.values()) { scene.remove(f.group); if (f.bar) scene.remove(f.bar.group); if (f.laser) scene.remove(f.laser); }
        for (const c of corpses) scene.remove(c.f.group);
        figs.clear(); corpses.length = 0;
    }
    function get(u) {
        let f = figs.get(u.id);
        if (!f) {
            f = u.dummy ? dummy(u) : u.kind === 'soldier' ? soldier(u) : zombie(u);
            f.scale = f.group.scale.x;
            figs.set(u.id, f); scene.add(f.group);
        }
        return f;
    }
    const lerpAngle = (a, b, t) => a + M.angleDiff(a, b) * t;

    function healthBar(f, u, show, view) {
        if (!show) { if (f.bar) f.bar.group.visible = false; return; }
        if (!f.bar) {
            // Planes face +z; the group lies flat from above or faces a first-person camera.
            const group = new THREE.Group();
            const mk = (w, h, color, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true })); m.position.set(0, y, z); m.renderOrder = 10; group.add(m); return m; };
            const w = u.ztype === 'brute' ? 1.6 : 0.9;
            mk(w + 0.06, 0.16, 0x000000, 0, 0); const hp = mk(w, 0.1, u.kind === 'zombie' ? 0xd04a3a : 0x5ee07a, 0, 0.001);
            const ar = u.kind === 'soldier' ? mk(w, 0.05, 0x4aa3ff, -0.11, 0.002) : null;
            f.bar = { group, hp, ar, w };
            scene.add(group);
        }
        const b = f.bar;
        b.group.visible = true;
        const sc = f.scale * f.vs;
        if (view.fps) {
            b.group.position.set(f.group.position.x, 2.2 * sc, f.group.position.z);
            b.group.quaternion.copy(view.camera.quaternion);
        } else {
            b.group.position.set(f.group.position.x, 2.6 * sc, f.group.position.z - 0.9 * sc);
            b.group.rotation.set(-Math.PI / 2, 0, 0);
        }
        const k = M.clamp(u.hp / u.maxHp, 0, 1);
        b.hp.scale.x = Math.max(0.001, k); b.hp.position.x = -b.w * (1 - k) / 2;
        if (b.ar) { const a = M.clamp(u.armor / C().unit.maxArmor, 0, 1); b.ar.visible = a > 0; b.ar.scale.x = Math.max(0.001, a); b.ar.position.x = -b.w * (1 - a) / 2; }
    }

    // How far ahead of (x, z) along (dx, dz) a soldier's muzzle is.
    const mz = new THREE.Vector3();
    function muzzleOut(f, x, z, dx, dz) { return muzzle(f.id, mz) ? Math.max(0.5, (mz.x - x) * dx + (mz.z - z) * dz) : 1; }
    // The end of a soldier's bore in the world as last drawn, into `out` (null without a gun).
    function muzzle(id, out) {
        const f = figs.get(id);
        if (!f || !f.rig) return null;
        return f.hold.localToWorld(f.rig.muzzle(out));
    }
    function laser(f, u, world, show, x, z, aim) {
        if (!show) { if (f.laser) f.laser.visible = false; return; }
        if (!f.laser) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
            f.laser = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
            f.laser.frustumCulled = false;
            scene.add(f.laser);
        }
        const k = f.vs, dx = Math.cos(aim), dz = Math.sin(aim), s0 = muzzleOut(f, x, z, dx, dz);
        const d = GameMap.raycast(world.map, x, z, dx, dz, 30, GameMap.shotBlock);
        const p = f.laser.geometry.attributes.position.array;
        p[0] = x + dx * s0; p[1] = 1.18 * k; p[2] = z + dz * s0; p[3] = x + dx * d; p[4] = 1.0; p[5] = z + dz * d;
        f.laser.geometry.attributes.position.needsUpdate = true;
        f.laser.visible = d > s0;
    }

    // Per frame: place, pose and show or hide every figure.
    // visible(u) says whether the local screen may show that unit.
    // view: { fps, camera, hideId, scale } — in first person the local body is hidden
    // and health bars face the camera; from above every figure is drawn `scale` times life size.
    // view.turn: [degrees left, degrees up] the first-person view turned this frame.
    function update(world, alpha, dt, visible, localId, view = { fps: false }) {
        const live = new Set(), vs = view.fps ? 1 : view.scale || 1;
        for (const u of world.units) {
            live.add(u.id);
            const f = get(u);
            if (f.dead) { if (!u.alive) continue; revive(f); }
            const x = M.lerp(u.px, u.x, alpha), z = M.lerp(u.pz, u.z, alpha), aim = lerpAngle(u.pa, u.aim, alpha);
            const show = visible(u);
            f.group.visible = show && u.id !== view.hideId;
            f.group.position.set(x, 0, z);
            f.flash = Math.max(0, f.flash - dt * 9);
            f.punch = Math.max(0, f.punch - dt * 7);
            f.tiltX *= Math.exp(-dt * 9); f.tiltZ *= Math.exp(-dt * 9);
            for (const m of f.mats) m.emissive.setScalar(f.flash * 0.9);
            f.vs = vs;
            const sc = f.scale * vs * (1 + f.punch * 0.12);
            f.group.scale.set(sc, f.scale * vs * (1 - f.punch * 0.06), sc);
            const speed = Math.hypot(u.vx, u.vz);
            f.walk += speed * dt * (u.kind === 'zombie' ? 2.2 : 2.6) / f.scale;
            const swing = Math.sin(f.walk) * Math.min(1, speed / 2.5);
            if (f.kind === 'dummy') { f.torso.rotation.y = -aim; f.torso.rotation.z = -f.tiltX; f.torso.rotation.x = f.tiltZ; }
            else if (u.kind === 'soldier') poseSoldier(f, u, aim, speed, swing, dt, alpha, u.id === localId ? view : null);
            else poseZombie(f, u, aim, swing, dt);
            healthBar(f, u, show && u.id !== localId && (u.kind === 'soldier' || u.hp < u.maxHp), view);
            laser(f, u, world, show && u.kind === 'soldier' && u.id !== view.hideId && u.weapons[u.cur].s.laser, x, z, aim);
            if (f.ring) f.ring.material.color.setHex(u.id === localId ? 0xffffff : C().teamColors[u.team]);
        }
        // Units gone from the world (dead zombies) were handed to `die`; anything else left is dropped.
        for (const [id, f] of figs) if (!live.has(id) && !f.dead) { scene.remove(f.group); if (f.bar) scene.remove(f.bar.group); figs.delete(id); }
        updateCorpses(dt, vs);
    }

    const JOLTS = [['magOut', 0, 'magOut'], ['magIn', 0, 'magIn'], ['bolt', 0, 'bolt'], ['back', 0, 'cycle']], DRAW = [['end', -0.08, 'draw']], SHELL = [['end', 0, 'shellIn']];
    const st = { ads: 0, sprint: false, stepRate: 0, grounded: true, crouch: 0, strafe: 0, turnYaw: 0, turnPitch: 0, turnRoll: 0, action: null, empty: false, lockBack: false, style: null };
    const at = new THREE.Vector3(), rot = [0, 0, 0], elbow = new THREE.Vector3(), way = new THREE.Vector3(), bend = new THREE.Vector3();
    function poseSoldier(f, u, aim, speed, swing, dt, alpha, view) {
        // Legs turn toward the walk, never more than ~100 degrees from the aim (it walks backward instead).
        let back = 1;
        if (speed > 0.3) {
            let m = Math.atan2(u.vz, u.vx);
            if (Math.abs(M.angleDiff(aim, m)) > 1.75) { m = M.wrap(m + Math.PI); back = -1; }
            f.legAngle = lerpAngle(f.legAngle, m, M.damp(14, dt));
        } else f.legAngle = lerpAngle(f.legAngle, aim, M.damp(6, dt));
        f.legs.rotation.y = -f.legAngle;
        f.legL.rotation.z = swing * 0.7 * back; f.legR.rotation.z = -swing * 0.7 * back;

        const w = u.weapons[u.cur], W = C().weapons[w.type], S = C().figure, mk = JSON.stringify(w.mods);
        if (f.gunType !== w.type || f.gunMods !== mk) {
            if (f.rig) f.hold.remove(f.rig.root);
            f.rig = GunRig.create(Guns.make(w.type, w.mods, f.gunMat), { ...S.hands, wide: S.gunWide, item: kind => Guns.grenade(kind, f.gunMat) });
            f.hold.add(f.rig.root);
            f.gunType = w.type; f.gunMods = mk;
        }
        // What the hands are doing, now rather than at the last step.
        const a = Weapons.action(u, alpha * C().sim.step), D = f.rig.gun.data;
        st.ads = u.ads || 0; st.stepRate = speed / S.stride; st.action = a; st.empty = w.ammo <= 0; st.lockBack = !!W.lockBack; st.style = D.style;
        st.strafe = view && view.fps ? M.clamp((-u.vx * Math.sin(aim) + u.vz * Math.cos(aim)) / C().unit.runSpeed, -1, 1) : 0;
        st.turnYaw = view && view.turn ? view.turn[0] : 0; st.turnPitch = view && view.turn ? view.turn[1] : 0;
        for (const c of f.jolts.step(a, a.type === 'draw' ? DRAW : a.type === 'shells' && a.phase === 'insert' ? SHELL : JOLTS)) f.anim.impulse(c[2]);
        if (foley) for (const c of f.clock.step(a, foleyCues(W.model, a))) foley(u, c[2], c[3] || 0);
        const p = f.anim.update(dt, st);

        // The gun at the chest, nearer the eye line when aiming; the body turns a little with a throw.
        f.recoil *= Math.exp(-dt * 16);
        const go = a.type === 'throw' ? a.marks.out : 0, wind = a.type !== 'throw' ? 0 : a.p < go ? -Math.sin(a.p / go * Math.PI * 0.5) : Math.max(0, 1 - (a.p - go) / 0.35) * 0.8;
        f.twist += (wind * S.throwTwist - f.twist) * M.damp(24, dt);
        const k = st.ads;
        for (let i = 0; i < 3; i++) { at.setComponent(i, M.lerp(S.hold[i], S.aim[i], k)); rot[i] = M.lerp(S.holdRot[i], 0, k); }
        at.z += f.recoil;
        f.rig.place(p, at, rot, null, S.poseScale);
        f.torso.rotation.y = -aim + f.twist;
        f.torso.position.y = 0.72 + Math.abs(swing) * 0.05;
        f.torso.rotation.z = -f.tiltX - k * 0.1; f.torso.rotation.x = f.tiltZ;
        f.head.rotation.x = k * 0.22; // cheek on the stock
        limb(f.armR, f.rig.right, S); limb(f.armL, f.rig.left, S);
        f.ring.visible = true;
    }
    // An arm from its shoulder to `hand`, the elbow bent out toward its pole.
    function limb(arm, hand, S) {
        way.subVectors(hand, arm.shoulder);
        const d = way.length() || 1e-4, L = S.armLength / S.gunScale / 2, h = Math.sqrt(Math.max(0, L * L - d * d / 4));
        way.divideScalar(d);
        bend.copy(arm.pole).addScaledVector(way, -arm.pole.dot(way)).normalize();
        elbow.copy(arm.shoulder).addScaledVector(way, d / 2).addScaledVector(bend, h);
        const t = S.armThick / S.gunScale;
        GunRig.stretch(arm.upper, arm.shoulder, elbow, t); GunRig.stretch(arm.fore, elbow, hand, t * 0.9);
        arm.hand.position.copy(hand); arm.hand.quaternion.copy(arm.fore.quaternion); arm.hand.scale.set(t * 1.02, t * 1.02, t * 1.02);
    }
    // The handling sounds of what the hands are doing (gameConfig.foley), as cues with the length they were timed for.
    const cueLists = new Map();
    function foleyCues(model, a) {
        const F = C().foley, G = F[model] || {};
        const set = a.type === 'reload' ? G[a.kind] : a.type === 'cycle' ? G.cycle : a.type === 'shells' ? (G.shells || {})[a.phase] : a.type === 'inspect' ? F.inspect[a.phase] : F[a.type];
        if (!set) return null;
        let l = cueLists.get(set);
        if (!l) { l = set.cues.slice(); l.stretch = set.dur; cueLists.set(set, l); }
        return l;
    }

    function poseZombie(f, u, aim, swing, dt) {
        f.legs.rotation.y = -aim; f.torso.rotation.y = -aim;
        f.legL.rotation.z = swing * 0.55; f.legR.rotation.z = -swing * 0.55;
        let lean = f.lean, armUp = 0;
        const armSwing = Math.sin(f.walk * 0.5) * 0.12, st = u.state;
        if (st === 'windup' || st === 'spitWindup') { armUp = 0.9; lean -= 0.2; }
        else if (st === 'recover') { armUp = -0.5; lean += 0.25; }
        else if (st === 'chargeWindup') { lean -= 0.35; armUp = 0.6; }
        else if (st === 'charge') { lean += 0.55; armUp = -0.3; }
        if (u.staggerT > 0) lean -= 0.35;
        f.armUp = M.lerp(f.armUp || 0, armUp, M.damp(st === 'recover' ? 30 : 12, dt));
        f.armL.rotation.z = f.armUp + armSwing; f.armR.rotation.z = f.armUp - armSwing;
        f.torso.rotation.z = -lean - f.tiltX; f.torso.rotation.x = f.tiltZ;
        f.torso.position.y = 0.66 + Math.abs(swing) * 0.04;
        // Rising from the ground, or about to burst.
        f.group.position.y = u.spawnT > 0 ? -1.7 * (u.spawnT / 0.9) : 0;
        if (st === 'fuse') { const p = 1 + Math.abs(Math.sin(performance.now() * 0.03)) * 0.25; f.group.scale.setScalar(f.scale * f.vs * p); }
    }

    // ---- shots ----
    // A shot from soldier `id` with gun `type`: the gun kicks.
    function fire(id, type) {
        const f = figs.get(id);
        if (!f || !f.anim) return;
        const W = C().weapons[type];
        f.anim.fire(W.vis, Guns.boltOnFire(type));
        f.recoil = Math.min(0.12, f.recoil + W.vis.back * C().figure.recoil);
    }

    // ---- hits and deaths ----
    // A hit along (dx, dz): flash, punch and lean the figure away.
    function hit(id, dx, dz, dmg) {
        const f = figs.get(id);
        if (!f || f.dead) return;
        const k = M.clamp(dmg / 25, 0.3, 1);
        f.flash = 1; f.punch = k;
        // Lean in the figure's own frame: rotate the push into torso space.
        const a = -f.torso.rotation.y, cx = Math.cos(a), sz = Math.sin(a);
        const fx = dx * cx + dz * sz, fz = -dx * sz + dz * cx;
        f.tiltX += fx * 0.35 * k; f.tiltZ += fz * 0.35 * k;
    }

    // Works from the death event alone: a dead zombie has already left the world.
    function die(id, ev, gibbed) {
        const f = figs.get(id);
        if (!f || f.dead) return null;
        f.dead = true;
        if (f.bar) { scene.remove(f.bar.group); f.bar = null; }
        if (f.laser) { scene.remove(f.laser); f.laser = null; }
        if (f.ring) f.ring.visible = false;
        if (f.kind === 'zombie') figs.delete(id);
        if (gibbed) { scene.remove(f.group); return f; }
        f.group.visible = true;
        if (f.eyeMat) f.eyeMat.color.setHex(0x202020);
        for (const m of f.mats) m.emissive.setScalar(0);
        let dx = ev.dx, dz = ev.dz;
        if (!dx && !dz) { const aim = -f.torso.rotation.y; dx = Math.cos(aim + Math.PI); dz = Math.sin(aim + Math.PI); }
        const l = Math.hypot(dx, dz) || 1;
        corpses.push({ f, dx: dx / l, dz: dz / l, t: 0, slide: Math.min(1.6, 0.4 + (ev.overkill || 0) / 30), x0: f.group.position.x, z0: f.group.position.z, axis: new THREE.Vector3(dz / l, 0, -dx / l), q0: f.group.quaternion.clone() });
        return f;
    }
    const tmpQ = new THREE.Quaternion();
    function updateCorpses(dt, vs) {
        const life = C().feel.corpseTime;
        for (let i = corpses.length - 1; i >= 0; i--) {
            const c = corpses[i];
            c.t += dt;
            c.f.group.scale.setScalar(c.f.scale * vs); // follows a change of view
            const p = Math.min(1, c.t / 0.45), e = p * p;
            tmpQ.setFromAxisAngle(c.axis, e * Math.PI / 2 * 0.98);
            c.f.group.quaternion.copy(tmpQ).multiply(c.q0);
            const s = 1 - Math.pow(1 - Math.min(1, c.t / 0.5), 3);
            c.f.group.position.set(c.x0 + c.dx * c.slide * s, 0.12 * Math.sin(p * Math.PI) * (p < 1 ? 1 : 0), c.z0 + c.dz * c.slide * s);
            if (c.f.kind === 'zombie' && c.t > life) {
                c.f.group.position.y = -(c.t - life) * 0.6;
                if (c.t > life + 2) { scene.remove(c.f.group); corpses.splice(i, 1); }
            }
        }
    }
    // Back on its feet (a practice dummy).
    function revive(f) {
        f.dead = false;
        const i = corpses.findIndex(c => c.f === f);
        if (i >= 0) corpses.splice(i, 1);
        f.group.quaternion.identity(); f.tiltX = f.tiltZ = f.flash = f.punch = 0;
    }
    // Colours of a figure, for its gibs.
    function colors(id) {
        const f = figs.get(id);
        return f ? f.mats.map(m => m.color.getHex()) : [0x6f8a5c];
    }

    return { init, clear, update, hit, die, colors, box, fire, muzzle, pose: id => { const f = figs.get(id); return f && f.anim ? f.anim.pose : null; }, figure: id => figs.get(id) };
})();
