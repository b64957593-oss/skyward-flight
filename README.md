# Skyward

An open-world flight game that runs in the browser. You fly a little propeller plane over
an endless, procedurally generated coastline. It's rendered on purpose like a game from
around 2002: low internal resolution, wobbling vertices, warped textures, dithered 15-bit
colour and thick distance fog.

Plain WebGL and JavaScript: no engine, no libraries, no image or sound files. Everything
you see and hear is generated in code.

![Flying through the valley toward the mountains, with rings to collect](docs/day.png)

| | |
|---|---|
| ![Sunset above the clouds](docs/sunset.png) | ![Night, with stars and glowing rings](docs/night.png) |
| ![Cockpit view with the pitch ladder and compass](docs/cockpit.png) | ![Fly-by camera over the forest](docs/flyby.png) |

![In flight with the full HUD: score, combo, compass, map, speed, altitude, throttle and system lights](docs/hud.jpg)

## Play

Open `index.html` in a modern browser. That's it: there's no build step and nothing to install.
You can also serve the folder (`python -m http.server`) or host it on GitHub Pages.

1. Throttle up: hold **Shift**, or press **0** for full power.
2. At about 130 km/h, pull back gently with **S** (or ↓).
3. Raise the gear with **G** once you're climbing.
4. Fly through the amber rings. Rings in quick succession build a combo.
5. Come back and land on the runway for a bonus: below 200 km/h, gear and flaps down,
   and touch down at less than 4 m/s sink.

## Controls

Every device can fly the plane on its own, and you can mix them.

| Keyboard | |
|---|---|
| W / S or ↑ / ↓ | Pitch down / up |
| A / D or ← / → | Roll |
| Q / E | Rudder, and nose-wheel steering on the ground |
| Shift / Ctrl, mouse wheel | Throttle (1–9 and 0 jump to set levels) |
| Space (hold) | Boost |
| B (hold) | Wheel brakes, air brake in flight |
| G | Landing gear |
| F | Flaps: up, takeoff, landing |
| T | Autopilot: levels the wings and holds altitude |
| C / V | Next / previous camera: chase, cockpit, wing, orbit, fly-by |
| L, right-drag | Look behind, look around |
| R | Restart at the airfield |
| N | Skip ahead three hours (full day and night cycle) |
| M / Z | Map / HUD on or off |
| I, − / = | Retro filter on or off, render resolution |
| X / U | Invert pitch / sound |
| P or Esc, H | Pause, controls |

**Mouse:** click the view to fly with the mouse (pointer lock). The virtual stick re-centres
by itself. **Gamepad:** left stick to fly, triggers for throttle, bumpers for rudder, right
stick to look around, A to boost, B to brake, X for gear, Y for camera, d-pad for flaps,
autopilot and HUD. **Touch:** an on-screen stick, a throttle slider and buttons appear on
phones and tablets.

## What's in it

- **Endless world** streamed in 400 m chunks around the plane: seas, beaches, rolling hills,
  ridged mountain ranges with snow lines, lakes, forests, villages, and box clouds at
  500–900 m. The same seed always makes the same world.
- **Home airfield** with runway markings, hangars, a control tower and a windsock. Mountains
  are kept back from it, so the first climb-out is over open valley.
- **Flight model:** thrust that thins with altitude, lift from angle of attack with a real
  stall (buffet, nose drop and stall horn), induced and parasitic drag, flaps, gear drag,
  air brakes, sideslip and weathervane stability, and auto-trim so the plane holds its
  attitude when you let go. On the ground it has rolling friction, brakes, nose-wheel
  steering and rotation.
- **Landings and crashes:** touchdowns are graded by sink rate (butter, smooth, firm, rough)
  with a bonus on the runway. Belly landings, ditching, wingtip strikes, slopes and flying
  into terrain all end in a crash, then you respawn.
- **Day and night:** a 20-minute day with golden hours, a moonlit night and stars.
- **Five cameras,** free look, a cockpit pitch ladder, a compass tape, a terrain minimap,
  a pointer to the nearest ring, and warnings ("Pull up", "Stall").
- **Synthesized audio** with Web Audio: engine pitch follows throttle and speed, wind
  follows airspeed, plus a stall horn, ring chimes and a crash.
- Settings are remembered: retro filter, render height (180–480 px), invert pitch,
  sound, HUD and map.

## How it works

| File | What it does |
|---|---|
| `src/renderer.js` | WebGL: renders to a low-res framebuffer, snaps vertices to its pixel grid, does affine texture mapping, per-vertex lighting and fog, then upscales with nearest sampling and a 4×4 Bayer dither to 15-bit colour. Also the sky dome (sun, stars) and point particles. |
| `src/world.js` | The height function (continents, hills, ridged mountains, a flattened airfield), chunk meshes, trees, villages, clouds, rings, the airfield and the sea. |
| `src/plane.js` | The aircraft model, flight physics, ground handling, landing grading and crash detection. |
| `src/input.js` | Keyboard, mouse and pointer lock, gamepads (standard mapping) and touch, merged into one control state. |
| `src/audio.js` | Engine, wind, stall horn and effects, all synthesized. |
| `src/game.js` | Game loop with fixed 120 Hz physics, cameras, day/night, rings and scoring, particles, autopilot, HUD, minimap and menus. |
| `src/noise.js`, `src/math.js` | Seeded Perlin, fbm and ridged noise; vectors, quaternions and matrices. |

## Author

Made by [b64957593-oss](https://github.com/b64957593-oss).
