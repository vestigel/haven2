# Haven 2

[Play Haven 2](https://haven2.port-haven.workers.dev/) in a browser with WebGL 2. Enter a display name the first time you play. You start on a random city sidewalk and respawn on a clear sidewalk after death. There is no download or account sign-in.

![A player standing on Ocean Drive near a yellow coupe, a ramp and the passing train](docs/ocean-drive.png)

When a new release goes live, Haven 2 stops play and shows **Refresh to play**. Refreshing rejoins the shared city.

## Settings and sound

Click once in the world to capture the mouse. Move the mouse to turn the camera, with the crosshair fixed in the center. Click again to fire. Press **Esc** to release the mouse and use the menus. Moving with WASD or turning with the arrow keys hides the pointer even without mouse capture. Browsers without pointer lock support still accept ordinary mouse motion and the arrow keys.

Open **Game menu → Settings** to adjust how quickly the camera turns. On a computer, select any movement, camera, action or weapon binding and press a key. Weapons accept letters as well as numbers. Choosing an occupied key swaps the two actions. To move the game menu off Esc, choose a free key. Esc still releases the mouse and closes dialogs. Hover over a weapon icon to see its shortcut. Use **Save & resume** to keep these preferences in a separate browser cookie for one year. Closing the panel discards changes.

Click, tap or press a game key to enable audio. Gunfire, explosions, impacts, vehicle sounds and voices use recordings from Port Haven. Nearby pedestrians play short meme recordings within eight meters. A cooldown prevents voices talking over one another. See [audio sources and license notes](public/audio/CREDITS.txt).

## Play together

Open **Online** in the top bar to see everyone’s name and kill count. The minimap and city map show your location and hide other players. Names and health bars appear above other players within one city block (53 meters). Players and drones are visible up to 190 meters away. When you kill another player, you each see the other’s name. Your total counts player kills since joining and survives respawns. Enter a display name and choose **Save and rejoin** to remember it in this browser. Copy the invite link to bring friends into the same city. Everyone joins `ocean`, including visitors with old room links. The city supports eight players. If the connection drops or the room is full, the game retries automatically.

Choose **Player skin** in the game menu or **Online**. Press **Random skin** to preview the front and back of a new outfit. Use **Save and wear** to equip it immediately for everyone in the room. Closing the preview leaves your current skin alone. To go back to the original jacket, choose **Classic** and save.

Haven uses a first-party browser cookie to keep your skin and lifetime statistics across visits and name changes. Administrators can see your latest name, IP address, country, browser information, last play time and gameplay totals. Clearing the cookie or using a different browser starts a separate record. Clearing the cookie leaves the previous record in the database.

| Action | Computer defaults | Phone |
| --- | --- | --- |
| Walk, swim, steer or reverse | WASD | Left stick |
| Dive | Look down and press W | Look down and push the left stick forward |
| Swim up | Hold Space | Hold the up arrow |
| Sprint | Shift | Push stick to the edge |
| Aim | Move mouse or use arrows | Swipe on the world |
| Fire, grab or launch | Left click | Crosshair button, drag to aim |
| Gather a gravity ball in slot 4 | Hold left click | Hold the crosshair button |
| Get in, get out, board, pick up a trampoline or set down an object | E | Hand button |
| Grab or release a ladder | E | Hand button |
| Grind a train track | E | Hand button |
| Climb up or down | W or S | Left stick up or down |
| Jump, leave a ladder or rail, or handbrake | Space | Up arrow |
| Launch and boost the Jetstream | Hold Space | Hold Boost |
| Climb, dive or steer in flight | W/S and A/D | Left stick |
| Swing with the grapple gun in slot 6 | Hold left click, release to let go | Hold the crosshair button, lift to let go |
| Zip to the cyan ring in slot 6 | Hold left click, release to let go | Hold the crosshair button, lift to let go |
| Select weapon | 1–7 by default, scroll or click a slot | Tap a slot |
| Trigger your pipe bombs | R | Detonate button |
| City map | M or click radar | Tap radar |
| Settings | Esc or menu button | Menu button |

Drive a parked car or take over a passing one. There are 56 cars driving seven routes around town. Blocked drivers check both sides, back up when there is room and try to pass. Gunfire makes them swerve and accelerate for a few seconds. You can shoot and change weapons in ordinary cars. In one of these cars, aim the launcher down at the road beneath you and fire to rocket jump without damaging yourself or the car. Cars have 150 health and can collide with one another without taking damage. They take 90% less damage from bullets, but you can still aim low to puncture tires. One flat disables steering until the car respawns. Explosions can ignite nearby cars. Wrecks disappear after 30 seconds and the vehicles return elsewhere.

**Tunneling and earth rise.** Laser Eyes, rockets and pipe bombs carve smooth craters at the surface. Aim at the floor, walls or ceiling to dig underground. You can cut a vertical shaft, turn sideways to tunnel under a street, or aim diagonally to make a slope. Lava glows at the base 80 meters below street level. Touching it kills you instantly, even during spawn protection. The subway lining is protected.

Everyone shares the **Earth rise** countdown. Every 10 minutes the ground fully restores. Bushes disappear when you dig out their roots and return with the ground. Open shafts lift you and nearby objects during the last six seconds. Get out of covered tunnels and caves before the timer reaches zero or the rising earth will crush you. Earth Rise and lava deaths never award a kill to another player.

Three diamonds on the map track special cars. The lime **Comet** starts on the southern straight of the outer circuit. It has a black wing and can exceed 360 km/h. One cyan **Jetstream** starts on southern Ocean Drive and the other in the northwest, in Foundry. Each has a rear rocket booster. Hold Space or Boost to launch. While boosting, push forward to climb, pull back to dive or center the controls to level out. Release boost to coast back down. Exit the Jetstream to fire weapons or detonate pipe bombs.

Gold squares on the map mark three tanks. Drive over cars or wrecks to flatten them. Aim the turret with the camera and use the normal fire control to launch heavy rockets. You can use your weapons and pipe bomb remote again when you exit.

A hidden radiation token activates when you walk over it with another player in the room. An air-raid siren sounds and everyone sees a three-second countdown. The strike tracks the nearest living opponent through the countdown and detonates at their position. Five minutes after detonation, the token reappears in a different random building. The city cycles through the available hiding spots before reusing them. Defeating the Marshal drops an extra token with the same countdown. You have one minute to pick it up. A strike flashes every screen, levels buildings touching the 52-meter blast radius and raises a mushroom cloud visible across the island. The dust settles over a minute.

Look for the yellow trim above each entrance. Walk up the stairs and use the aisle beside them to reach the next flight. The last flight opens onto the roof. The camera moves closer when walls, floors or stairs block your view. Walk into the yellow ladder on the east wall to climb to the roof at 9.6 meters per second. You can also grab it at the roof edge to climb down.

Explosions and trains destroy building blocks. Tanks can drive through walls. Bullets and ordinary car impacts leave buildings intact. A car that explodes can still damage a building.

Ten towers around the city have 10 to 16 storeys. Look for the rounded glass corners on the north bank. A corner or a whole face can shear off while the other side stays up. Undercut a tower deeply on one side to tip it into the street. Destroy supports on opposite sides and it can buckle straight down onto its own foundation. Uneven damage can make one side peel outward while the rest drops in place. A roof can land on the floor below, but several falling storeys can punch through it. Listen for masonry breaking loose and landing. Within 45 meters, the impact shakes your screen. Falling panels can hurt anyone, including the player who brought the building down. They can also hit vehicles, break through neighboring buildings and trigger another collapse. Dust rises where panels land and hangs in the air for about ten seconds. You can still see yourself and nearby objects through it.

While a building is falling, use the rifle to shoot individual panels out of it. A rocket can blast a hole through several floors and knock the surviving sections off course. The gravity gun can catch a falling panel or collect it into a gravity ball.

Buildings finish repairing one minute after the last damage. A collapsed building rises straight up in its original footprint during the last five seconds, carrying players, vehicles and loose objects onto the roof. It starts at the lowest exposed ground in that footprint when the repair begins. If something lands over the stairwell, the hatch stays covered until it moves clear.

The city map marks four areas. Look for brick factories and amber window frames in **Foundry** to the northwest and blue glass towers in **Glass Quay** to the northeast. **Garden Market** in the southwest has striped awnings, green shutters and terracotta roofs. Pastel balconies and palms line **Ocean Drive** in the southeast.

Diagonal streets cut through the west side of the 512 by 576 meter island. Three red arch bridges carry roads across the northern river. Follow the bank to find two rail bridges, coves and waterfalls at the cliffs. You can see the riverbed through the water. When you break through the bank, water spreads through connected tunnels and rises in low spots up to the river level. Intact ground keeps separate passages dry. The water returns to the river channel when the earth rises.

**Swimming.** Wade into deep water to start swimming. Look down and move forward to dive, or aim level to swim through a flooded tunnel. Stop moving to float up slowly or hold the jump control to swim up faster. Once your head is underwater, you have **15 seconds of air**. Surface to reset the countdown. If you run out of air, you drown and respawn.

Slot 3 throws a sticky pipe bomb. It stops when it hits the ground or a wall and rides along on cars, trains, players and pedestrians. A trampoline can bounce it back into the air. Press **R** or tap **Detonate** to trigger all your active bombs together, even with a different weapon equipped. There is no limit on active pipe bombs. They stay armed until you trigger them or leave the room. The gravity gun can move an armed bomb without changing who controls its remote.

Slot 4 is the gravity gun. Tap once to grab a vehicle, person or part of a building. Aim to move it. Fire again to launch, or use the hand action to place it. The gravity gun removes a building block intact. Loose building blocks disappear after ten continuous seconds at rest on the ground. Picking one up or gathering it into a gravity ball resets the timer. Line it up over another loose block and set it down to stack them. Removing a supporting block can trigger a collapse. Place a pink trampoline across the yellow railway on the map to derail the train. The train normally completes the 2.8 km route in about six minutes, including its station stop.

**Hold fire in slot 4** to pull nearby wall panels, trees, vehicles, pedestrians and other objects into a ball. Sweep your aim to gather more. At five pieces the field turns green. Release fire to send it rolling in the direction you face. The colored field disappears on release. Below five, the ball stays suspended until you gather more. Press **E** or tap the hand button to destroy the ball.

A rolling ball tears through buildings, wrecks vehicles, derails the train and kills any player it touches, including the shooter. Each piece it collects while charging or rolling makes it bigger, with no size limit. When two balls touch, they merge into one larger ball carrying all their pieces. A fast ball can clear a small hole or get stuck in a deep crater. The ball keeps its cargo even when hit by gunfire or explosions. It ricochets off the island edges at full speed and lasts up to one minute from the moment it forms, including charging time. When the minute runs out, the ball breaks apart. The rubble tumbles to the ground, bounces and settles briefly before disappearing. Destroying the ball by hand still clears it in a cloud of dust. Listen for a stone rumble that gets louder as it approaches.

Slot 5 deploys an attack drone. The closest living opponent is selected by default. Tap the slot or press its key again to cycle through opponents. Check the name above the weapon bar before firing. Press fire once to launch. Each player can have one drone in flight. A direct hit deals 50 damage, half a player’s full health. It can hit obstacles or be shot down, and it disappears when either player leaves. Drones require another player to target.

Slot 6 is the **grapple gun**. Use it on foot and watch the target near the crosshair.

- **Green diamond** — Aim close to a roofline, building corner or cloud rim within 60 meters to lock onto the edge. Hold fire to swing and steer with WASD or the left stick. Release on the upswing to carry your speed into the air.
- **Cyan ring** — Aim away from edges and hold fire to zip toward the ring. Aim up to gain height or down over a roof edge to descend. Release fire to let go early or ride to the end. You keep your horizontal speed and gradually slow as you fall. Steer slightly with WASD or the left stick.

Switching weapons also releases the line. You can fire again in midair. Landing starts a five-second cooldown for both modes. The timer appears on slot 6.

Slot 7 is the **Net Missle**. It selects the closest eligible airborne opponent. Tap the slot or press its key again to cycle through eligible players and check the name above the weapon bar. Flying Jetstream drivers and players swinging or ziplining can be targeted immediately. Other players must be off the ground for more than half a second. Fire once to send the rocket forward in the direction you face. After a fifth of a second, it banks toward the target and accelerates in pursuit. It banks at up to 150 degrees per second, so a well-timed dodge can make it overshoot. Follow its blue and cyan trail as it climbs over buildings. It flies faster than its target, who sees an incoming warning with the distance to the rocket. You can have one in flight at a time. Landing before impact breaks the lock.

A hit pulls the player out of their vehicle or off their line without damaging them. They keep their momentum as they fall in the net. Once they land, they’re stuck in place for ten seconds. A countdown replaces their weapon bar until the net releases them.

Everyone spawns with all seven weapons and unlimited ammo. Death keeps your loadout. Falls and your own weapon damage cost no health, except for contact with a rolling gravity ball. Some pedestrians chase attackers and swing bats when they hear nearby gunfire or witness violence. After 30 seconds, dead pedestrians return on a randomly chosen, unoccupied stretch of sidewalk at least 35 meters away. Watch for The Marshal, a giant armed boss who patrols near Ocean Drive. Other players and incoming drones can hurt you. Drive up ramps from the low end. Their sides and backs are solid. Striped guardrails mark the cliff edges where the playable plateau ends. Opening the menu leaves the shared world running.

## Pedestrian power-ups

Defeated street pedestrians have a 15% chance to drop a token. Summoned mobs and pedestrians hunting during Nightmare never drop tokens. All six pedestrian tokens are equally likely. Walk over one to use it against the nearest living opponent. Volcano picks a random living opponent instead. If there’s nobody to target, the token stays put. Uncollected tokens disappear after one minute. Only the collector sees the pickup notification.

| Token | Effect |
| --- | --- |
| Mob attack | Up to 18 bat-wielding pedestrians close in from several directions and attack for 15 seconds. Summoned pedestrians leave no tokens. |
| Ice block | The target drops what they’re holding, leaves any ride or grapple and freezes in ice. The ten-second countdown starts when they land. |
| Nightmare | For 20 seconds, the target sees pedestrians as hunched, glowing-eyed zombies and hears nearby growls over the wind. Pedestrians and the Marshal hunt them until daylight returns. |
| Laser robot | A 43-meter robot lands at a random location away from the initial target, sometimes on a roof. It walks straight through buildings toward the nearest living player, including the collector. Within 78 meters it sweeps the area with lasers. It has 2,400 HP and stays in the city until destroyed. |
| Black ice | The target sees snowfall and icy streets for 20 seconds. They slide on foot and lose traction when driving. |
| Volcano | The target’s screen shakes as a 52-meter volcano rises under their position. It crushes everything in its path, spills deadly lava onto the streets and launches lava balls at irregular intervals. Direct hits can destroy even a tank. |

**Volcano** stays where it erupted, even if either player leaves. Everyone can get caught in the eruption, including the collector. One minute after pickup, the lava stops flowing and the volcano stops firing. Balls already in flight still land. The cooled mountain is solid. It sinks during the last six seconds of Earth Rise, then buildings underneath can rebuild. If the eruption is still active when those six seconds begin, the mountain waits for the next Earth Rise.

Night and winter change only the target’s view. Everyone shares the crowd, ice block, robot and building damage. Picking up the same timed effect on a player restarts it. These effects end when either player leaves. Robots keep moving when players die or leave. They never respawn with a player.

**Laser Eyes** drop when a robot dies. You can collect the token within one minute, even if you’re alone. For the next 30 seconds, hold fire to shoot twin beams across the map. They pierce players, vehicles and buildings, shred falling panels and derail trains. Hold your aim to extend a tunnel in any direction. The countdown appears in the weapon bar. Tanks and Jetstreams keep their usual controls.

## Central Station

**Rail and bridge damage.** Explosions and Laser Eyes can destroy sections of track, road and rail bridges, and Central Station. Rolling gravity balls can destroy road bridges and Central Station, but tracks and rail bridges survive contact. Bridge decks, arches and ties break apart and fall into the river. The water stays open until the bridge is repaired. Red marks on the map show broken crossings and rails. A red × replaces the station marker while the platform and stairs are gone. Trains skip a destroyed station. If the wheels reach a gap or a rail bridge collapses under the train, it derails. Grinders lose their grip at a break.

Repairs take one minute. If you dig out the ground supporting the tracks, those sections also need the next Earth Rise. Tunnels with intact earth over them leave the tracks in place.

Jump onto the tracks, face the way you want to go and press **E** or tap the hand button to grind the nearest rail. You follow the curves and subway slopes at 42 meters per second. Press **Space** or tap the up arrow to jump off with your momentum. Hitting a train or another obstacle knocks you off. If you hit another player, you both go flying.

Open the map and look for **M** northwest of Ocean Drive. The dashed yellow line marks the 672-meter subway. It winds beneath the western districts, passing under the surface rails before straightening out at the platform. Walk down the signed stairs from the east and stand behind the yellow strip. The train runs 12 meters below the city and stops at the platform for 10 seconds each lap. Press **E** or tap the hand button to board or step off. The train runs automatically. The gravity gun can lift and throw an empty train. Derailed and thrown carriages can fall into holes and get stuck. The train stays derailed for 30 seconds before returning to service. The train rejoins at a carriage touching intact track when there is room for all five cars. Otherwise it looks ahead for a continuous stretch and waits if the line is still too damaged. Touching a train on foot bounces you onto its roof.

## Development

Use Node.js 24 and npm. Run the following from the repository root.

```sh
npm ci
npm run dev
```

The development server at [localhost:3000](http://localhost:3000/) runs Vite and a Node WebSocket adapter. Open the game in two tabs to play together. Restart the server after editing shared or server modules. The local city lives in memory. Player records persist in `.cache/haven.sqlite`. Wrangler previews use a separate local Durable Object database under `.wrangler/`.

## Private player records

Open `/admin/` on the game host and use the username `admin` with the configured password. The read-only table lists the most recently active browsers first. Search by display name, scroll across for weapon and device details, and use **Refresh** for the latest saved totals. All times are UTC and play duration is in hours, minutes and seconds.

The page returns 404 until `ADMIN_PASSWORD` is configured. It requires HTTPS outside localhost. Use a long, randomly generated password, share it only with administrators, and rotate it when access changes.

- For Cloudflare, run `npx wrangler secret put ADMIN_PASSWORD` in the deployment account and enter the password at the prompt. Deploy the updated Worker as described below. No separate database or new binding is needed.
- For local Node development, set `ADMIN_PASSWORD` in the server environment before running `npm run dev`. For a local Wrangler preview, put `ADMIN_PASSWORD` in the ignored `.dev.vars` file. Use separate local credentials. Keep secrets and database files outside `public/` and `dist/`.

The server issues a random, HttpOnly cookie with a rolling one-year lifetime. It stores a hash of that cookie as the lookup key. Browser tabs with the same cookie contribute to the same row. Play time counts connected time once across overlapping tabs. The server saves on join, every minute during play and on disconnect. A sudden server shutdown can lose changes since the last checkpoint. The game HUD still shows player kills since joining.

The server counts opposing player kills, deaths, NPC kills (including the Marshal), successful drone launches, rifle shots, launcher rockets, pipe bombs, gravity gun shots, grapple attachments and tank rockets. Distance includes travel on foot and in vehicles and excludes respawn jumps. Blast depth is the additional drop in ground level at the center of each excavation, in meters. A building counts once when its roof and all upper floors are gone, until rebuilt. Trains count on derailment, once per incident.

The database stores the latest IP address, Cloudflare country code when available, and browser User-Agent for each player. Node development uses the socket address and leaves country blank. These details and lifetime totals stay out of game snapshots. Records remain until removed by the operator. Restrict database and backup access and review applicable privacy and retention requirements before deployment.

## Build and test

[GitHub Actions](https://github.com/vestigel/haven2/actions/workflows/ci.yml) runs the unit tests, TypeScript check, production build and all four integration checks on pull requests and pushes to `main`. You can also select **Run workflow** to check a branch manually. The integration checks use Chromium and a local Wrangler preview on the runner. They require no Cloudflare credentials and do not deploy.

To reproduce a CI failure locally, run the relevant commands below after `npm ci`.

```sh
npm test
npm run build
npm run preview
```

The preview command starts Workers and SQLite-backed Durable Objects locally at [localhost:8787](http://localhost:8787/). Restart the preview after a rebuild so Wrangler loads the new asset manifest. In another terminal run the integration checks against it.

```sh
npm run test:room -- http://localhost:8787
npm run test:browser -- http://localhost:8787/
node test/update.mjs http://localhost:8787/
npm run test:controls -- http://localhost:8787/
```

The controls check verifies pointer capture, camera motion, firing and audio playback. The browser check runs three clients across two headless Chromium instances, one with touch emulation. It forces the third client’s first connection to fail and checks that all three see each other after the retry. Set `CHROMIUM_PATH` if the executable is outside `/usr/bin/chromium`. The test uses software WebGL so it can run without a GPU. Real-time play benefits from hardware acceleration.

## Where to change things

| Area | Files |
| --- | --- |
| Frame loop, sound, touch and desktop controls | `src/main.ts`, `src/client/input.ts`, `src/client/audio.ts` |
| HUD, minimap, menus, invites, weapon silhouettes | `index.html`, `src/ui/` |
| Excavation, flooding and tunnel surfaces | `src/shared/earth.ts`, `src/shared/slopes.ts`, `src/shared/water.ts`, `src/render/tunnels.ts`, `src/render/river.ts` |
| Volcano terrain, lava and impacts | `src/shared/volcano.ts`, `src/shared/eruption.ts`, `src/render/volcano.ts` |
| Terrain, ramps, modular buildings and spatial index | `src/shared/map.ts` |
| Streets, districts, river, bridges and flooding | `src/shared/city.ts`, `src/shared/water.ts`, `src/render/districts.ts`, `src/render/bridges.ts`, `src/render/river.ts`, `src/render/landscape.ts` |
| Rail alignment, grades and breakable transit infrastructure | `src/shared/railway.ts`, `src/shared/transit.ts` |
| Spawn positions, road traffic and nuke pickup | `src/shared/spawn.ts`, `src/shared/traffic.ts`, `src/shared/nuke.ts` |
| Car steering, wheel contacts, gravity, impulses, support and collision resolution | `src/shared/physics.ts` |
| Structural support, ladder access and repairs | `src/shared/structures.ts`, `src/shared/restoration.ts` |
| Rigid sections, falling panels and client prediction | `src/shared/collapsePhysics.ts`, `src/shared/fall.ts`, `src/client/falling.ts` |
| Weapon targeting, firing, tire hits, object grabbing and stacking | `src/shared/weapons.ts` |
| Grapple targeting, swings, ziplines, air steering and landing | `src/shared/grapple.ts` |
| Gravity ball collection, rolling contacts and growth | `src/shared/gravity.ts`, `src/render/gravity.ts` |
| Train schedule, carriages, riding, collisions and derailment | `src/shared/train.ts` |
| Rail grinding and collisions along the track | `src/shared/grind.ts` |
| Underground track, stairs, platform and tunnel | `src/shared/subway.ts`, `src/render/subway.ts` |
| Sticky bomb contacts and moving targets | `src/shared/bombs.ts`, `src/shared/physics.ts` |
| Authoritative tick order, damage, explosions, spawn and reset timers | `src/shared/simulation.ts` |
| Body fields, camera, input validation, tuning constants | `src/shared/state.ts` |
| Pedestrian drops, timed effects and robot attacks | `src/shared/powerups.ts`, `src/shared/robot.ts`, `src/shared/laserEyes.ts`, `src/render/powerups.ts`, `src/render/weather.ts`, `test/powerups.test.ts` |
| Pedestrian routes, starting locations and bat attacks | `src/shared/pedestrians.ts` |
| Drone and net missile targeting, flight and collision | `src/shared/drones.ts`, `src/shared/net.ts` |
| Network snapshots and interpolation | `src/shared/wire.ts`, `src/client/connection.ts` |
| Player skins | `src/shared/skins.ts`, `src/ui/skin.ts`, `src/render/skinPreview.ts`, `src/render/people.ts` |
| Cookie identity, SQLite totals and private table | `server/identity.ts`, `server/players.ts`, `server/admin.ts`, `src/shared/stats.ts`, `test/players.test.ts` |
| WebSocket sessions and saving | `server/session.ts`, `server/worker.ts`, `server/dev.ts` |
| World rendering, effects, materials and geometry | `src/render/world.ts`, `shapes.ts`, `architecture.ts`, `landscape.ts`, `clouds.ts`, `nuke.ts`, `traffic.ts` |
| Vehicle models, damage states, characters and articulated ragdolls | `src/render/vehicles.ts`, `src/render/people.ts` |
| Gameplay and replication regressions | `test/grapple.test.ts`, `test/gravity.test.ts`, `test/game.test.ts`, `test/gameplay.test.ts`, `test/city.test.ts`, `test/structures.test.ts`, `test/restoration.test.ts`, `test/traffic.test.ts`, `test/driving.test.ts`, `test/camera.test.ts`, `test/room.ts`, `test/browser.mjs`, `test/controls.mjs` |

The simulation uses meters, seconds, Y up and yaw zero toward negative Z. Expiration timestamps use Unix milliseconds. The server runs physics at 30 Hz and sends changed entities at 15 Hz. Clients submit controls. The browser interpolates motion and solves visual ragdoll joints locally. Vehicles use a simplified wheel contact and traction model. Collision shapes approximate the meshes. Ragdoll limbs and debris particles may differ between clients.

The server checks support only when parts change. Connected floors bridge small gaps. Each perimeter wall carries the nearby portion of the floors above it. The simulation compares the weight of the remaining floors with the capacity of the surviving walls and checks whether their center of mass still lies over the supports. It checks gaps separately when the frame can still stand. After a section breaks away, it recalculates the load on the remaining structure. The server uses cannon-es to simulate tipping sections and vertical tower collapses. Each rigid body carries a group of panels. Impacts can remove individual panels and change the group's velocity and spin. Small vertical drops use free fall. The server sends one transform and a list of surviving panel IDs per rigid section. The browser predicts motion between packets and uses the same transforms for rendering, camera collisions and aiming. Intact distant buildings use simpler meshes. Distant vehicles and pedestrians share a draw call, and the renderer reuses scenery shadows between updates.

Static part IDs come from deterministic map generation. Preserve their order when updating a live map or migrate the saved state version in `Simulation`. When adding a replicated field update the encoder and decoder together and cover it in the replication tests.

## Cloudflare

The deployment uses Workers Static Assets, a Worker WebSocket route and the existing SQLite-backed `ocean` Durable Object. Only `/room/ocean` accepts game connections. The `players` table is created automatically alongside the saved city. Run `npm run deploy` with Wrangler authenticated to the intended account. It publishes the Worker named in `wrangler.jsonc`. Use a different name for a separate installation. Keep `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the deployment environment. They are never needed in the browser.

The last player leaving stops the tick timer and saves the world. The active city checkpoints once a minute and resumes using wall-clock reset deadlines when someone returns.

The configuration uses services available on the Free plan. Active simulation time, incoming WebSocket messages and storage operations count toward account quotas. Continuous play can exhaust the daily allowance. See [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) before increasing room capacity or tick frequency.
