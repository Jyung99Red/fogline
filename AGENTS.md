# AGENTS.md

FOGLINE (雾线): a browser top-down 3D shooter with limited sight (a view
cone), footsteps that give away position, gun attachments, floor pick-ups,
a 4-player / 2v2 PvP mode with corner spawns and a zone shrinking to the
centre, and a zombie wave mode built for hit feel. Desktop and phones
(landscape). Rules decided with the user are in `docs/design.md` (Chinese).

No bundler: `index.html` imports three.js (vendored, `vendor/three/`,
0.186.1, MIT) as the global `THREE`, then loads plain global-scope scripts
in the order listed there; each defines one global. Serve over http
(`Run-Game.bat`, or `python -m http.server 8430`); `file://` cannot load
the module.

- `game_config.js` every tunable number, and the map quarter as text.
- `core/` the simulation, no DOM and no three.js: maths, the map (grid,
  ray casts, collision, A*, flow fields), weapons and attachments, sight and
  noise, the zone, bots, zombies and waves, and `sim.js` which steps the
  world. Humans and bots drive it through the same input object; what
  happened comes out as `world.events`. This is the seam for networking
  later (host runs `Sim.step`, guests send input, host sends state/events).
- `render/` three.js only, reads the simulation and never writes it:
  `vis_shader.js` darkens everything the local team cannot see (a
  top-down sight texture), `world_view.js` the arena, camera and pick-ups,
  `figures.js` blocky soldiers and zombies, `fx.js` particles, decals,
  tracers, flashes, noise ripples.
- `ui/` DOM and input: procedural sound (`sfx.js`), keyboard/mouse and
  touch sticks (`input.js`), HUD, menu with the gunsmith, and `app.js`
  (frame loop, events to effects, pause/result/spectate).
- `tests/` Node tests of the simulation: `node --test tests/sim.test.cjs`.

Console helpers while the game runs: `App.debug.world`,
`App.debug.autopilot()` (a bot plays you), `App.debug.freeze()`.

## Rules

- Tunable numbers live only in `game_config.js`.
- Code comments and this file in English; UI text and `docs/` in Chinese.
- Ask the user before adding a feature they did not ask for, or changing
  a rule in `docs/design.md`.
