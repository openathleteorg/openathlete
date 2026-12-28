# OpenAthlete World

A virtual riding world in the browser: smart trainers and sensors over
Bluetooth, a cycling physics model from the literature, structured sessions
in ERG, rides saved as FIT activities, and a procedural low-poly world.
Multiplayer comes next.

## Layout

| Path                   | What                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `devices/`             | Bluetooth: GATT numbers, protocol parsers, drivers, sensor hub                            |
| `devices/transport.ts` | The seam: Web Bluetooth, the native plugin (iOS, Android), the virtual devices            |
| `devices/virtual.ts`   | In-memory FTMS trainer and HRM, byte for byte: dev mode and tests                         |
| `physics/`             | Martin et al. (1998) power model, ISA air density. Every constant in `physics/SOURCES.md` |
| `route/`               | Routes as a 1D elevation profile; the world is drawn around them                          |
| `ride/`                | The ride simulation: watts to speed along the route                                       |
| `workout/`             | Planned sessions as ERG plans, the session state machine, Coggan's power zones            |
| `record/`              | 1 s recording, summary (normalized power), FIT file, the ride's backup in IndexedDB       |
| `island/`              | The island: its plan, relief, baked data, streams, land survey, villages, roadside, life  |
| `island/render/`       | Its renderer: terrain LOD, sky, water, roads, generated low-poly kit, buildings, post     |
| `island/explorer/`     | `/world/explorer`, development builds only: fly anywhere, ride any route, read the costs  |
| `scene/`               | The rider model and the view interface the screens draw through                           |
| `rider/`               | The rider and the bike, generated: sculptures, sweeps, materials, details, the garage     |
| `ui/`                  | Loading, hub, pairing, HUD (`ui/hud/`), summary and settings screens                      |
| `ui/kit/`              | World's components: buttons, chips, switch, slider, segmented control, session blocks     |
| `brand/`               | Logo files and World's doors in the app (portal, sidebar entry); light, loaded by the app |
| `world.css`            | World's tokens (night blues, the logo's four colours, zones, echo, spring) and styles     |
| `settings.ts`          | The rider's World settings, stored on the device                                          |
| `dev/`                 | Dev panel, only in development builds                                                     |

## Protocols

| Protocol                                       | Status                                               |
| ---------------------------------------------- | ---------------------------------------------------- |
| FTMS (0x1826): data, ERG, SIM                  | Done                                                 |
| Tacx FE-C over BLE (6E40FEC1): data, ERG, SIM  | Done, paced at 4 commands a second (no answers)      |
| Wahoo control (A026E005, inside Cycling Power) | Done: ERG and SIM, for KICKRs from before FTMS       |
| Cycling Power (0x1818)                         | Done (read-only for trainers with none of the above) |
| Cycling Speed and Cadence (0x1816)             | Cadence done                                         |
| Heart Rate (0x180D)                            | Done                                                 |

A trainer prefers FTMS, then FE-C, then Wahoo's control. FE-C and Wahoo
were written from their published or long-used byte layouts and tested
against fakes: they still need a ride on a real Flux and an old KICKR.

Speed always comes from the physics, never from the trainer: every trainer
gives the same speed for the same power and weight.

## Progress

Rules and numbers live in `libs/shared` (`world-progress.dto.ts`,
`world-goals.ts`); the API decides, the game shows.

- **Sparks**: earned by effort (10 a minute at FTP), records and badges;
  credited every minute, capped by the time since the last credit and by
  the day (4000). A badge pays by its route's length (100 to 600); a record
  already held pays again only when beaten by 1 %.
- **What the server knows of the island**: each route's length and each
  segment's length and gain, in `world-catalogue.generated.ts`, written by
  `scripts/world-catalogue.ts` from the baked roads. A route or a segment
  not in it earns nothing, and a time is judged against these lengths,
  never a client's. Run the script after a bake; a test fails otherwise.
