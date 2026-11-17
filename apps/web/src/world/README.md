# OpenAthlete World

A virtual riding world in the browser: smart trainers and sensors over
Bluetooth, a cycling physics model from the literature, structured sessions
in ERG, rides saved as FIT activities, and a procedural low-poly world.
Multiplayer comes next.

## Layout

| Path                   | What                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `devices/`             | Bluetooth: GATT numbers, protocol parsers, drivers, sensor hub                            |
| `devices/transport.ts` | The seam: Web Bluetooth, the virtual devices, later a native plugin for iOS               |
| `devices/virtual.ts`   | In-memory FTMS trainer and HRM, byte for byte: dev mode and tests                         |
| `physics/`             | Martin et al. (1998) power model, ISA air density. Every constant in `physics/SOURCES.md` |
| `route/`               | Routes as a 1D elevation profile; the world is drawn around them                          |
| `ride/`                | The ride simulation: watts to speed along the route                                       |
| `workout/`             | Planned sessions as ERG plans, the session state machine, Coggan's power zones            |
| `record/`              | 1 s recording, summary (normalized power), FIT file via Garmin's SDK                      |
| `island/`              | The island: its plan (coast, ridges, roads, routes), relief, baked data, scatter          |
| `island/render/`       | Its renderer: terrain LOD, sky, water, roads, generated low-poly kit, buildings, post     |
| `island/explorer/`     | `/world/explorer`, development builds only: fly anywhere, ride any route, read the costs  |
| `scene/`               | The rider model and the view interface the screens draw through                           |
| `ui/`                  | Loading, hub, pairing, HUD (`ui/hud/`), summary and settings screens                      |
| `ui/kit/`              | World's components: buttons, chips, switch, slider, segmented control, session blocks     |
| `brand/`               | Logo files and World's doors in the app (portal, sidebar entry); light, loaded by the app |
| `world.css`            | World's tokens (night blues, the logo's four colours, zones, echo, spring) and styles     |
| `settings.ts`          | The rider's World settings, stored on the device                                          |
| `dev/`                 | Dev panel, only in development builds                                                     |

## Protocols

| Protocol                                 | Status                                     |
| ---------------------------------------- | ------------------------------------------ |
| FTMS (0x1826): data, ERG, SIM            | Done                                       |
| Cycling Power (0x1818)                   | Done (read-only for trainers without FTMS) |
| Cycling Speed and Cadence (0x1816)       | Cadence done                               |
| Heart Rate (0x180D)                      | Done                                       |
| Wahoo legacy control, Tacx FE-C over BLE | Detected, not driven yet                   |

Speed always comes from the physics, never from the trainer: every trainer
gives the same speed for the same power and weight.

## Running it next to main

The `feat/world` worktree has its own `.env` files: API on :3001, web on
:5174, database `openathlete_world`, Redis index 10. `scripts/world-dev.sh`
starts both. Web Bluetooth needs a secure context; `localhost` is one.

## Dev mode

Development builds only. `/world?dev` or Shift+Alt+D opens the panel:
virtual devices that speak real FTMS, sliders for power, cadence and heart
rate, Page Up/Page Down for ±10 W (the arrows belong to the HUD).

## Look

The design follows the direction artistique v1.0: dark game screens in
OpenAthlete's night blue, the logo's four colours for everything alive,
Fredoka for figures and Geist for text (both embedded, SIL OFL). The
logo's "echo", four offset shadows, marks only what moves or matters, and
never sits on controls under 32 px, where it reads as a gradient.

HUD keys: Space pause, ↑/↓ intensity ±5 %, ←/→ previous or next block,
H minimal mode, Escape end of ride (with a confirmation).

## The island

The island is designed by hand in `island/plan.ts` (coastline, mountain
ridges with their cols, junctions, roads, routes) and baked by
`scripts/world-island-bake.ts` into `public/world/island/` (relief shaped
around the roads, roads with their heights). Run the bake after changing
the plan:

```bash
cd apps/web && npx tsx scripts/world-island-bake.ts
```

Design rules: no dead end (every col climbs one side and descends the
other), climbs laid on the relief's contour lines with hairpins between
legs held 48 m apart, every road under its own maximum grade. Everything
visible is generated in one low-poly language (`island/render/kit.ts`,
`structures.ts`): no downloaded model, no texture but the col signs.
