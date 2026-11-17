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
| `workout/`             | Planned sessions as ERG plans, and the session state machine                              |
| `record/`              | 1 s recording, summary (normalized power), FIT file via Garmin's SDK                      |
| `scene/`               | Seeded world generation (loop, terrain, scenery) and the three.js renderer                |
| `ui/`                  | Pairing screen, ride screen and HUD, session panel, ride summary                          |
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
rate, ↑/↓ for ±10 W.
