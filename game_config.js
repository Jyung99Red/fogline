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
        swapTime: 0.35,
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
        stepRange: 15,       // footsteps at a full run carry this far (less when slower)
        shotRange: 34,       // an unsuppressed shot carries this far
        zombieStepRange: 10,
        groanRange: 16,
        markerJitter: 0.5,   // a heard noise is drawn this far off its true spot
        markerLife: 1.3,
        flyby: 2.4,          // an enemy round passing this close to you is heard going by ...
        supersonic: 80,      // ... as a sharp crack if it flies at least this fast (m/s), else as a whiz
        // From above, a ring round you shows how far your footsteps carry now: it is
        // re-measured every `every` seconds, and each time `waves` rings run out to it
        // over `grow` seconds, `gap` seconds apart, like a sound wave.
        selfRing: { every: 1, grow: 0.75, waves: 2, gap: 0.16, ease: 6 }
    },

    zone: {
        tick: 0.5            // damage is dealt in ticks this far apart (each map has its own phases)
    },

    // spread, moveSpread, bloom, bloomMax: degrees; bloomRecover: degrees/s
    weapons: {
        pistol: {
            name: 'P9 手枪', short: 'P9', tier: 0, dmg: 15, pellets: 1, interval: 0.22, mag: 12, reload: 1.1,
            spread: 2.0, moveSpread: 2.5, bloom: 1.6, bloomMax: 7, bloomRecover: 14,
            speed: 62, range: 18, knock: 1.4, shake: 0.12, kick: 0.06, len: 0.32, sound: 'pistol'
        },
        smg: {
            name: '蜂刺 冲锋枪', short: '蜂刺', tier: 1, dmg: 11, pellets: 1, interval: 0.072, mag: 32, reload: 1.7,
            spread: 3.2, moveSpread: 2.0, bloom: 0.9, bloomMax: 7, bloomRecover: 18,
            speed: 68, range: 17, knock: 1.0, shake: 0.08, kick: 0.04, len: 0.55, sound: 'smg'
        },
        rifle: {
            name: 'AR-7 突击步枪', short: 'AR-7', tier: 2, dmg: 16, pellets: 1, interval: 0.11, mag: 28, reload: 1.9,
            spread: 1.5, moveSpread: 3.5, bloom: 1.1, bloomMax: 6, bloomRecover: 12,
            speed: 85, range: 26, knock: 1.8, shake: 0.14, kick: 0.07, len: 0.8, sound: 'rifle'
        },
        shotgun: {
            // Loads shell by shell: `reloadStart` to get ready, then `reload` per shell; firing stops it.
            name: '破门者 霰弹枪', short: '破门者', tier: 2, dmg: 11, pellets: 8, interval: 0.8, mag: 6, reload: 0.42,
            reloadMode: 'shell', reloadStart: 0.3,
            spread: 11, moveSpread: 2, bloom: 0, bloomMax: 0, bloomRecover: 10,
            speed: 60, range: 11, knock: 0.6, shake: 0.38, kick: 0.2, len: 0.72, sound: 'shotgun', selfKnock: 0.4
        },
        marksman: {
            name: '长啸 射手步枪', short: '长啸', tier: 3, dmg: 58, pellets: 1, interval: 0.85, mag: 6, reload: 2.4,
            spread: 0.35, moveSpread: 5, bloom: 3, bloomMax: 6, bloomRecover: 9,
            speed: 130, range: 40, knock: 5, shake: 0.32, kick: 0.16, len: 1.05, sound: 'marksman',
            visionRange: 1.12, pierce: 1
        }
    },
    // Bots and loot draw their guns from this list (the pistol is everyone's sidearm).
    primaries: ['smg', 'rifle', 'shotgun', 'marksman'],
    // Who starts with a primary gun: in PvP everyone lands with the pistol only.
    startWithPrimary: { ffa: false, duo: false, zombie: true },

    // Ammunition is counted in magazines. One magazine fills the standard
    // magazine of whatever gun is in hand (32 SMG rounds, 28 rifle, 6 shells,
    // 6 marksman rounds), so a pick-up is worth the same to every gun and each
    // gun's magazine size is what balances it. Partial reloads use part of one.
    ammo: {
        free: ['pistol'],          // these never run dry: nobody is left unarmed
        start: { pvp: 0, zombie: 5 },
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
        chance: 0.75,
        weights: { medkit: 18, armor: 16, weapon: 5, mod: 22, ammo: 28 },
        weaponsPerQuarter: 1, // guns placed for sure in each quarter, on top of the weighted draw
        weaponMods: [0, 2],   // a gun found on the ground has this many attachments
        center: { weapon: 'marksman', mods: 2 }
    },

    bots: {
        // reaction: seconds before the first shot at a new target; aimErr,
        // fireCone: degrees; turnRate: radians/s; lead: share of target
        // motion led; sneaky: chance to sneak when closing on a sound.
        easy: { reaction: 0.75, aimErr: 9, turnRate: 4.0, lead: 0.2, fireCone: 9, strafe: 0.5, mods: [0, 1], sneaky: 0.1 },
        normal: { reaction: 0.42, aimErr: 5, turnRate: 6.5, lead: 0.55, fireCone: 6, strafe: 0.85, mods: [1, 2], sneaky: 0.45 },
        hard: { reaction: 0.24, aimErr: 2.6, turnRate: 10, lead: 0.85, fireCone: 4, strafe: 1, mods: [2, 3], sneaky: 0.8 }
    },
    // How bots look around when not fighting: turn speed (radians/s), how far
    // they glance either side of the way they walk (radians), how fast they glance.
    botLook: { turn: 3.2, glance: 0.25, glanceRate: 0.6 },
    // The distance (metres) a bot likes to fight from, by gun; within its sight.
    botRange: { pistol: 7.5, smg: 6.5, rifle: 9, shotgun: 4.5, marksman: 10.5 },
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
        minSpawnDist: 15, supplyDrops: 3, huntPulse: 5, huntChance: 0.6, dropChance: 0.06, ammoDropChance: 0.12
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
