// Every tunable number of the game lives here. Plain data, no logic.
// Angles are in degrees, distances in metres (one map tile = 1 m),
// times in seconds, speeds in metres per second.
const gameConfig = {
    sim: { step: 1 / 60, maxFrame: 0.1 },

    map: {
        wallHeight: 2.2,
        coverHeight: 0.95
    },

    // The arenas. Each is one quarter, the top-left corner, turned four
    // times about the centre, so all four corner spawns are equal:
    //   #  wall: blocks movement, bullets and sight
    //   =  crate: blocks movement and bullets, not sight
    //   "  bush: hides whoever stands in it
    //   .  ground      ,  indoor floor
    //   S  spawn       L  loot spot
    // `zone`: the safe zone's first radius (it covers the whole map) and its
    // phases: wait, then shrink to `to` over `shrink` seconds; `dps` hurts
    // anyone outside from that phase's shrink on.
    // `ai`: bots search their own corner for `lootPhase` seconds (a random
    // time between the two), staying within `home` metres of it, except that
    // a bot with only its pistol goes `gunRadius` (in its own quarter) for a gun.
    maps: {
        small: {
            name: '小地图',
            zone: {
                startRadius: 35,
                phases: [
                    { wait: 25, shrink: 15, to: 26, dps: 3 },
                    { wait: 15, shrink: 12, to: 17, dps: 6 },
                    { wait: 12, shrink: 10, to: 9, dps: 10 },
                    { wait: 10, shrink: 9, to: 4, dps: 16 },
                    { wait: 8, shrink: 8, to: 0, dps: 26 }
                ]
            },
            ai: { lootPhase: [28, 45], home: 10, gunRadius: 19 },
            quadrant: [
                '########################',
                '#.........""""..........',
                '#..S...=..""""..........',
                '#......=.......#######..',
                '#..............#,,,,,#..',
                '#..==..........,,,L,,#..',
                '#..............#,,,=,,..',
                '#.....#####....#,,,,,#..',
                '#.....#........###,###..',
                '#.....#..L..............',
                '#.......................',
                '#.###,,###...""".....==.',
                '#.#,,,,,,#...""".....L..',
                '#.#,,L,,,,..."""........',
                '#.#,,,,,,#..............',
                '#.####,###.......#......',
                '#................#..=...',
                '#..........==....#......',
                '#...L...................',
                '#"""..........L.....=...',
                '#"""....#...............',
                '#"""....#.......""".....',
                '#.......#.......""".....',
                '#.......................'
            ]
        },
        medium: {
            name: '中地图',
            zone: {
                startRadius: 46.5,
                phases: [
                    { wait: 35, shrink: 20, to: 36, dps: 3 },
                    { wait: 20, shrink: 16, to: 24, dps: 6 },
                    { wait: 16, shrink: 14, to: 13, dps: 10 },
                    { wait: 12, shrink: 12, to: 5, dps: 16 },
                    { wait: 10, shrink: 10, to: 0, dps: 26 }
                ]
            },
            ai: { lootPhase: [45, 75], home: 14, gunRadius: 26 },
            quadrant: [
                '################################',
                '#.......................""""""..',
                '#.........#.............""""""..',
                '#..S...=..#..##########.........',
                '#......=..#..#,,,,,,,,,...L.....',
                '#.........#..#,,,,,,,,,.........',
                '#.........#..,,,,,L,=,#.........',
                '#..==........,,,,,,,,,#..#####..',
                '#............#,==,,,,,#..#......',
                '#............#,,,,,,,,#..#..=...',
                '#.#####......####,,####..#......',
                '#...............................',
                '#.......................==....L.',
                '#...........""".............#...',
                '#.###,,###..""".#####.......#...',
                '#.#,,,,,,#..""".#...........#...',
                '#.#,L,,,,#......#.L.........#...',
                '#.#,,,,,,,......#...=."""...#...',
                '#.#,,,,,,,......#.....""".......',
                '#.,,,,,,,#............""".......',
                '#.#,,,,=,#......................',
                '#.########..........##..........',
                '#............................==.',
                '#...L...........................',
                '#......#...#####.....L..........',
                '#"""...#........................',
                '#"""...#..................==....',
                '#"""...#.....==...........=.....',
                '#......#........."""............',
                '#...........L...."""..=.........',
                '#................"""..=.........',
                '#...............................'
            ]
        },
        large: {
            name: '大地图',
            zone: {
                startRadius: 58,
                phases: [
                    { wait: 45, shrink: 24, to: 44, dps: 3 },
                    { wait: 25, shrink: 18, to: 30, dps: 6 },
                    { wait: 18, shrink: 15, to: 17, dps: 10 },
                    { wait: 14, shrink: 13, to: 7, dps: 16 },
                    { wait: 10, shrink: 10, to: 0, dps: 26 }
                ]
            },
            ai: { lootPhase: [55, 90], home: 17, gunRadius: 32 },
            quadrant: [
                '########################################',
                '#...............""""""..................',
                '#..S....=.......""""""..........=.......',
                '#.......=...........................L...',
                '#..............#########................',
                '#..==..........#,,,,,,,#.....#######....',
                '#..............#,,,L,,,,.....#,,,,,#....',
                '#..............,,,,,,,,#.....,,,=,,#....',
                '#.....#........#,,=,,,,#.....#,,,,,#....',
                '#.....#........####,####.....###,###....',
                '#.....#.....L...........................',
                '#.....#.................................',
                '#...........""""".........==............',
                '#.#####.....""""".....L...==......#.....',
                '#...........""""".................#.....',
                '#.................................#..L..',
                '#......=.........#####,####.......#.....',
                '#.###,,###.......#,,,,,,,,#.............',
                '#.#,,,,,,#.......#,,,,=,,,#.............',
                '#.#,,L,,,,.......,,,,,L,,,,.....=.......',
                '#.#,,,,,,#.......#,,,,,,,,#.....=.......',
                '#.#,,,,=,#.......#,,=,,,,,#.............',
                '#.########.......####,#####.............',
                '#...............................""""....',
                '#.......................L.......""""....',
                '#..........==...................""""....',
                '#....L.....==............#..............',
                '#........................#....=.........',
                '#""""................#####....=.....L...',
                '#""""...................................',
                '#""""......#,,,,#.......................',
                '#..........#,L,,#.......""".......==....',
                '#..........#,,,,#.......""".............',
                '#..........##,###.......""".............',
                '#.......................................',
                '#.........=.........L...........#.......',
                '#.........=.....................#.......',
                '#...............==..............#.......',
                '#.......................................',
                '#.......................................'
            ]
        },
        // The practice range (not offered with the other maps). Offsets are metres
        // from the middle, where you start. racks: ['gun', type, '', x, z] or
        // ['mod', slot, attachment, x, z]; dummies: [x, z, [x, z] walked and back].
        range: {
            name: '训练场', hidden: true,
            racks: [
                ['gun', 'smg', '', -4.5, -4.2], ['gun', 'rifle', '', -2.7, -4.2], ['gun', 'heavy', '', -0.9, -4.2], ['gun', 'shotgun', '', 0.9, -4.2], ['gun', 'marksman', '', 2.7, -4.2],
                ['mod', 'muzzle', 'suppressor', -5.6, 3.6], ['mod', 'muzzle', 'compensator', -4.2, 3.6], ['mod', 'mag', 'extended', -2.8, 3.6], ['mod', 'mag', 'quick', -1.4, 3.6],
                ['mod', 'optic', 'laser', 0, 3.6], ['mod', 'optic', 'scope', 1.4, 3.6], ['mod', 'ammo', 'ap', 2.8, 3.6], ['mod', 'ammo', 'hollow', 4.2, 3.6]
            ],
            dummies: [[5, -1], [7.5, 0.8], [10, -0.8], [13.5, 0.2], [8.5, -5.5, [0, 3.2]], [11.5, 5.5, [0, -3.2]], [-9.5, -1.5], [-9.5, 1.5], [-13, 0, [0, 4]]],
            quadrant: [
                '################',
                '#...............',
                '#.S.............',
                '#...==......L...',
                '#...=...........',
                '#...............',
                '#.......####....',
                '#.......#.......',
                '#...............',
                '#.""............',
                '#.""............',
                '#...............',
                '#...............',
                '#...............',
                '#...............',
                '#...............'
            ]
        }
    },
    // Online matches play these in turn, one a round.
    mapOrder: ['small', 'medium', 'large'],

    camera: {
        fov: 38,            // vertical field of view
        tilt: 20,           // camera lean back from straight down
        halfWidth: 15.5,    // metres always visible left and right of the player
        // ... and, in play, the sight range of whoever you watch plus this
        // margin stays in view in every direction (the camera backs off as far
        // as the screen's shape needs): what you see, and whoever sees you with
        // the same sight, is on the screen (a marksman rifle or a 4x scope sees further).
        sightMargin: 0.5,
        lookAhead: 4.2,     // camera leads the aim by this much
        follow: 9,          // follow sharpness (higher = stiffer)
        maxTrauma: 1, traumaDecay: 1.6, shakeMove: 0.55, shakeRoll: 0.02,
        // Behind the title screen: a calm, wide camera that drifts after one bot at a time.
        demo: { halfWidth: 21, follow: 1.2, lookAhead: 0, switchEvery: 14 },
        // On a phone the camera stays centred on you (0) instead of leading the aim (1),
        // single shots do not shake it, and other shakes are scaled by touchShake.
        touchLead: 0, touchShake: 0.5,
        // From above, soldiers and zombies are drawn this much larger than life
        // (only the picture: bodies and hits keep their sizes); first person is 1.
        figureScale: 1.3
    },

    // How a blocky soldier holds a gun. chest: where the hands' frame sits on the
    // torso (x ahead, y up, z right); in it x is right, y up and -z ahead, in
    // metres of the gun's own size, drawn gunScale times larger. hold / aim: the
    // grip at rest and down the sights; hands: where a hand goes off the gun
    // (pouches, a throw); poseScale: how large the shared motion shows from
    // above; recoil: extra kick back; throwTwist: radians the body winds up.
    figure: {
        gunScale: 1.45, gunWide: 1.6, gunBright: 1.7, chest: [0.05, 0.46, 0],
        hold: [0.07, -0.08, -0.26], holdRot: [0, 0.03, 0], aim: [0.03, 0, -0.24],
        hands: { pouch: [-0.14, -0.3, -0.12], pouchR: [0.18, -0.3, -0.1], throwBack: [-0.34, 0.22, 0.12], throwOut: [-0.08, 0.16, -0.62] },
        poseScale: 1.2, recoil: 0.8, throwTwist: 0.55, stride: 1.9, armLength: 0.78, armThick: 0.14
    },

    // First person. Look speeds are radians per pixel at sensitivity 1.
    fps: {
        fov: 75, eye: 1.6, near: 0.05, pitchLimit: 1.15, bob: 0.035, bobRate: 1.8,
        fogNear: 7, fogFar: 28,
        mouseLook: 0.0022, touchLook: 0.0048
    },

    // Phone controls seen from above. The right stick only turns the aim (and
    // with it the view cone): the aim turns toward where it points at
    // `aimTurn` radians/s (times the touch sensitivity), so a flip from left
    // to right sweeps through up or down. Walking with the left stick only
    // drifts the aim toward the walk at `moveTurn`. Firing is automatic (autoFire).
    touch: { stick: 62, deadzone: 0.18, aimTurn: 11, moveTurn: 2.2, aimLine: 0.9 },

    // From above, a red fan from your gun shows where your next rounds may go,
    // out to the first wall or the gun's range, every frame: wider on the move
    // and in long bursts, narrower down the sights. Single rounds scatter in a
    // bell curve, so it is drawn `sigmas` deviations wide (2: 19 rounds in 20
    // stay inside); a shotgun's pellets fill it. fill / edge: opacity by the
    // gun, fading to `far` of that at full range; busy: share left while the
    // hands cannot fire (reload, swap, throw).
    spreadFan: { color: 0xff3030, sigmas: 2, fill: 0.24, edge: 0.75, far: 0.15, line: 0.05, start: 0.9, ease: 22, busy: 0.35 },

    // Phones fire by themselves, in both views: while an enemy your team sees
    // is on the aim line (the line passes within its body plus `margin`
    // metres, wider by a shotgun's spread), in range and with a clear shot.
    // Seen from above the aim also leans onto such an enemy within
    // `assistCone` degrees of where the right stick points, or, with the stick
    // let go, of the aim, turning at up to `track` radians/s (0 cone: off).
    autoFire: { margin: 0.3, assistCone: 10, track: 5.5 },

    unit: {
        radius: 0.42,
        hp: 100,
        maxArmor: 100,       // three equal layers (one armour pick-up each)
        runSpeed: 5.0,
        // The stick sets the speed in a straight line, a run at `fullStick`.
        // Footsteps are silent at `sneakSpeed` and below; faster, they carry
        // further and louder in a straight line, out to hearing.stepRange at a run.
        sneakSpeed: 2.3,     // the sneak key's speed
        fullStick: 0.9,      // a stick pushed this far runs
        accel: 38,
        stride: 1.9,         // metres between two audible steps
        healRate: 20,        // medkit heals over time, hp per second
        pickupRadius: 0.95,  // consumables are taken by walking over them
        interactRadius: 1.5  // weapons and attachments need the pick-up key
    },

    vision: {
        fov: 100,            // the view cone
        range: 11,
        nearRadius: 2.4,     // a small circle all round
        rays: 240,
        edgeSoft: 7,         // cone edge blend, degrees
        wallBite: 0.35,      // light reaches this far into a wall face
        bushRevealDist: 2.4, // someone in a bush is seen only this close
        shotReveal: 1.0,     // firing from a bush shows you this long
        darkness: 0.30       // brightness of what lies outside your sight
    },

    hearing: {
        stepRange: 12,       // footsteps at a full run carry this far (less when slower)
        shotRange: 34,       // an unsuppressed shot carries this far
        zombieStepRange: 10,
        groanRange: 16,
        markerJitter: 0.5,   // a heard noise is drawn this far off its true spot
        markerLife: 1.3,
        flyby: 2.4,          // an enemy round passing this close to you is heard going by ...
        supersonic: 80,      // ... as a sharp crack if it flies at least this fast (m/s), else as a whiz
        // From above, a ring round you shows how far your footsteps carry right now. It
        // follows your speed every frame, `ease` how fast (higher = stiffer): a line
        // `line` metres wide with a glow `glow` metres deep inside it, going from the
        // `quiet` colour to `loud` as they get louder; silent, it shrinks away.
        selfRing: { ease: 14, line: 0.12, glow: 2.2, quiet: 0x9fd8ff, loud: 0xff9a2a }
    },

    zone: {
        tick: 0.5            // damage is dealt in ticks this far apart (each map has its own phases)
    },

    // spread, moveSpread, bloom, bloomMax: degrees; bloomRecover: degrees/s.
    // reload: seconds with rounds left in the magazine; reloadEmpty: with none
    // (the bolt or slide is worked too). marks: when the old magazine leaves,
    // the new one is home (from then on the rounds count, even if you swap
    // guns) and the bolt closes, as fractions of that reload; the animation
    // and the sounds keep to the same beats. draw: seconds to bring the gun up.
    // cycle: a pump or bolt worked by hand after each shot, inside `interval`.
    // aim: aiming down the sights: time to get there, and the first-person zoom.
    // vis: the kick you see (render/rig/weapon_anim.js); flash: the muzzle
    // flash (size, and light: its share of the full light); model: its model (render/gun_data.js).
    weapons: {
        pistol: {
            name: 'P9 手枪', short: 'P9', tier: 0, dmg: 15, pellets: 1, interval: 0.22, mag: 12, reload: 1.05, reloadEmpty: 1.35,
            spread: 2.0, moveSpread: 2.5, bloom: 1.6, bloomMax: 7, bloomRecover: 14,
            speed: 62, range: 18, knock: 1.4, shake: 0.12, kick: 0.06, len: 0.32, sound: 'pistol',
            model: 'pistol', draw: 0.3, aim: { time: 0.14, zoom: 1.1 }, lockBack: true,
            marks: { tac: { magOut: 0.45, magIn: 0.75 }, empty: { magOut: 0.17, magIn: 0.57, bolt: 0.855 } },
            vis: { back: 0.05, rise: 0.22, roll: 0.05, side: 0.004, adsBack: 0.045, cam: 0.6, camRoll: 0.5 },
            flash: { size: 0.12, light: 0.7 }
        },
        smg: {
            name: '蜂刺 冲锋枪', short: '蜂刺', tier: 1, dmg: 11, pellets: 1, interval: 0.072, mag: 32, reload: 1.6, reloadEmpty: 1.9,
            spread: 3.2, moveSpread: 2.0, bloom: 0.9, bloomMax: 7, bloomRecover: 18,
            speed: 68, range: 17, knock: 1.0, shake: 0.08, kick: 0.04, len: 0.55, sound: 'smg',
            model: 'mp5', draw: 0.35, aim: { time: 0.17, zoom: 1.2 },
            marks: { tac: { magOut: 0.28, magIn: 0.637, bolt: 0.773 }, empty: { magOut: 0.281, magIn: 0.652, bolt: 0.817 } },
            vis: { back: 0.03, rise: 0.04, roll: 0.05, side: 0.006, adsBack: 0.035, cam: 0.35, camRoll: 0.5 },
            flash: { size: 0.14, light: 0.8 }
        },
        rifle: {
            name: 'AR-7 突击步枪', short: 'AR-7', tier: 2, dmg: 16, pellets: 1, interval: 0.11, mag: 28, reload: 1.8, reloadEmpty: 2.15,
            spread: 1.5, moveSpread: 3.5, bloom: 1.1, bloomMax: 6, bloomRecover: 12,
            speed: 85, range: 26, knock: 1.8, shake: 0.14, kick: 0.07, len: 0.8, sound: 'rifle',
            model: 'm4a1', draw: 0.4, aim: { time: 0.2, zoom: 1.35 }, lockBack: true,
            marks: { tac: { magOut: 0.4, magIn: 0.53 }, empty: { magOut: 0.18, magIn: 0.79, bolt: 0.9 } },
            vis: { back: 0.038, rise: 0.05, roll: 0.035, side: 0.005, adsBack: 0.042, cam: 0.4, camRoll: 0.35 },
            flash: { size: 0.16, light: 0.85 }
        },
        heavy: {
            name: 'KV-7 重型步枪', short: 'KV-7', tier: 2, dmg: 20, pellets: 1, interval: 0.145, mag: 24, reload: 2.0, reloadEmpty: 2.5,
            spread: 1.9, moveSpread: 4, bloom: 1.7, bloomMax: 8, bloomRecover: 12,
            speed: 78, range: 24, knock: 2.6, shake: 0.18, kick: 0.09, len: 0.85, sound: 'heavy',
            model: 'akm', draw: 0.45, aim: { time: 0.24, zoom: 1.25 },
            marks: { tac: { magOut: 0.22, magIn: 0.58 }, empty: { magOut: 0.16, magIn: 0.48, bolt: 0.78 } },
            vis: { back: 0.055, rise: 0.085, roll: 0.06, side: 0.008, adsBack: 0.06, cam: 0.75, camRoll: 0.7 },
            flash: { size: 0.2, light: 1 }
        },
        shotgun: {
            // Loads shell by shell: `reloadStart` to get ready, then `reload` per shell; firing
            // stops it. `reloadTail`: hands back on the gun after the last one (a pump if it had
            // run dry), only seen: it does not hold up the next shot.
            name: '破门者 霰弹枪', short: '破门者', tier: 2, dmg: 11, pellets: 8, interval: 0.8, mag: 6, reload: 0.42,
            reloadMode: 'shell', reloadStart: 0.3, reloadTail: 0.4, cycle: 0.56,
            spread: 11, moveSpread: 2, bloom: 0, bloomMax: 0, bloomRecover: 10,
            speed: 60, range: 11, knock: 0.6, shake: 0.38, kick: 0.2, len: 0.72, sound: 'shotgun', selfKnock: 0.4,
            model: 'shotgun', draw: 0.42, aim: { time: 0.22, zoom: 1.15 },
            vis: { back: 0.1, rise: 0.16, roll: 0.07, side: 0.01, adsBack: 0.1, cam: 1.5, camRoll: 1 },
            flash: { size: 0.3, light: 1.3 }
        },
        marksman: {
            name: '长啸 射手步枪', short: '长啸', tier: 3, dmg: 58, pellets: 1, interval: 0.85, mag: 6, reload: 2.2, reloadEmpty: 2.9,
            spread: 0.35, moveSpread: 5, bloom: 3, bloomMax: 6, bloomRecover: 9,
            speed: 130, range: 40, knock: 5, shake: 0.32, kick: 0.16, len: 1.05, sound: 'marksman',
            visionRange: 1.12, pierce: 1,
            model: 'm700', draw: 0.5, cycle: 0.7, aim: { time: 0.28, zoom: 2.4, scope: true },
            marks: { tac: { magOut: 0.23, magIn: 0.73 }, empty: { boltOpen: 0.19, magOut: 0.337, magIn: 0.613, bolt: 0.828 } },
            vis: { back: 0.12, rise: 0.19, roll: 0.06, side: 0.01, adsBack: 0.1, cam: 1.7, camRoll: 1 },
            flash: { size: 0.26, light: 1.2 }
        }
    },
    // Aiming (hold the right mouse button): the spread, standing and moving, is
    // multiplied by `spread` and the running speed by `speed` once fully aimed.
    // scopeZoom: at least this much first-person zoom with the 4x scope fitted.
    // tap: a click of the button shorter than this many seconds picks up instead.
    ads: { spread: 0.55, speed: 0.6, scopeZoom: 2.8, tap: 0.22 },
    // An empty gun reloads by itself this long after its last shot (0: only when
    // you press fire or reload). A reload pressed too early (gun coming up, pump
    // or bolt still moving) is remembered for `reloadBuffer` seconds.
    autoReload: 0.2,
    reloadBuffer: 0.8,
    // Where in a pump or bolt cycle the bolt is back and home, and in the tail of
    // a shell-by-shell reload the pump (fractions; for the sounds and the brass).
    cycleMarks: { back: 0.3, fwd: 0.55 },
    pumpMarks: { back: 0.45, fwd: 0.7 },
    // Looking the gun over (key I), a look at both sides: only for show; firing,
    // reloading, swapping or aiming ends it, the gun coming back over `cancel` seconds.
    inspect: { dur: 5.8, cancel: 0.2, marks: { up: 0.0862, away: 0.2241, far: 0.2759, turn: 0.5431, turned: 0.6121, back: 0.6552, near: 0.7069, down: 0.919 } },

    // The sounds of hands on a gun, by gun model: what is heard at each beat of a
    // reload, a pump or bolt, shells going in, a draw, a throw and a look. A cue is
    // [anchor, seconds after it, sound (ui/foley_synth.js), dB]; the anchor is
    // 'start', 'end' or a mark of that action. `dur` is the length the seconds were
    // timed for: they stretch with the real one (render/rig/action_clock.js).
    // near / nearRange: how loud, and out to how many metres, another soldier's are.
    foley: {
        gain: 0.75, near: 0.6, nearRange: 8,
        pistol: {
            tac: { dur: 1.5, cues: [['start', 0.06, 'rustle', -4], ['magOut', -0.01, 'g17MagRelease'], ['magIn', -0.235, 'g17MagTouch'], ['magIn', -0.035, 'g17MagEnter'], ['magIn', 0, 'g17MagSeat'], ['end', -0.07, 'rustle', -8], ['end', -0.03, 'g17MagDrop', -12], ['end', 0.12, 'magGround', -4]] },
            empty: { dur: 2, cues: [['start', 0.05, 'rustle', -4], ['magOut', 0, 'g17MagDrop'], ['magOut', 0.045, 'g17MagDrop', -3], ['magOut', 0.09, 'g17MagDrop', -4], ['magIn', -0.4, 'g17MagTouch', -14], ['magIn', -0.24, 'g17MagEnter'], ['magIn', -0.155, 'tick', -14], ['magIn', -0.07, 'g17MagTouch', -6], ['magIn', -0.035, 'g17MagEnter'], ['magIn', 0, 'g17MagSeat', -2], ['magIn', 0.18, 'tick', -14], ['bolt', -0.335, 'slideGrab', -4], ['bolt', -0.195, 'tick', -10], ['bolt', -0.16, 'slideClick', -4], ['bolt', -0.12, 'slideClick', -4], ['bolt', -0.085, 'g17SlideBack'], ['bolt', -0.04, 'tick', -2], ['bolt', 0, 'g17SlideHome'], ['end', -0.03, 'tick', -10], ['end', 0, 'g17MagDrop', -14]] }
        },
        mp5: {
            tac: { dur: 2.55, cues: [['start', 0.05, 'rustle', -6], ['start', 0.28, 'tick', -4], ['start', 0.325, 'tick', -5], ['start', 0.36, 'mp5LeverLock'], ['start', 0.445, 'tick', -12], ['magOut', -0.105, 'mp5MagRelease'], ['magOut', 0, 'mp5MagOut'], ['magOut', 0.3, 'rustle', -8], ['magIn', -0.3, 'tick', -8], ['magIn', -0.23, 'tick', -10], ['magIn', -0.195, 'tick', -13], ['magIn', -0.11, 'mp5MagEnter'], ['magIn', 0, 'mp5MagSeat'], ['bolt', 0, 'mp5LeverSlap', -4], ['bolt', 0.09, 'tick'], ['bolt', 0.125, 'mp5BoltHome'], ['bolt', 0.17, 'tick', -6], ['end', -0.2, 'tick', -12], ['end', -0.08, 'tick', -10], ['end', -0.045, 'mp5Grip']] },
            empty: { dur: 2.6, cues: [['start', 0.05, 'rustle', -6], ['start', 0.28, 'tick', -4], ['start', 0.325, 'tick', -5], ['start', 0.36, 'mp5LeverLock'], ['start', 0.395, 'tick', -2], ['start', 0.54, 'tick', -10], ['magOut', -0.115, 'mp5MagRelease'], ['magOut', 0, 'mp5MagOut'], ['magOut', 0.46, 'magGround', -10], ['magIn', -0.29, 'tick', -11], ['magIn', -0.22, 'tick', -10], ['magIn', -0.095, 'mp5MagEnter'], ['magIn', 0, 'mp5MagSeat'], ['bolt', -0.035, 'mp5Grip', -8], ['bolt', 0, 'mp5LeverSlap'], ['bolt', 0.105, 'mp5BoltHome'], ['bolt', 0.15, 'tick', -6], ['end', -0.145, 'tick', -6], ['end', -0.03, 'mp5Grip', -5], ['end', 0.01, 'mp5Grip', -4]] }
        },
        m4a1: {
            tac: { dur: 2, cues: [['magOut', -0.084, 'rifleMagRelease', 3], ['magOut', -0.012, 'rifleMagOut', 3], ['magIn', -0.36, 'rifleMagTouch', -10], ['magIn', -0.324, 'rifleMagTouch', -8], ['magIn', -0.24, 'rifleMagEnter'], ['magIn', 0, 'rifleMagSeat', 2], ['magIn', 0.044, 'tick', -7]] },
            empty: { dur: 2.2, cues: [['start', 0.05, 'rustle', -5], ['magOut', -0.04, 'rifleMagRelease', -3], ['magOut', -0.012, 'rifleMagOut'], ['magIn', -0.8, 'rustle', -5], ['magIn', -0.532, 'tick', -13], ['magIn', -0.4, 'tick', -11], ['magIn', -0.252, 'rifleMagTouch'], ['magIn', -0.168, 'rifleMagEnter'], ['magIn', -0.064, 'tick', -1], ['magIn', 0, 'rifleMagSeat'], ['bolt', 0, 'rifleBoltSlap'], ['bolt', 0.06, 'rifleBoltHome'], ['bolt', 0.108, 'rifleBoltHome', 3], ['end', -0.05, 'rustle', -7]] }
        },
        akm: {
            tac: { dur: 2.3, cues: [['magOut', -0.2, 'rifleMagRelease', -6], ['magOut', -0.12, 'akMagRock'], ['magOut', -0.08, 'akMagRock', -6], ['magOut', 0, 'akMagRock'], ['magIn', -0.212, 'akMagTouch'], ['magIn', -0.16, 'akMagTouch', -8], ['magIn', -0.104, 'rifleMagEnter', 3], ['magIn', -0.04, 'akMagRock', -1], ['magIn', 0, 'akMagSeat'], ['magIn', 0.06, 'akMagLatch', 1], ['magIn', 0.388, 'tick', -14], ['magIn', 0.488, 'tick', -10], ['magIn', 0.488, 'akMagTouch', -14]] },
            empty: { dur: 2.9, cues: [['start', 0.05, 'rustle', -10], ['magOut', -0.092, 'akMagTouch', -2], ['magOut', -0.052, 'tick', -10], ['magOut', 0, 'rifleMagRelease', -1], ['magOut', 0, 'akMagTouch', -8], ['magOut', 0.08, 'rifleMagRelease'], ['magOut', 0.08, 'akMagTouch', -6], ['magOut', 0.248, 'rustle', -10], ['magIn', -0.212, 'akMagTouch'], ['magIn', -0.16, 'akMagTouch', -8], ['magIn', -0.084, 'rifleMagEnter', 4], ['magIn', -0.04, 'akMagRock', -1], ['magIn', 0, 'akMagSeat'], ['magIn', 0.06, 'akMagLatch', 1], ['magIn', 0.136, 'rifleMagRelease', -10], ['bolt', -0.196, 'rifleMagRelease', -10], ['bolt', -0.164, 'tick', -8], ['bolt', -0.088, 'akBoltBack'], ['bolt', -0.052, 'akBoltBack', -4], ['bolt', 0, 'akBoltHome'], ['bolt', 0.344, 'rifleMagRelease', -12], ['end', -0.05, 'rustle', -10]] }
        },
        shotgun: {
            shells: {
                start: { dur: 0.3, cues: [['start', 0.05, 'rustle']] },
                insert: { dur: 0.7, cues: [['start', 0.1, 'rustle', -6], ['end', -0.16, 'm870ShellTouch'], ['end', -0.07, 'm870ShellTouch', -2], ['end', 0, 'm870ShellIn'], ['end', 0.065, 'tick', -6]] },
                end: { dur: 0.5, cues: [['start', 0.12, 'rustle', -2], ['start', 0.2, 'tick', -8]] },
                pump: { dur: 0.5, cues: [['back', -0.085, 'm870PumpBack'], ['back', 0.345, 'hullDrop'], ['fwd', -0.085, 'm870PumpFwd']] }
            },
            cycle: { dur: 0.6, cues: [['back', -0.085, 'm870PumpBack'], ['back', 0.345, 'hullDrop'], ['fwd', -0.085, 'm870PumpFwd']] }
        },
        m700: {
            tac: { dur: 2.9, cues: [['start', 0.05, 'rustle', -6], ['magOut', -0.397, 'm700MagTouch', -2], ['magOut', -0.327, 'tick', -2], ['magOut', -0.292, 'm700MagTouch', -4], ['magOut', -0.037, 'tick', -6], ['magOut', 0.003, 'm700MagOut'], ['magOut', 0.038, 'm700MagOut', -6], ['magOut', 0.073, 'tick', -8], ['magIn', -0.437, 'm700MagTouch', 6], ['magIn', -0.402, 'tick', -4], ['magIn', -0.102, 'm700MagTouch'], ['magIn', -0.037, 'm700MagTouch', 4], ['magIn', 0, 'm700MagSeat', -2], ['end', 0.03, 'rustle', -2], ['end', 0.065, 'tick', -5], ['end', 0.1, 'tick', -5]] },
            empty: { dur: 3.8, cues: [['start', 0.1, 'rustle', -6], ['boltOpen', -0.09, 'm700BoltLift'], ['boltOpen', -0.045, 'm700BoltLift', -2], ['boltOpen', -0.025, 'm700BoltBack'], ['boltOpen', 0.25, 'm700CaseDrop', 3], ['magOut', 0.044, 'm700MagTouch', -5], ['magOut', 0.104, 'm700MagTouch', -5], ['magOut', 0.139, 'm700MagOut'], ['magOut', 0.174, 'm700MagOut', 1], ['magOut', 0.229, 'tick', -4], ['magOut', 0.38, 'rustle'], ['magOut', 0.56, 'tick', -4], ['magIn', -0.119, 'm700MagTouch'], ['magIn', -0.079, 'm700MagTouch', -5], ['magIn', -0.044, 'm700MagSeat'], ['bolt', -0.1, 'm700BoltFwd'], ['bolt', 0.12, 'tick', -6], ['end', -0.16, 'rustle', -6], ['end', 0.05, 'rustle', -4]] },
            cycle: { dur: 0.95, cues: [['back', -0.055, 'm700BoltLift'], ['back', -0.025, 'm700BoltBack'], ['back', 0.45, 'm700CaseDrop', -4], ['fwd', -0.03, 'm700BoltFwd']] }
        },
        inspect: {
            look: { dur: 5.8, cues: [['start', 0.23, 'rustle', -12], ['up', -0.065, 'slideGrab', -3], ['up', -0.03, 'tick', -10], ['up', 0.005, 'tick', -11], ['up', 0.075, 'rustle', -11], ['up', 0.185, 'slideGrab', -7], ['turn', 0.24, 'slideGrab', -5], ['turn', 0.31, 'mp5Grip', -9], ['turned', 0.01, 'tick', -12], ['turned', 0.165, 'tick', -12], ['down', 0.22, 'rustle', -10], ['down', 0.34, 'slideGrab', -2], ['down', 0.38, 'mp5Grip', -8], ['end', -0.045, 'mp5Grip', -6]] },
            out: { dur: 0.2, cues: [['start', 0, 'rustle', -10], ['end', -0.02, 'mp5Grip', -8]] }
        },
        draw: { dur: 0.4, cues: [['start', 0, 'rustle'], ['end', -0.12, 'mp5Grip', -4], ['end', -0.04, 'tick', -6]] },
        throw: { dur: 0.6, cues: [['start', 0.02, 'rustle', 2], ['start', 0.14, 'slideClick', 0], ['out', -0.06, 'rustle', 6]] }
    },

    // Grenades: a starting kit only, never on the floor. start: how many of
    // each per mode; waveBonus: given at the end of each zombie wave, up to max.
    // throwTime: the arm's whole move, the grenade leaving at `release` of it
    // (no shooting meanwhile). It lands `min`..`range` metres away after
    // flying at about `speed` m/s, bounces off walls (and crates when low) with
    // `bounce` of its speed, keeps `land` of its level speed each time it hits
    // the ground, rolls on losing `roll` m/s a second, and goes off `fuse`
    // seconds after leaving the hand.
    nades: {
        start: { pvp: { frag: 1, smoke: 1 }, zombie: { frag: 2, smoke: 0 }, range: { frag: 3, smoke: 3 } },
        waveBonus: { frag: 1 }, max: { frag: 3, smoke: 3 },
        throwTime: 0.6, release: 0.5, min: 2.5, range: 13, speed: 13, gravity: 12, bounce: 0.35, land: 0.4, roll: 8, radius: 0.12,
        frag: { name: '破片手雷', short: '手雷', fuse: 1.7, blastRadius: 5.5, dmg: 85, knock: 10, self: 0.6 },
        // Smoke blocks sight both ways for soldiers, bots and zombies; you still
        // see someone within `near` metres. It takes `grow` seconds to spread.
        smoke: { name: '烟雾弹', short: '烟雾', fuse: 1.1, radius: 3.4, grow: 0.9, last: 10, fade: 1.6, near: 1.8 }
    },

    // The practice range: every gun and attachment on the floor, coming back
    // `respawn` seconds after they are taken; endless magazines and grenades;
    // dummies with `hp` (and one layer of armour) that stand up again.
    range: { map: 'range', respawn: 1.5, dummyHp: 100, dummyArmor: 100 / 3, dummyDown: 1.8, dummySpeed: 2.2 },

    // Bots and loot draw their guns from this list (the pistol is everyone's sidearm).
    primaries: ['smg', 'rifle', 'heavy', 'shotgun', 'marksman'],
    // Who starts with a primary gun: in PvP everyone lands with the pistol only.
    startWithPrimary: { ffa: false, duo: false, zombie: true, range: true },

    // Ammunition is counted in magazines. One magazine fills the standard
    // magazine of whatever gun is in hand (32 SMG rounds, 28 rifle, 24 heavy
    // rifle, 6 shells, 6 marksman rounds), so a pick-up is worth the same to every gun and each
    // gun's magazine size is what balances it. Partial reloads use part of one.
    ammo: {
        free: ['pistol'],          // these never run dry: nobody is left unarmed
        start: { pvp: 0, zombie: 5, range: 10 },
        box: 2,                    // magazines in an ammo pick-up
        max: 10,                   // most magazines a soldier carries
        withWeapon: 1              // magazines that come with a gun picked up the first time
    },

    // Attachments have two levels: picking the same one again raises +1 to +2.
    // Listed below is each one's base effect; +2 gives `max` of it (1.2 = 120%),
    // +1 gives `levels[0]` of that (0.6, so 72% of the base).
    modScale: { max: 1.2, levels: [0.6, 1.0] },
    // Attachments: `mul` multiplies, `add` adds, `set` overwrites weapon stats.
    mods: {
        muzzle: {
            suppressor: { name: '消音器', short: '消音', mul: { noise: 0.25, range: 0.92, dmg: 0.95 }, set: { suppressed: true } },
            compensator: { name: '枪口制退器', short: '制退', mul: { bloom: 0.55, shake: 0.6, kick: 0.6 } }
        },
        mag: {
            extended: { name: '扩容弹匣', short: '扩容', mul: { mag: 1.5, reload: 1.15 } },
            quick: { name: '快拔弹匣', short: '快拔', mul: { reload: 0.65 } }
        },
        optic: {
            laser: { name: '激光指示器', short: '激光', mul: { spread: 0.6, moveSpread: 0.7 }, set: { laser: true } },
            scope: { name: '4倍镜', short: '4倍', mul: { visionRange: 1.35, visionFov: 0.7 } }
        },
        ammo: {
            ap: { name: '穿甲弹', short: '穿甲', mul: { armorMul: 1.5 }, add: { pierce: 1 } },
            hollow: { name: '空尖弹', short: '空尖', mul: { fleshMul: 1.25, knock: 1.4 } }
        }
    },
    modSlots: { muzzle: '枪口', mag: '弹匣', optic: '瞄具', ammo: '弹药' },

    items: {
        medkit: { name: '急救包', heal: 50 },
        armor: { name: '护甲片', armor: 100 / 3 } // one layer; unit.maxArmor holds three
    },

    loot: {
        chance: 0.95,         // that a loot spot holds something
        weights: { medkit: 18, armor: 16, weapon: 3.9, mod: 22, ammo: 28 },
        fallenItem: 0.8,      // that a fallen soldier leaves a medkit or armour besides gun and magazines
        weaponsPerQuarter: 1, // guns placed for sure in each quarter, on top of the weighted draw
        weaponMods: [0, 2],   // a gun found on the ground has this many attachments
        center: { weapon: 'marksman', mods: 2 }
    },

    bots: {
        // reaction: seconds before the first shot at a new target; aimErr,
        // fireCone: degrees; turnRate: radians/s; lead: share of target
        // motion led; sneaky: chance to sneak when closing on a sound;
        // aims: chance to aim down the sights in a fight; nades: chance to throw a
        // grenade it has when there is a reason to.
        easy: { reaction: 0.75, aimErr: 9, turnRate: 4.0, lead: 0.2, fireCone: 9, strafe: 0.5, mods: [0, 1], sneaky: 0.1, aims: 0, nades: 0 },
        normal: { reaction: 0.42, aimErr: 5, turnRate: 6.5, lead: 0.55, fireCone: 6, strafe: 0.85, mods: [1, 2], sneaky: 0.45, aims: 0.4, nades: 0.45 },
        hard: { reaction: 0.24, aimErr: 2.6, turnRate: 10, lead: 0.85, fireCone: 4, strafe: 1, mods: [2, 3], sneaky: 0.8, aims: 0.8, nades: 0.8 }
    },
    // How bots look around when not fighting: turn speed (radians/s), how far
    // they glance either side of the way they walk (radians), how fast they glance.
    botLook: { turn: 3.2, glance: 0.25, glanceRate: 0.6 },
    // The distance (metres) a bot likes to fight from, by gun; within its sight.
    botRange: { pistol: 7.5, smg: 6.5, rifle: 9, heavy: 8.5, shotgun: 4.5, marksman: 10.5 },
    // How long and how far bots search their own corner first is set per map (maps.*.ai).
    botRoam: 12,              // after that, each move is to somewhere within this of where it stands
    botInvestigate: 22,       // it goes after a heard noise only this close
    botNames: ['游隼', '灰狼', '夜枭', '铁砧', '山猫', '渡鸦', '蝰蛇', '白鲸'],
    teamColors: [0x3d8bff, 0xe5484d, 0xf5a524, 0xa855f7],

    zombies: {
        walker: {
            name: '行尸', hp: 55, speed: 2.1, radius: 0.42, mass: 1, dmg: 14, reach: 0.75, windup: 0.38, recover: 0.45,
            cooldown: 1.0, sight: 11, staggerDmg: 8, score: 10, color: 0x6f8a5c, cloth: 0x4a4f63
        },
        runner: {
            name: '疾行者', hp: 30, speed: 5.4, radius: 0.38, mass: 0.8, dmg: 9, reach: 0.7, windup: 0.22, recover: 0.35,
            cooldown: 0.7, sight: 13, staggerDmg: 5, score: 15, color: 0x8a7a5c, cloth: 0x6b3434
        },
        bloater: {
            name: '爆裂者', hp: 70, speed: 1.8, radius: 0.6, mass: 2, dmg: 0, reach: 0, windup: 0, recover: 0,
            cooldown: 1, sight: 10, staggerDmg: 12, score: 20, color: 0x9aa84a, cloth: 0x5c5a3a,
            fuse: 0.7, trigger: 1.9, blastRadius: 3.4, blastDmg: 55, blastKnock: 9
        },
        spitter: {
            name: '喷吐者', hp: 60, speed: 2.6, radius: 0.42, mass: 1, dmg: 10, reach: 0.75, windup: 0.35, recover: 0.4,
            cooldown: 1.0, sight: 13, staggerDmg: 8, score: 20, color: 0x5c8a7a, cloth: 0x3a3a3a,
            spitRange: 11, spitCd: 2.6, spitWindup: 0.5, spitSpeed: 13, spitDmg: 14, keepDist: 7
        },
        brute: {
            name: '巨像', hp: 650, speed: 1.9, radius: 0.85, mass: 6, dmg: 35, reach: 1.15, windup: 0.6, recover: 0.8,
            cooldown: 1.6, sight: 12, staggerDmg: 60, score: 100, color: 0x7a6a6a, cloth: 0x2e2e36,
            chargeMin: 3.5, chargeMax: 10, chargeWindup: 0.75, chargeSpeed: 10, chargeTime: 0.85, chargeCd: 5,
            chargeDmg: 40, chargeKnock: 14
        }
    },
    waves: {
        firstBreak: 4, breakTime: 9, baseCount: 6, perWave: 4, maxAlive: 36,
        spawnInterval: [0.9, 0.3],  // first wave, and the floor it falls to
        hpGrowth: 0.08,             // +8% zombie health per wave
        minSpawnDist: 15, supplyDrops: 4, huntPulse: 5, huntChance: 0.6, dropChance: 0.08, ammoDropChance: 0.16
    },

    // Online rooms (up to 4 players, the host's machine runs the match).
    net: {
        maxGuests: 3,
        connectSeconds: 12,  // to reach the signalling server, or a room
        timeoutSeconds: 10,  // nothing heard from a machine this long: it is gone
        heartbeat: 1,        // send something at least this often
        snapshotRate: 30,    // host snapshots a second
        interpDelay: 0.1,    // a guest draws others this far behind the host's newest snapshot
        inputQueue: 6,       // the host keeps at most this many of a guest's steps waiting
        holdSteps: 15,       // a guest's input that stops coming is repeated this many steps, then it stands
        snapDistance: 2.5,   // a guest's own soldier this far from where the host has it jumps there ...
        correct: 0.3         // ... else this share of the difference is taken at each snapshot
    },
    // An online match: rounds on gameConfig.mapOrder, one map each; the first
    // side to `wins` round wins takes it. With no such side after `rounds`
    // rounds, the most wins, then kills, then damage decides.
    match: {
        rounds: 3, wins: 2,
        countdown: 3,        // seconds before a round starts
        afterRound: 3.5,     // a finished round plays on this long before the scores
        between: 7           // the scores show this long before the next round
    },

    feel: {
        hitstopKill: 0.045,   // the world freezes this long when you kill
        hitstopHeavy: 0.09,   // ... and this long on a big kill
        gibOverkill: 22,      // damage past zero that bursts a zombie apart
        shakeKill: 0.16, shakeHurt: 0.35,
        knockCapZombie: 6.5, knockCapSoldier: 12, // fastest a hit may shove a body, m/s
        corpseTime: 6, gibTime: 7, decalCap: 450
    }
};
