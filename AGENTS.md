# AGENTS.md

FOGLINE (雾线): a browser top-down 3D shooter with limited sight (a view
cone), footsteps that give away position, gun attachments, floor pick-ups,
a 4-player / 2v2 PvP mode with corner spawns and a zone shrinking to the
centre on three map sizes, online play for up to four (a room, bots in the
free slots, a match of up to 3 rounds on small → medium → large), a
zombie wave mode built for hit feel, and a practice range. Desktop and
phones (landscape). Rules decided with the user are in `docs/design.md`
(Chinese).

No bundler: `index.html` imports three.js (vendored, `vendor/three/`,
0.186.1, MIT) as the global `THREE`, then runs plain global-scope scripts
in the order listed in its head (`BOOT.scripts`; all download at once,
`async = false` keeps the order); each defines one global. Their `?v=` is
the page's `Last-Modified` on https (GitHub Pages stamps every file with
the deploy time, so the cache holds until the next deploy) and the time
on a local server (always fresh). PeerJS (vendored,
`vendor/peerjs/`, 1.5.5, MIT) is one of them. Serve over http
(`Run-Game.bat`, or `python -m http.server 8430`); `file://` cannot load
the module.

- `game_config.js` every tunable number, and each map's quarter as text
  (`maps.small / medium / large`, with its zone timings and bot pacing).
- `core/` the simulation, no DOM and no three.js: maths, the map (grid,
  ray casts, collision, A*, flow fields), weapons and attachments, sight and
  noise, the zone, grenades and smoke (`nades.js`), the practice range
  (`range.js`), bots, zombies and waves, `sim.js` which steps the
  world, and `autofire.js` (phones: whether an enemy is on the aim line,
  and which one the aim may lean onto). Humans and bots drive it through
  the same input object; what happened comes out as `world.events`.
  What a soldier's hands are doing (reload, pump, bolt, shells, draw,
  throw, a look at the gun) is one answer, `Weapons.action(u)`, that the
  views animate and sound from; there are no animation events.
  `Sim.create` with the same options and seed builds the same world on
  every machine (`players` lists the four room slots). `match.js` is an
  online match (sides, round wins, standings); `netsync.js` is the wire
  format and both ends of it: snapshots, packed inputs, the host's input
  queue per guest, and a guest's mirror of the host's world (its own
  soldier predicted and corrected, the others interpolated a little behind).
- `net/` online play. `link.js` connects up to four browsers (PeerJS
  room codes over WebRTC; `?link=local` uses a BroadcastChannel between
  tabs of one browser instead). `room.js` is the room: slots, the host's
  settings, the rounds of a match, the messages, heartbeats and timeouts.
  The host runs `Sim.step`; guests send inputs and draw the snapshots.
- `render/` three.js only, reads the simulation and never writes it:
  `vis_shader.js` darkens everything the local team cannot see (a
  top-down sight texture), `world_view.js` the arena, both cameras and
  pick-ups, `figures.js` blocky soldiers, dummies and zombies, `fx.js`
  particles, decals, tracers, flashes, noise ripples, grenades and smoke.
  `gun_models.js` puts guns together from `gun_data.js`, light meshes
  generated from trigger's procedural guns by `node tools/bake_guns.cjs`
  (dev only, needs Playwright; sources in `tools/guns/`). Do not edit
  `gun_data.js` by hand.
- `render/rig/` the view framework, written to be reused in other games:
  no game rules, no `gameConfig`, options passed in. `weapon_anim.js`
  (no three.js) turns an action, shots and movement into a weapon pose;
  `gun_rig.js` puts a gun, its bolt and magazines and both hands where the
  pose says; `action_clock.js` gives the sounds an action has reached;
  `topdown_rig.js` and `fps_rig.js` drive a camera;
  `viewmodel.js` draws first-person arms and gun from that same pose.
  The look is approximate on purpose: from above comes first.
  Each soldier figure owns a WeaponAnim; the first-person view model reads
  the local figure's, so one animation serves both views.
- `ui/` DOM and input: procedural sound (`sfx_synth.js` builds every
  sound as sample arrays, pure maths that also runs in Node;
  `foley_synth.js` hands on a gun, timed by `gameConfig.foley`; `sfx.js`
  plays and mixes them: distance, walls, panning, room/open echo), player
  settings (`settings.js`), keyboard/mouse with pointer lock and touch sticks for
  both views (`input.js`), HUD, the title menu (`menu.js`: tabs down the
  left for the mode, the gunsmith and online play, whose tab is
  `online.js`), and `app.js` (frame loop, view switching, events to
  effects, pause/result/spectate, the death recap, online rounds and scores).
- `style.css` the look: one cut-corner box (dark fill, thin outline, two
  corners cut at 45°) shared by panels, buttons and HUD boxes, set per
  element with `--c` (cut size), `--edge` and `--fill`.
- `tests/` Node tests: `node --test tests/sim.test.cjs tests/net.test.cjs`
  (the simulation and maps; the match rules, sync and rooms over an
  in-memory link).

Console helpers while the game runs: `App.debug.world`,
`App.debug.autopilot()` (a bot plays you), `App.debug.freeze()`,
`App.debug.online` (the room, sync and setup of an online round).

## Rules

- Tunable numbers live only in `game_config.js`.
- Code comments and this file in English; UI text and `docs/` in Chinese.
- Ask the user before adding a feature they did not ask for, or changing
  a rule in `docs/design.md`.