- **The pace** (simulated for 1, 3, 6 and 10 hours a week): a first colour
  at once, something every week or two at 3 hours a week, the dream items
  in one to three months, the whole shop in about half a year.
- **Level**: from the lifetime Sparks, 1 to 50. Some items open at a
  level, and each of a dozen levels gives a colour no Spark buys.
- **Week** (ISO weeks, UTC): two days of 15 minutes or more keep the streak
  and pay the week's goal; three challenges a week, the same for everyone
  (how much, where, how often), paid once. Riding time, distance and
  climbing come with each credit, held to what that time allows; climbs and
  sprints come from the segment times.

## Who sees World

A desktop beta. `can-ride.ts` hides it on phones, tablets and in the iOS
and Android apps (`isWorldHidden`); elsewhere `Feature.WORLD` decides
(`brand/use-world-entry.ts`): Supporters first on an instance that sells
subscriptions, everyone on one that does not. The API holds the same line
on `/world/*` and on joining a route's room.

## In the iOS and Android apps

Hidden for now (see above); what follows is ready for the day it opens.

Their web views have no Web Bluetooth: `devices/native-bluetooth.ts` speaks
to `@capacitor-community/bluetooth-le` instead, under the same drivers.
There is no browser chooser either, so the transport scans for the role's
services and fills World's own sheet (`devices/chooser.ts`,
`ui/device-chooser.tsx`), strongest first, with what to do when Bluetooth
is off or refused. During a ride the screen stays on (`use-awake.ts`), and
the iPhone app, held in portrait elsewhere, lets World turn.

To see it in the iOS simulator, which has no Bluetooth, point
`server.url` in `capacitor.config.ts` at the dev server for a while and
ride the dev panel's virtual trainer; a real phone is needed for real
devices.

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

## The rider and the bike

Both are generated (`rider/`): the body, the head, the hands and the shoes
are sculpted as distance fields and meshed, the helmet and the glasses cut
from parametric sheets, the bike swept and turned from sections
(`sweep.ts`), its frame moulded in one piece. `/world/garage` (development
builds) shows them in a studio, every choice at hand, at each detail.

A model is drawn at one of four details (`detail.ts`): `full` is the
source, `high` the hub and the editor, `game` the ride, where the rider is
seen from a few metres behind, and every other rider on the road is drawn
too.

- **Sculpted parts** (body, head, frame) are reduced to a budget of
  triangles.
- **Built parts** (wheels, tubes, cranks, chain) are _built_ lighter
  instead: `withTolerance` sets how far a surface may stray from its shape
  (1.5 mm in a ride) and every sweep and turn takes only the sides and
  rings it needs. A wheel stays round with 33 sides; reduced from its fine
  mesh, it came out torn.
- **Draws**: in a ride the bike's plain materials (metal, plastic, leather)
  are one, their colour and finish in the vertices: 13 draws a bike, 27 a
  rider on it.
- **Dress**: the body is one mesh in one material, its shader drawing the
  jersey, the shorts and the socks from where each vertex is
  (`materials.ts`); the folds' shade is worked out once from the sculpture
  (`occlusion` in `mesher.ts`).

Sculpting takes seconds, and none of them on the page: two workers build
the models, one the riders and one the bikes (`model-worker.ts`), and hand
the page what each is made of, which it only assembles
(`model-builder.ts`). The page asks before it draws: the menu's rider
behind the loading screen, a look tried on in the editor under its veil,
the ride's models (the player's, the riders met, the fans) while the menu
is looked at (`prewarm.ts`). A bike crosses as a blueprint, its meshes and
its fit as plain data (`bike.ts`). A new look's shaders are compiled
without holding the page either, the rider shown staying until its
successor is ready.

The loading screens go on too (their logo, their bar): nothing holds the
page for more than a quarter of a second. The island's data is built by a
worker of its own (`island/island-worker.ts`), which sends back what the
land measured and everything placed on it; the page keeps only the ground,
asked for heights all ride long (`loadIslandOffPage`). The menu's world
and the island's renderer are built in short turns (`pace.ts`: `create`
instead of `new`), and a scene's first picture is drawn a piece at a time,
its shaders compiled beside the page (`scene/warm.ts`).

The meshes are kept on the device, in IndexedDB (`model-cache.ts`; nothing
leaves it): each worker has its store, the page its own for what it still
builds itself. A stored mesh is only as good as the code that made it:
`MODEL_VERSION` empties the stores, and a test fails when a model's source
changes without it being raised. In development nothing is kept unless
`localStorage['world.modelCache'] = '1'`.

In the island the riders cast their shadows in a small map of their own
(`island/render/near-shadow.ts`, a centimetre a texel, read by everything
the island draws) and reflect the sky (`sky-environment.ts`); they are left
out of the sun's large map, whose texels are wider than a bike's tubes.
`window.__worldStats()` gives the last frame's draws and triangles in
development.

## The island

The island is designed by hand in `island/plan.ts` (coastline, mountain
ridges with their cols, junctions, roads, routes) and baked by
`scripts/world-island-bake.ts` into `public/world/island/` (relief shaped
around the roads, roads with their heights, the streams the relief drains
into). Run the bake after changing the plan:

```bash
cd apps/web && npx tsx scripts/world-island-bake.ts
```

Design rules: no dead end (every col climbs one side and descends the
other), climbs laid on the relief's contour lines with hairpins between
legs held 48 m apart, every road under its own maximum grade. Everything
visible is generated in one low-poly language (`island/render/kit.ts`,
`structures.ts`): no downloaded model, no texture but the col signs.

### How the island is dressed

Everything placed on the island follows from the land, in this order, at
load time (`island/island-data.ts`), deterministic from the seed:

1. **Streams** (`streams.ts`, at bake time): the relief is filled so every
   hollow drains (priority flood), flow is accumulated, channels are traced
   from the cols to the sea, smoothed into meanders and kept off the roads
   but where they cross them. `Ground` carves their beds; a stone bridge
   carries the road over each crossing.
2. **Villages** (`villages.ts`): each grows along its main street around a
   square (fountain, plane trees, benches, a café, the church facing it),
   terraced houses shoulder to shoulder at the heart, lone houses behind
   garden walls further out, its name signed on every road in and out. The
   squares and footprints are levelled into the ground (`Ground.addPads`).
   Refuges and chapels stand at the cols and on the cape.
3. **Land** (`land.ts`): natural cover from altitude, sun, moisture and
   wind (oak woods in the damp valleys, garrigue on the dry slopes, pines
   up the mountains, alpine grass, dunes), then the farmland in parcels: a
   Voronoi cadastre on an integer hash that the terrain shader computes to
   the bit (`PARCEL_GLSL`), each parcel with a crop chosen for its ground.
4. **Scatter** (`scatter.ts`): the wild land cell by cell from its cover,
   with forest edges and riparian poplars; the farmland parcel by parcel
   (olives and orchards on grids, vines and lavender in rows along the
   contours, hedges and dry-stone walls on the borders).
5. **Roadside** (`roadside.ts`): power lines, direction signs at junctions,
   chevrons and troughs at hairpins, gradient signs, viewpoints, retaining
   walls on the cuts, guardrails over the drops.
6. **Life** (`life.ts`): herds in the pastures and on the alpine grass,
   fans at the col tops, gulls over the harbour (animated on the GPU).

Port-Azur and Les Salines stand on the south coast's cliffs: the harbour
and the beach are below them, at the sea.

## Staying smooth

The first quality comes from the graphics chip's name (`defaultQuality`):
no 3D without one, Eco on small ones. During a ride `smoothness.ts` watches
the time between frames and relieves the picture while it is slow (fewer
pixels, a shorter reach), without ever compiling a shader again. A ride
still too slow starts the next one in Eco, unless the rider chose the
quality. The scenery's instances behind the camera are left out
(`inSight`), except those whose shadows may fall in view.
