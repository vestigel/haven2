import { stationId, undermined, type TransitHit } from './transit.ts'
import { Earth, EARTH_RISE_MS, terrainHeight, touchesLava, underwater } from './earth.ts'
import { emptyTotals, type Totals } from './stats.ts'
import { restoreTerrain } from './restoration.ts'
import { updateVolcanoes } from './eruption.ts'
import type { Volcano } from './volcano.ts'
import { hunt, marshal } from './boss.ts'
import { clear, playerSpawn } from './spawn.ts'
import { circuits, trafficCar, cruise, scareTraffic, resetDriver } from './traffic.ts'
import { cancelStrike, hideNuke, levelBuildings, updateNuke } from './nuke.ts'
import { dropPower, expirePowers, restrainedStep, updatePowers } from './powerups.ts'
import { detach, followBomb } from './bombs.ts'
import { onStairs, opening } from './subway.ts'
import { CollapsePhysics } from './collapsePhysics.ts'
import { collapse, dropPanels, climb } from './structures.ts'
import { panelPose, strikeTime, type Topple } from './fall.ts'
import { alertWitnesses, walk, routes, pedestrianCount, pedestrianSpawn } from './pedestrians.ts'
import { airborne, flyNet } from './net.ts'
import { flyDrone } from './drones.ts'
import { bounceOntoRoof, moveTrain, carSpacing, derail } from './train.ts'
import { destroyBall, rollBalls } from './gravity.ts'
import { finishGrappleStep, landGrapple, moveGrapple, releaseGrapple } from './grapple.ts'
import { grind, grindStarts, grindTarget, resolveGrinds } from './grind.ts'
import { armedBombs, hold, release, detachHeld, updateWeapon } from './weapons.ts'
import {
  add,
  boxDistanceSquared,
  dist,
  facing,
  forward,
  mix,
  overlap,
  position,
  random,
  touchesSphere,
  type Box,
  type Point,
} from './math.ts'
import { nearRail } from './railway.ts'
import {
  nearScenery,
  ground,
  surface,
  nearby,
  parts,
  buildingParts,
  leveled,
  buildings,
  city,
  northAvenues,
  initialDistance,
  streets,
  sidewalks,
  touchesRoad,
  stationDistance,
  railPose,
  type Part,
} from './map.ts'
import {
  ballHolding,
  BREATH_MS,
  DROP_LIFETIME,
  body,
  hitbox,
  GRAPPLE,
  isNetRocket,
  restrained,
  idle,
  MOVE_SCALE,
  NUKE_RESPAWN,
  NUKE_BLAST,
  NUKE_DUST_MS,
  COLLAPSE_DUST_MS,
  type Cloud,
  type Elimination,
  RESET,
  RESPAWN,
  isTank,
  isRocketCar,
  COMET,
  JETSTREAM,
  CAR_HEIGHT,
  crushed,
  isVehicle,
  BUILDING_RESET,
  CAR_HP,
  DERAIL_MS,
  LOOSE_BLOCK_MS,
  TANK_BLAST,
  type Nuke,
  type Drop,
  type Power,
  powerOn,
  STEP,
  type Body,
  type Input,
  type Effect,
  type SceneState,
} from './state.ts'
import { contain, drive, flyCar, impulse, integrate, swim, velocity } from './physics.ts'

const placements = [
  [5.45, 7.3, 0, -0.22],
  [-6, 1, 1, Math.PI],
  [-6, -10, 2, Math.PI],
  [6, -34, 4, 0],
  [-11, 38.5, 5, Math.PI / 2],
  [6, 49, 3, 0],
  [-59, -12, 6, 0],
  [-47, 3, 4, 0],
  [-47, 8.5, 2, 0],
  [-47, 14, 0, 0],
  [-100, 8, 1, Math.PI],
  [-153, 8, 2, 0],
  [-112, -60, 0, 0],
  [-59, -54, 1, 0],
  [-153, 67, 6, 0],
  [-85, 93, 5, Math.PI / 2],
  [6, 73, 2, 0],
  [-25, -31, 3, -Math.PI / 2],
  [-125, 26, 4, Math.PI / 2],
  [-6, -77, 6, Math.PI],
]

const simulationSeed = 1003

function randomPadSpot(rng: () => number) {
  const x = -150 + rng() * 164
  const z = -110 + rng() * 220
  return Math.abs(x) > 8 && !nearRail(x, z, 2) && !opening(x, z) && nearby(x, z, 2).size === 0
    ? { x, z }
    : undefined
}

function padSpawns(rng: () => number) {
  const spots = [
    [13, -6],
    [-9, 14],
    [19, 12],
    [-40, 41],
    [-19, -36],
    [-94, 18],
    [20, 98],
    [-149, -13],
    [-127, 95],
  ]
  for (let i = 0; i < 9; i++) {
    const spot = randomPadSpot(rng)
    if (spot) spots.push([spot.x, spot.z])
  }
  return spots
}

export type Save = {
  version: number
  bodies: Body[]
  replacements?: Body[]
  removed: [number, number][]
  covers?: number[]
  earth?: number[]
  water?: number[]
  transit?: [number, number, { x: number; z: number }?][]
  earthRiseAt?: number
  volcanoes?: Volcano[]
  riseStarts?: [number, { until: number; height: number }][]
  seq: number
  distance: number
  thrownTrain?: boolean
  bossReturnsAt?: number
  nukeReady?: number
  usedNukeHideouts?: number[]
  pickup?: Nuke
  marshalDrop?: Nuke
  drops?: Drop[]
  clouds?: Cloud[]
  stationUntil?: number
  derailed: number
}
export class Simulation implements SceneState {
  bodies = new Map<number, Body>()
  replacements: Body[] = []
  removed = new Map<number, number>()
  falling = new Map<number, number>()
  collapsePhysics = new CollapsePhysics()
  toppling = new Map<number, Topple>()
  rising = new Map<number, Box>()
  covers: number[] = []
  damaged = new Set<number>()
  destroyed = new Set<number>()
  stats = new Map<number, Totals>()
  damageOwners = new Map<number, number>()
  panelHits = new Map<number, Set<number>>()
  fallOwners = new Map<number, number>()
  drops: Drop[] = []
  powers: Power[] = []
  clouds: Cloud[] = []
  eliminations: Elimination[] = []
  marshalDrop?: Nuke
  marshalNuke?: Nuke
  earth = new Earth()
  earthRiseAt: number
  riseStarts = new Map<number, { until: number; height: number }>()
  effects: Effect[] = []
  inputs = new Map<number, Input>()
  queuedFire = new Set<number>()
  rng = random(simulationSeed)
  now: number
  seq = 0
  distance = initialDistance
  thrownTrain = false
  bossReturnsAt = 0
  nuke?: Nuke
  launchAt = 0
  nukeReady = 0
  usedNukeHideouts: number[] = []
  stationUntil = 0
  derailed = 0
  train: Body[] = []
  constructor(now = Date.now(), save?: Save) {
    this.now = now
    this.earth.now = now
    this.earthRiseAt = now + EARTH_RISE_MS
    if (save && [1, 2, 3, 4, 5, 6, 7, 8].includes(save.version)) {
      this.seq = save.seq
      // Legacy checkpoints have no drop time. Give those pickups one final minute.
      this.drops = save.drops?.map((d) => ({ ...d, until: d.until ?? now + DROP_LIFETIME })) ?? []
      this.clouds = save.clouds?.slice() ?? []
      if (save.marshalDrop) {
        this.marshalDrop = { ...save.marshalDrop, until: save.marshalDrop.until ?? now + DROP_LIFETIME }
        // Older saves don't carry the new terrain. Keep a buried token reachable.
        if (save.version < 8) {
          const drop = this.marshalDrop
          drop.y = Math.max(drop.y, surface(drop.x, drop.z, this.earth, drop.y) + 1)
        }
        this.marshalNuke = { ...this.marshalDrop }
      }
      this.thrownTrain = !!save.thrownTrain
      this.bossReturnsAt = save.bossReturnsAt ?? 0
      this.nukeReady = save.nukeReady ?? 0
      this.nuke = save.pickup && { ...save.pickup }
      this.usedNukeHideouts = save.usedNukeHideouts?.slice() ?? []
      // Older saves stored only a 90-second deadline. Keep the original drop time.
      if (!save.usedNukeHideouts && !this.nuke && this.nukeReady) this.nukeReady += NUKE_RESPAWN - 90_000
      // The old loop had a different origin, so resume legacy trains on Ocean Drive.
      this.distance =
        save.version < 6
          ? (save.stationUntil ?? 0) > now
            ? stationDistance
            : initialDistance
          : save.distance
      this.stationUntil = save.stationUntil ?? 0
      this.derailed = save.derailed
      if (save.version < 5 && this.derailed) this.derailed += DERAIL_MS - 23_000
      // Older maps could have more panels. Keep valid damage and loose blocks
      // without forwarding orphaned references to the renderer.
      this.removed = new Map(save.removed.filter(([id]) => parts[id]))
      if (save.version < 5) {
        const previousReset = save.version < 3 ? RESET : 600_000
        for (const [id, until] of this.removed)
          if (parts[id]?.building >= 0) this.removed.set(id, until - previousReset + BUILDING_RESET)
      }
      this.earth.apply(save.earth ?? [], save.water)
      for (const [id, until, impact] of save.transit ?? [])
        this.earth.transit.broken.set(id, { until, owner: 0, impact })
      this.earthRiseAt = save.earthRiseAt ?? this.earthRiseAt
      this.earth.volcanoes = structuredClone(save.volcanoes ?? [])
      this.riseStarts = new Map(save.riseStarts)
      this.covers = save.covers?.filter((id) => buildings[id]) ?? []
      this.replacements = save.replacements?.slice() ?? []
      const displaced: Body[] = []
      const occupied = new Set<number>()
      for (const b of save.bodies) {
        if (b.kind === 'drone' || b.kind === 'bomb' || (b.kind === 'block' && !parts[b.source])) continue
        // Keep ground contact for timed panels so reloading doesn't restart their countdown.
        // Other bodies recheck contact in case the terrain changed.
        if (b.kind !== 'block' || parts[b.source].building < 0 || !b.until) b.grounded = false
        if (save.version < 5 && b.kind === 'car' && b.hp) {
          b.hp *= CAR_HP / 100
          if (b.style === COMET && b.z === 184) b.z = city.south
        }
        b.boosting = false
        // Clear old spawn positions that overlap the shop ladder and a palm.
        if (b.kind === 'pad' && b.x === 16 && b.z === 98) b.x = 20
        if (b.kind === 'pad' && b.x === -96 && b.z === 18) b.x = -94
        b.ladder = 0
        b.kills = b.aggressor = b.swing = 0
        contain(b)
        b.target ??= 0
        if (save.version < 4) {
          // The old wreck deadline was 15 minutes and dead pedestrians had no timer.
          if (!b.hp && isVehicle(b)) b.until += RESPAWN - RESET
          if (b.kind === 'car' && b.x === -11 && b.z === 36) b.z = 38.5
          if (b.kind === 'pad' && Math.abs(b.x + 5.1) < 0.1 && Math.abs(b.z - 22.9) < 0.1) b.x = -10
        }
        // Old route numbers referred to the grid map. Place those walkers
        // after the vehicles load, leaving dead pedestrians on their timers.
        if (b.kind === 'npc' && b.hp) {
          if (save.version < 7 || !routes[b.source] || occupied.has(b.source)) {
            displaced.push(b)
            continue
          }
          occupied.add(b.source)
        }
        this.bodies.set(b.id, b)
        if (b.kind === 'train') this.train.push(b)
      }
      if (save.version < 6) {
        // The old tunnel no longer exists at its saved coordinates.
        if (!this.derailed)
          for (const car of this.train) {
            Object.assign(car, railPose(this.distance - car.style * carSpacing, 9))
            car.y += 2
            car.vx = car.vy = car.vz = 0
          }
        if (this.nuke && !this.nuke.target) this.nuke = hideNuke(this)
        for (const b of this.bodies.values()) {
          if (!b.hp || b.kind === 'train') continue
          if (
            (isVehicle(b) || b.kind === 'pad') &&
            (nearRail(b.x, b.z, 2) ||
              ground(b.x, b.z) < -1 ||
              buildings.some((t) => Math.abs(t.x - b.x) < t.w / 2 + 1 && Math.abs(t.z - b.z) < t.d / 2 + 1))
          ) {
            // Moving a stranded vehicle must not repair its damage.
            const { hp, tires } = b
            this.replace(b)
            Object.assign(b, { hp, tires })
          }
        }
      }
      if (save.version === 1) this.westCars()
      if (save.version < 4) this.expandFleet()
      this.specialCars()
      this.populate(displaced)
      // Older checkpoints discarded pads collected by balls. Include pending
      // replacements so repeated reloads cannot duplicate them.
      const pads = [...this.bodies.values(), ...this.replacements].filter((b) => b.kind === 'pad')
      for (const [x, z] of padSpawns(random(simulationSeed)).slice(pads.length))
        this.queueReplacement(body(++this.seq, 'pad', x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8))
      const damaged = new Set<number>()
      for (const id of this.removed.keys()) if (parts[id].building >= 0) damaged.add(parts[id].building)
      for (const id of damaged) {
        collapse(this, id, true)
        if (leveled(id, this.removed)) this.destroyed.add(id)
      }
      this.restore()
      return
    }
    for (const [x, z, c, yaw] of placements) {
      const b = this.create('car', x, 0.74, z, 2, CAR_HEIGHT, 4.45, c)
      b.yaw = yaw
    }
    for (const [x, z] of padSpawns(this.rng)) this.create('pad', x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8)
    this.westCars()
    this.expandFleet()
    this.specialCars()
    this.nuke = hideNuke(this)
    this.populate()
    for (let i = 0; i < 5; i++) this.train.push(this.create('train', 0, 2, 0, 3.65, 4, 11.8, i))
    moveTrain(this, 0)
  }
  specialCars() {
    // Existing rooms may already have moved or wrecked these cars.
    // The southern straight gives the Comet room to reach top speed.
    const fleet = [...this.bodies.values(), ...this.replacements]
    const park = (style: number, yaw: number, spots: number[][], existing?: Body) => {
      for (const [x, z] of spots) {
        const y = ground(x, z, this.earth) + CAR_HEIGHT / 2
        if (!clear(this, { x, y, z }, 2.3)) continue
        const car = existing ?? this.create('car', x, y, z, 2, CAR_HEIGHT, 4.45, style)
        Object.assign(car, { x, y, z, yaw })
        return car
      }
    }
    if (!fleet.some((b) => b.kind === 'car' && b.style === COMET))
      park(
        COMET,
        -Math.PI / 2,
        [-60, -70, -80, -90, -100].map((x) => [x, city.south]),
      )

    const north = [-356, -360, -354, -358].map((z) => [-377, z])
    const south = [54, 120, 130, 140, 150].map((z) => [-6, z])
    const jets = fleet.filter(isRocketCar)
    // Relocate the old second starter if it is still parked on Ocean Drive.
    const parked = jets.find((b) => b.hp && b.x === -6 && b.z === 120 && !velocity(b))
    if (parked && jets.length === 2 && jets.every((b) => b.z > 0)) park(JETSTREAM, Math.PI, north, parked)
    while (jets.length < 2) {
      const spots = jets.some((b) => b.z > 0) ? [...north, ...south] : [...south, ...north]
      const jet = park(JETSTREAM, Math.PI, spots)
      if (!jet) break
      jets.push(jet)
    }
  }
  westCars() {
    // Five parked cars per district, including the two new western
    // approaches where the former north-south roads end at the railway.
    for (const [x, z, style, side] of [
      [-324, -64, 3, -1],
      [-324, 5, 5, -1],
      [-312, 18, 1, 1],
      [-324, 50, 0, -1],
      [-312, 71, 4, 1],
      [-259, -64, 3, 1],
      [-271, -7, 5, -1],
      [-259, 18, 1, 1],
      [-365, 18, 0, 1],
      [-365, 64, 4, 1],
      [-206, -64, 3, 1],
      [-218, -7, 5, -1],
      [-206, 18, 1, 1],
      [-218, 18, 0, -1],
      [-206, 4, 4, 1],
    ]) {
      const car = this.create('car', x, 0.74, z, 2, CAR_HEIGHT, 4.45, style)
      car.yaw = side > 0 ? 0 : Math.PI
    }
  }
  expandFleet() {
    for (const [i, x] of streets.entries()) {
      for (const [j, z] of northAvenues.entries()) {
        const side = (i + j) % 2 ? -1 : 1
        const spot = { x: x + side * 6, y: ground(x + side * 6, z + 24) + 0.74, z: z + 24 }
        if (!touchesRoad(spot.x, spot.z, 0, 0, 7) || !clear(this, spot, 2)) continue
        const car = this.create('car', spot.x, spot.y, spot.z, 2, CAR_HEIGHT, 4.45, (i + j) % 7)
        car.yaw = side === 1 ? 0 : Math.PI
      }
    }
    if (![...this.bodies.values()].some(isTank))
      for (const [x, z] of [
        [-312, 3],
        [-153, -227],
        [-218, -166],
      ])
        this.create('tank', x, 1.35, z, 3.5, 2.7, 6)
    for (const route of circuits.keys()) {
      for (let leg = 0; leg < 4; leg++) {
        for (const fraction of [0.26, 0.74]) {
          const car = trafficCar(++this.seq, route, leg, fraction, this.seq % 7)
          this.bodies.set(car.id, car)
        }
      }
    }
  }
  spawnBoss() {
    this.bossReturnsAt = 0
    const boss = marshal(++this.seq)
    this.bodies.set(boss.id, boss)
  }
  populate(displaced: Body[] = []) {
    if (!this.bossReturnsAt && ![...this.bodies.values()].some((b) => b.kind === 'boss')) this.spawnBoss()
    const present = [...this.bodies.values(), ...this.replacements].filter((b) => b.kind === 'npc').length
    const needed = Math.max(displaced.length, pedestrianCount - present)
    for (let i = 0; i < needed; i++) {
      const old = displaced[i]
      const id = old?.id ?? ++this.seq
      const n = pedestrianSpawn(this, id)
      if (!n) {
        this.queueReplacement(old ?? body(id, 'npc', 0, 0, 0, 0.68, 1.74, 0.68))
        continue
      }
      if (old) Object.assign(n, { style: old.style, hp: old.hp })
      this.bodies.set(id, n)
    }
  }
  queueReplacement(piece: Body, queue = this.replacements) {
    if (isVehicle(piece) || piece.kind === 'pad' || (piece.kind === 'npc' && !piece.summonedFor))
      queue.push({ ...piece, holder: 0, hp: 0, until: this.now + RESPAWN })
  }
  save(): Save {
    // Balls are transient. Their cargo must never reload as loose bodies at
    // the same coordinates. Preserve only the city's normal respawn cycle.
    const replacements = this.replacements.map((b) => ({ ...b }))
    const bodies: Body[] = []
    const water: number[] = []
    for (const b of this.bodies.values()) {
      if (
        b.summonedFor ||
        b.kind === 'player' ||
        isNetRocket(b) ||
        b.kind === 'drone' ||
        b.kind === 'robot' ||
        b.kind === 'bomb' ||
        b.kind === 'ball'
      )
        continue
      if (ballHolding(this, b)) {
        this.queueReplacement(b, replacements)
        continue
      }
      bodies.push({ ...b, holder: 0, ride: 0, owner: 0, boosting: false })
    }
    return {
      bodies,
      replacements,
      version: 8,
      drops: this.drops.map((d) => ({ ...d })),
      clouds: this.clouds.slice(),
      marshalDrop: this.marshalDrop,
      thrownTrain: this.thrownTrain,
      bossReturnsAt: this.bossReturnsAt,
      nukeReady: this.nukeReady,
      usedNukeHideouts: this.usedNukeHideouts.slice(),
      pickup: this.nuke && !this.nuke.target ? { ...this.nuke } : undefined,
      seq: this.seq,
      distance: this.distance,
      stationUntil: this.stationUntil,
      derailed: this.derailed,
      removed: [...this.removed],
      covers: this.covers.slice(),
      earth: this.earth.encode(undefined, water),
      water,
      transit: [...this.earth.transit.broken].map(([id, { until, impact }]) =>
        impact ? [id, until, impact] : [id, until],
      ),
      earthRiseAt: this.earthRiseAt,
      volcanoes: structuredClone(this.earth.volcanoes),
      riseStarts: [...this.riseStarts],
    }
  }
  create(kind: Body['kind'], x: number, y: number, z: number, w: number, h: number, d: number, style = 0) {
    const b = body(++this.seq, kind, x, y, z, w, h, d, style)
    this.bodies.set(b.id, b)
    return b
  }
  record(owner: number, field: keyof Totals, amount = 1) {
    const totals = this.stats.get(owner)
    if (totals) totals[field] += amount
  }
  join(name: string, totals = emptyTotals(), style = 0) {
    const spawn = playerSpawn(this),
      p = this.create('player', spawn.x, spawn.y, spawn.z, 0.72, 1.88, 0.72, style)
    p.name = name
    p.immune = 3
    this.stats.set(p.id, totals)
    this.inputs.set(p.id, idle())
    return p.id
  }
  leave(id: number) {
    const p = this.bodies.get(id)
    if (p) release(this, p, false)
    this.bodies.delete(id)
    this.inputs.delete(id)
    this.stats.delete(id)
    this.clearBombs(id, false)
    for (const b of this.bodies.values())
      if ((b.kind === 'drone' || isNetRocket(b)) && (b.owner === id || b.target === id))
        this.bodies.delete(b.id)
    this.queuedFire.delete(id)
    cancelStrike(this, id)
    expirePowers(this)
  }
  input(id: number, i: Input) {
    const old = this.inputs.get(id)
    if (!old) return
    if (i.fire && !old.fire) this.queuedFire.add(id)
    for (const k of ['jump', 'use', 'respawn', 'detonate'] as const) i[k] ||= old[k]
    this.inputs.set(id, i)
  }
  clearBombs(owner: number, detonate: boolean) {
    const bombs = armedBombs(this, owner)
    // Remove the whole group before applying any blast impulses.
    for (const b of bombs) {
      const holder = this.bodies.get(b.holder)
      if (holder) holder.held = 0
      this.bodies.delete(b.id)
    }
    if (detonate)
      for (const b of bombs) {
        followBomb(b, this)
        this.explode(b, 8, owner)
      }
  }
  gunshot(from: Point, impact: Point, rifle: boolean) {
    scareTraffic(this, from, impact)
    this.fx('shot', impact, 1, from, rifle ? 'rifle' : undefined)
  }
  fx(type: Effect['type'], p: Point, scale = 1, from?: Point, sound?: Effect['sound']) {
    this.effects.push({ type, sound, ...position(p), scale, from: from && position(from) })
  }
  npcKilled(npc: Body, owner: number) {
    const source = this.bodies.get(owner)
    this.record(source?.kind === 'train' ? source.owner : owner, 'npcKills')
    if (npc.kind === 'npc' || npc.kind === 'robot') dropPower(this, npc)
  }
  recordDestruction(id: number, owner: number) {
    if (this.destroyed.has(id) || !leveled(id, this.removed)) return
    this.destroyed.add(id)
    this.record(owner, 'buildings')
  }
  resolveSupport() {
    for (const id of this.damaged) {
      collapse(this, id)
      this.recordDestruction(id, this.damageOwners.get(id) ?? 0)
    }
    this.damaged.clear()
    this.damageOwners.clear()
  }
  stopFall(id: number) {
    const tip = this.toppling.get(id)
    if (tip) this.collapsePhysics.remove(tip)
    this.falling.delete(id)
    this.toppling.delete(id)
    this.fallOwners.delete(id)
    this.panelHits.delete(id)
  }
  breakPart(p: Part, cause: 'crush' | 'blast' | 'train' | 'grab' | 'impact' | 'bullet', owner = 0) {
    if (this.removed.has(p.id) || (p.building >= 0 && (cause === 'bullet' || cause === 'impact')))
      return false
    if (p.building >= 0) {
      this.damaged.add(p.building)
      this.damageOwners.set(p.building, owner)
    }
    this.removed.set(p.id, this.now + (p.building >= 0 ? BUILDING_RESET : RESET))
    if (cause !== 'grab' && this.effects.length < 80) this.fx('debris', p, p.kind === 'wall' ? 2 : 1)
    return true
  }
  crush(b: Body, part: Part) {
    if (part.building < 0) return this.breakPart(part, 'impact')
    if (b.kind === 'boss') {
      for (const wall of buildingParts[part.building])
        if (!wall.level && wall.kind === 'wall') this.breakPart(wall, 'crush')
    }
    this.breakPart(part, 'crush', b.owner)
    return true
  }
  // Direct hits from destructive powers also break objects immune to ordinary blasts.
  destroyBody(b: Body, owner: number, cause: 'blast' | 'volcano') {
    if (!this.bodies.has(b.id) || ballHolding(this, b)) return
    if (b.kind === 'train') {
      if (cause === 'volcano' && b.holder) detachHeld(this, b)
      derail(this, b, owner)
    } else if (b.pieces) destroyBall(this, b)
    else if (b.kind === 'bomb' || b.kind === 'pad') {
      const holder = this.bodies.get(b.holder)
      if (holder) holder.held = 0
      this.bodies.delete(b.id)
      this.queueReplacement(b)
      this.fx('debris', b)
    } else {
      this.hurt(b, b.hp, owner, cause)
      if (cause === 'volcano' && (isVehicle(b) || b.kind === 'npc')) {
        if (b.holder) detachHeld(this, b)
        this.bodies.delete(b.id)
        this.queueReplacement(b)
      }
    }
  }
  hurt(
    b: Body,
    amount: number,
    owner: number,
    cause:
      'train' | 'blast' | 'crush' | 'earth' | 'lava' | 'volcano' | 'drown' | 'ball' | 'normal' = 'normal',
    protectedBody = 0,
  ) {
    if (amount <= 0 || b.pieces) return
    const hazard = cause === 'earth' || cause === 'lava' ? cause : undefined
    if (hazard) owner = 0
    if (b.kind === 'block' && parts[b.source]?.building >= 0) {
      if (cause === 'normal') return
      amount = b.hp
    }
    if (b.kind === 'bomb') return
    if (
      b.kind === 'train' ||
      b.hp <= 0 ||
      b.kind === 'pad' ||
      (b.kind === 'player' &&
        !hazard &&
        cause !== 'drown' &&
        cause !== 'ball' &&
        cause !== 'volcano' &&
        (owner === b.id || (cause !== 'train' && b.immune > 0)))
    )
      return
    if (b.kind === 'npc' || b.kind === 'player' || b.kind === 'boss') {
      const attacker = this.bodies.get(owner)
      if (attacker?.kind === 'player' || attacker?.kind === 'boss') alertWitnesses(this, attacker, b)
    }
    b.hp = b.kind === 'npc' ? 0 : b.hp - amount
    if (b.hp > 0) return
    b.hp = 0
    if (b.holder) detachHeld(this, b)
    if (b.kind === 'npc' || b.kind === 'boss' || b.kind === 'robot') this.npcKilled(b, owner)
    if (b.kind === 'robot') {
      this.bodies.delete(b.id)
      this.powers = this.powers.filter((power) => power.robot?.id !== b.id)
      this.fx('blast', b, 12)
      return
    }
    if (b.kind === 'player') {
      b.environmentDeath = hazard
      this.record(b.id, 'deaths')
      const killer = this.bodies.get(owner)
      if (killer?.kind === 'player' && killer !== b) {
        killer.kills++
        this.record(owner, 'kills')
        this.eliminations.push({ killer: owner, victim: b.id, killerName: killer.name, victimName: b.name })
      }
      release(this, b, false)
      b.hook = undefined
      b.grind = undefined
      b.grappleFlight = false
      b.airTime = 0
      if (cause !== 'drown') b.drownAt = 0
      b.netUntil = undefined
      b.ride = b.ladder = 0
      b.until = this.now + 2600
      return
    }
    if (b.kind === 'npc') {
      b.until = this.now + RESPAWN
      b.stun = 0
      return
    }
    if (b.kind === 'boss') {
      this.bodies.delete(b.id)
      this.bossReturnsAt = this.now + 600000
      this.marshalDrop = {
        until: this.now + DROP_LIFETIME,
        x: b.x,
        y: surface(b.x, b.z, this.earth, b.y) + 1,
        z: b.z,
        owner: 0,
        target: 0,
        remaining: 0,
      }
      this.marshalNuke = { ...this.marshalDrop }
      this.fx('blast', b, 6)
      return
    }
    if (isVehicle(b)) {
      b.until = this.now + RESPAWN
      b.boosting = false
      if (b.kind === 'car') b.tires = 15
      for (const p of this.players())
        if (p.ride === b.id) {
          p.ride = 0
          p.y += 1.5
          impulse(p, b.yaw + Math.PI / 2, 7, 7)
        }
      if (cause !== 'crush' && cause !== 'volcano') this.explode(b, 9, owner, 1, protectedBody)
      return
    }
    this.bodies.delete(b.id)
    if (isNetRocket(b)) return
    if (b.kind === 'rocket' && b.style === 1) this.explode(b, TANK_BLAST, owner, 1.6, protectedBody)
    else if (b.kind === 'drone' || b.kind === 'rocket')
      this.explode(b, b.kind === 'drone' ? 6 : 8, owner, 1, protectedBody)
    else this.fx('debris', b)
  }
  breakTransit(hit: TransitHit, owner: number, at: Point = hit) {
    const { transit } = this.earth
    if (transit.missing(hit.id)) return
    const impact = hit.id < stationId ? { x: at.x, z: at.z } : undefined
    transit.broken.set(hit.id, { until: this.now + BUILDING_RESET, owner, impact })
    transit.revision++
    if (hit.id === stationId) this.stationUntil = 0
    if (this.effects.length < 80)
      this.fx('debris', hit, hit.id < 0 ? 2 : 1, undefined, hit.id < 0 ? 'collapse' : undefined)
  }
  dig(at: Point, radius: number, owner: number) {
    this.earth.now = this.now
    const before = terrainHeight(at.x, at.z, this.earth)
    if (!this.earth.dig(at, radius)) return false
    if (at.y + radius >= -0.5)
      for (const hit of this.earth.transit.targets(at.x, at.z, radius + 1))
        if (hit.id >= 0 && undermined(hit.id, this.earth)) this.breakTransit(hit, owner)
    this.record(owner, 'depth', before - terrainHeight(at.x, at.z, this.earth))
    return true
  }
  explode(at: Point, radius: number, owner: number, damage = 1, protectedBody = 0) {
    const source = 'kind' in at ? at.kind : undefined
    if (radius === NUKE_BLAST) {
      // Always include the global flash in the next packet, even in a debris burst.
      this.effects.unshift({ type: 'blast', ...position(at), scale: radius })
      this.clouds.push({
        ...position(at),
        y: ground(at.x, at.z),
        radius,
        height: 19,
        building: -1,
        start: this.now,
      })
      levelBuildings(this, at, owner, radius)
    } else this.fx('blast', at, radius)
    const driver = this.bodies.get(owner)
    const car = driver && this.bodies.get(driver.ride)
    if (source === 'rocket' && car?.kind === 'car' && car.hp && at.y < car.y && dist(car, at) < 4.6) {
      // Preserve forward momentum and protect the jumping car through chain reactions.
      protectedBody = car.id
      impulse(car, facing(at, car), 3, 21)
    }
    if (radius >= 7) this.dig(at, radius * 0.62, owner)
    for (const hit of this.earth.transit.targets(at.x, at.z, radius))
      if (boxDistanceSquared(at, hit) < (radius * 0.91) ** 2) this.breakTransit(hit, owner, at)
    for (const { id } of nearby(at.x, at.z, radius)) {
      const p = parts[id]
      if (dist(at, p) < radius * 0.91) this.breakPart(p, 'blast', owner)
    }
    this.resolveSupport()
    for (const [id, drop] of this.falling) {
      const tip = this.toppling.get(id)
      const pose = panelPose(parts[id], drop, tip)
      const d = dist(at, pose)
      // The pressure wave reaches past the hole and twists the surviving
      // section about the actual impact, even on a glancing hit.
      if (tip && d < radius * 1.6) {
        const strength = (30 * damage * (1 - d / (radius * 1.6))) / Math.max(1, d)
        this.collapsePhysics.impulse(tip, pose, add(pose, at, -1), strength)
      }
      if (d < radius * 0.91) {
        this.stopFall(id)
        if (this.effects.length < 80) this.fx('debris', pose)
      }
    }
    const targets = [...this.bodies.values()].filter(
      (b) => !b.pieces && (!b.holder || (b.kind === 'block' && !ballHolding(this, b))),
    )
    for (const b of targets) {
      if (b.kind === 'train' || b.id === protectedBody || b === at || !this.bodies.has(b.id)) continue
      if (b.kind === 'bomb' && followBomb(b, this)) continue
      const d = b.kind === 'robot' ? Math.sqrt(boxDistanceSquared(at, b)) : dist(at, b)
      if (d >= radius) continue
      const power = 1 - d / radius
      if (source === 'car' && b.kind === 'player') continue
      const jump =
        source === 'rocket' &&
        b.kind === 'player' &&
        b.id === owner &&
        !b.ride &&
        !b.ladder &&
        b.y - at.y > 0.45 &&
        d < 3.2
      if (jump) impulse(b, facing(at, b), power * 4, 17 + 6 * power)
      else impulse(b, facing(at, b), power * 19, power * 12)
      if (b.hp <= 0) continue
      let amount = (isVehicle(b) ? 285 : 145) * power * damage
      if (source === 'drone' && b.kind === 'player') amount = Math.min(amount, 50)
      this.hurt(b, amount, owner, 'blast', protectedBody)
    }
  }
  *players() {
    for (const id of this.inputs.keys()) {
      const p = this.bodies.get(id)
      if (p) yield p
    }
  }
  restore() {
    expirePowers(this)
    // Spread replacement spawn searches across ticks after a large ball expires.
    const next = this.replacements[0]
    if (next && next.until <= this.now) {
      this.replacements.shift()
      this.replace(next)
      if (next.hp) this.bodies.set(next.id, next)
      else this.replacements.push(next)
    }
    if (this.clouds.length)
      this.clouds = this.clouds.filter(
        (c) => this.now - c.start < (c.building < 0 ? NUKE_DUST_MS : COLLAPSE_DUST_MS + 1000),
      )
    if (this.bossReturnsAt && this.bossReturnsAt <= this.now) this.spawnBoss()
    const previous = this.earth.now
    restoreTerrain(this)
    this.earth.now = this.now
    if (this.earth.volcanoes.length) updateVolcanoes(this, previous)
    if (!this.nuke && this.now >= this.nukeReady) this.nuke = hideNuke(this)
    for (const b of this.bodies.values()) {
      if (b.pieces && b.until <= this.now) {
        destroyBall(this, b, 'expired')
        continue
      }
      if (b.kind === 'block') {
        if (parts[b.source]?.building >= 0) {
          if (b.holder || !b.grounded || b.vy || velocity(b) >= 0.01) {
            b.until = 0
            continue
          }
          // Older saves used the building repair deadline for loose panels.
          if (!b.until || b.until > this.now + LOOSE_BLOCK_MS) b.until = this.now + LOOSE_BLOCK_MS
        }
        if (b.until <= this.now) {
          if (b.holder) detachHeld(this, b)
          this.bodies.delete(b.id)
        }
        continue
      }
      if (b.hp > 0 || b.until > this.now) continue
      if (b.kind === 'player') this.respawn(b, 5)
      if (isVehicle(b) || b.kind === 'npc') this.replace(b)
    }
  }
  respawn(p: Body, immune: number) {
    release(this, p, false)
    const spawn = playerSpawn(this, p)
    Object.assign(p, body(p.id, 'player', spawn.x, spawn.y, spawn.z, 0.72, 1.88, 0.72, p.style), {
      name: p.name,
      kills: p.kills,
      immune,
      weapon: p.weapon,
    })
  }
  replace(b: Body) {
    if (b.holder) detachHeld(this, b)
    for (const bomb of this.bodies.values()) if (bomb.kind === 'bomb' && bomb.target === b.id) detach(bomb)
    if (b.kind === 'npc') {
      const next = pedestrianSpawn(this, b.id, b)
      if (next) Object.assign(b, next)
      return
    }
    const attempts = 100
    const start = Math.floor(this.rng() * attempts)
    for (let i = 0; i < attempts; i++) {
      let next: Body
      if (b.kind === 'pad') {
        const spot = randomPadSpot(this.rng)
        if (!spot) continue
        const { x, z } = spot
        next = body(b.id, 'pad', x, ground(x, z) + b.h / 2, z, b.w, b.h, b.d)
      } else if (circuits[b.source]) {
        next = trafficCar(b.id, b.source, (start + i) % 4, 0.1 + this.rng() * 0.8, b.style)
      } else {
        const spot = sidewalks[Math.floor(this.rng() * sidewalks.length)]
        const side = i % 2 ? 1 : -1
        const x = spot.x + side * spot.dz * 4
        const z = spot.z - side * spot.dx * 4
        if (!touchesRoad(x, z, 0, 0, 7)) continue
        const height = b.kind === 'car' ? CAR_HEIGHT : b.h
        next = body(b.id, b.kind, x, ground(x, z) + height / 2, z, b.w, height, b.d, b.style)
        next.yaw = Math.atan2(spot.dx, -spot.dz) + (side > 0 ? Math.PI : 0)
      }
      if (Math.hypot(b.x - next.x, b.z - next.z) < 35 || !clear(this, next, next.d / 2)) continue
      if (b.kind === 'car') resetDriver(b)
      Object.assign(b, next)
      return
    }
  }
  interact(p: Body) {
    if (p.held) {
      release(this, p, false)
      return
    }
    if (p.ride) {
      const b = this.bodies.get(p.ride)!
      Object.assign(p, add(p, forward(b.yaw + Math.PI / 2), b.w / 2 + 1))
      p.ride = 0
      p.vy = 3
      return
    }
    if (p.grind) return
    const rail = grindTarget(p, this.earth.transit)
    if (rail) {
      landGrapple(p, this.now)
      p.grind = rail
      return
    }
    const b = usable(this, p)
    if (b?.kind === 'pad') {
      hold(this, p, b)
      return
    }
    if (b) {
      if (b.kind === 'car') b.target = 0
      p.ride = b.id
      if (b.kind === 'train' && !this.train[0].owner && !this.derailed)
        for (const car of this.train) car.owner = p.id
    }
  }
  player(p: Body, i: Input, dt: number) {
    if (p.netUntil && this.now >= p.netUntil) p.netUntil = undefined
    const ice = powerOn(this, p.id, 'freeze')
    if (i.detonate) {
      i.detonate = false
      const ride = this.bodies.get(p.ride)
      if (p.hp > 0 && !ice && p.netUntil === undefined && !isTank(ride) && !isRocketCar(ride))
        this.clearBombs(p.id, true)
    }
    if (p.hp <= 0) return
    p.immune -= dt
    p.cooldown -= dt
    if (p.grappleReadyAt && this.now >= p.grappleReadyAt) p.grappleReadyAt = 0
    if (ice || p.netUntil !== undefined) {
      restrainedStep(this, p, i, dt, ice)
      return this.checkLava(p)
    }
    const winter = !!powerOn(this, p.id, 'winter')
    p.weapon = i.weapon
    p.yaw = i.yaw
    p.pitch = i.pitch
    if (i.respawn) this.respawn(p, 3)
    if (
      p.hook &&
      (p.weapon !== GRAPPLE ||
        !i.fire ||
        this.queuedFire.has(p.id) ||
        (p.hook.kind === 'edge' && this.removed.has(p.hook.part)))
    )
      releaseGrapple(p)
    if (climb(this, p, i, dt)) {
      landGrapple(p, this.now)
      this.queuedFire.delete(p.id)
      i.use = i.jump = i.respawn = false
      return
    }
    // A jump and a hand press can arrive together. Only a fresh jump exits.
    const jumpOff = p.grind && i.jump
    if (i.use) this.interact(p)
    if (p.held) p.hook = undefined
    const ride = this.bodies.get(p.ride)
    if (isTank(ride)) p.weapon = 2
    if (jumpOff) {
      // Keep the uphill component so the rising track can't catch the jump.
      p.grind = undefined
      p.vy = Math.max(0, p.vy) + 8.8
    }
    if (p.grind) grind(p, dt, this.earth.transit)
    else if (ride) {
      landGrapple(p, this.now)
      if (isVehicle(ride)) {
        if (isRocketCar(ride)) flyCar(ride, i.move, i.strafe, i.brake || i.jump, dt, winter)
        else drive(ride, i.move, i.strafe, i.brake || i.jump, dt, winter)
        ride.owner = p.id
      }
      followRide(p, ride)
      if (ride.kind === 'train') bounceOntoRoof(p, ride, this.now)
      if (ride.kind === 'train' && i.jump) {
        p.ride = 0
        p.vy = 10
        impulse(p, i.yaw, 7, 10)
      }
    } else {
      const swimming = !p.hook && swim(p, i, this.earth, dt)
      if (swimming) landGrapple(p, this.now)
      else if (p.grappleFlight) moveGrapple(p, i, dt)
      else {
        const dir = forward(i.yaw),
          spd = (MOVE_SCALE * (i.sprint ? 11 : 7)) / Math.max(1, Math.hypot(i.move, i.strafe))
        const grip = !p.grounded ? 0.075 : !winter ? 0.48 : i.move || i.strafe ? 0.045 : 0.005
        p.vx = mix(p.vx, (dir.x * i.move - dir.z * i.strafe) * spd, grip)
        p.vz = mix(p.vz, (dir.z * i.move + dir.x * i.strafe) * spd, grip)
      }
      if (!swimming && i.jump && p.grounded && !p.hook) p.vy = 8.8
      const wasGrounded = p.grounded
      const bounced = integrate(p, this, dt, () => false)
      if (bounced) this.fx('bounce', p)
      if (p.grappleFlight) finishGrappleStep(p, this.now, wasGrounded, bounced, dt)
    }
    this.checkLava(p)
    if (p.hp) updateWeapon(this, p, i, dt)
    i.use = i.jump = i.respawn = false
  }
  private checkLava(p: Body) {
    if (p.hp && touchesLava(p)) this.hurt(p, p.hp, 0, 'lava')
  }
  step(dt = STEP, now = this.now + dt * 1000) {
    this.now = now
    for (const p of this.players()) this.checkLava(p)
    this.restore()
    const starts = grindStarts(this)
    moveTrain(this, dt)
    this.resolveSupport()
    dropPanels(this, dt)
    for (const p of this.players()) this.player(p, this.inputs.get(p.id)!, dt)
    this.resolveSupport()
    updateNuke(this)
    updatePowers(this, dt)
    const driven = new Set([...this.players()].map((p) => p.ride))
    // Build once after pickups. Every vehicle, walker and ball would otherwise
    // scan every piece of cargo on each physics substep. Keep live references
    // so a pickup by one ball immediately excludes it from the next.
    const contacts: Body[] = []
    for (const b of this.bodies.values()) if (!ballHolding(this, b)) contacts.push(b)
    const cars: Body[] = []
    for (const b of this.bodies.values()) {
      if (b.holder || b.kind === 'train' || b.kind === 'player') continue
      if (b.kind === 'bomb' || b.kind === 'ball' || b.kind === 'robot') continue
      if (b.kind === 'drone') {
        flyDrone(this, b, dt)
        continue
      }
      if (isNetRocket(b)) continue
      if (b.kind === 'rocket') {
        const slices = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy, b.vz) * dt) / 0.25))
        // Falling panels have left the static index. Sweep once per rocket,
        // then let the usual substeps resolve any nearer obstruction first.
        let impact = Infinity
        if (this.falling.size) {
          const end = { ...b, x: b.x + b.vx * dt, y: b.y + b.vy * dt, z: b.z + b.vz * dt }
          for (const [id, drop] of this.falling) {
            const tip = this.toppling.get(id)
            const pose = panelPose(parts[id], drop, tip)
            const start = tip ? panelPose(parts[id], drop, this.collapsePhysics.previous(tip)) : pose
            impact = Math.min(impact, strikeTime(b, end, start, pose))
          }
        }
        for (let slice = 0; slice < slices; slice++) {
          b.x += (b.vx * dt) / slices
          b.y += (b.vy * dt) / slices
          b.z += (b.vz * dt) / slices
          if (
            b.until < now ||
            (slice + 1) / slices >= impact ||
            b.y - b.h / 2 <= surface(b.x, b.z, this.earth, b.y + b.h / 2) ||
            [...this.rising.values()].some((box) => overlap(b, box)) ||
            [...this.earth.transit.targets(b.x, b.z, 1)].some((hit) => overlap(b, hit)) ||
            nearScenery(b.x, b.z, 1, this.earth).some((wall) => overlap(b, wall)) ||
            [...nearby(b.x, b.z, 1)].some((p) => !this.removed.has(p.id) && overlap(b, p)) ||
            [...this.bodies.values()].some(
              (v) =>
                v.id !== b.owner &&
                v !== b &&
                v.id !== this.bodies.get(b.owner)?.ride &&
                !ballHolding(this, v) &&
                (v.pieces ? touchesSphere(v, b) : overlap(b, hitbox(v))),
            )
          ) {
            this.hurt(b, 999, b.owner)
            break
          }
        }
        continue
      }
      if (isVehicle(b)) {
        cars.push(b)
        if (!driven.has(b.id)) {
          b.boosting = false
          if (b.target && circuits[b.source]) cruise(b, this, dt, contacts)
          else drive(b, 0, 0, false, dt)
        }
      }
      if (b.kind === 'boss') hunt(this, b, dt)
      if (b.kind === 'npc') walk(b, dt, this)
      if ((b.kind === 'block' || b.kind === 'npc') && b.owner && velocity(b) > 9) {
        for (const v of this.bodies.values()) {
          if (
            v.id === b.owner ||
            v === b ||
            v.ride ||
            v.holder ||
            !v.hp ||
            !['car', 'tank', 'boss', 'robot', 'npc', 'player'].includes(v.kind)
          )
            continue
          if (!overlap(hitbox(v), b)) continue
          const speed = velocity(b)
          if (b.kind === 'npc') this.hurt(b, speed, b.owner)
          this.hurt(v, speed * 3, b.owner)
          impulse(v, Math.atan2(b.vx, -b.vz), speed * 0.58, 6)
          b.vx *= -0.23
          b.vz *= -0.23
          this.fx('hit', v)
          break
        }
      }
      if (
        b.grounded &&
        velocity(b) < 0.01 &&
        !b.vy &&
        !this.earth.columns.size &&
        !this.earth.transit.broken.size &&
        b.kind !== 'npc' &&
        b.y < 1
      )
        continue
      // A loose building block can fall straight down with no horizontal
      // speed or thrower. Sweep its lower face once across each player's head.
      const fallingBlock = b.kind === 'block' && parts[b.source]?.building >= 0 && b.vy < -4
      const before = fallingBlock ? { ...position(b), w: b.w, h: b.h, d: b.d } : undefined
      const fallSpeed = -b.vy
      const hardLanding = b.kind === 'npc' && b.hp > 0 && !!b.owner && (b.vy < -8 || velocity(b) > 9)
      if (
        integrate(
          b,
          this,
          dt,
          (id, speed) => {
            if (b.kind === 'npc' && speed > 9) this.hurt(b, speed, b.owner)
            if (b.hp && id >= 0 && speed > 0.01 && (isTank(b) || b.kind === 'boss'))
              return this.crush(b, parts[id])
            if (speed > 9 && (isVehicle(b) || b.kind === 'block')) {
              if (isVehicle(b)) {
                this.fx('crash', b, 1, undefined, speed > 18 ? 'crash_heavy' : undefined)
                this.hurt(b, speed * 1.55, b.owner)
              }
              if (speed > 13 && id >= 0 && this.breakPart(parts[id], 'impact')) {
                b.vx *= 0.81
                b.vz *= 0.81
                return true
              }
            }
            return false
          },
          contacts,
        )
      )
        this.fx('bounce', b)
      if (before) {
        for (const p of this.players()) {
          if (!p.hp || p.ride || before.y - b.h / 2 < p.y + p.h / 2 || strikeTime(before, b, p) > 1) continue
          this.hurt(p, fallSpeed * 4, p.id === b.owner ? 0 : b.owner)
        }
      }
      if (hardLanding && b.grounded) this.hurt(b, 100, b.owner)
    }
    this.resolveSupport()
    for (const a of cars)
      for (const b of contacts) {
        if (
          a.holder ||
          b.holder ||
          b.ride ||
          b.grind ||
          a === b ||
          Math.abs(a.x - b.x) > (b.kind === 'robot' ? b.w / 2 + 3 : 6) ||
          (b.kind === 'player' && restrained(this, b)) ||
          !['car', 'tank', 'boss', 'robot', 'npc', 'player'].includes(b.kind) ||
          (isVehicle(b) && b.id < a.id)
        )
          continue
        const shape = hitbox(a),
          other = hitbox(b)
        if (!overlap(shape, other) || crushed(a) || crushed(b)) continue
        // Resolve either insertion order before applying ordinary vehicle impulses.
        const tank = isTank(a) ? a : isTank(b) ? b : undefined
        const car = tank === a ? b : a
        if (tank?.hp && car.kind === 'car') {
          this.hurt(car, car.hp, tank.owner, 'crush')
          car.h = 0.32
          car.y = surface(car.x, car.z, this.earth, car.y) + car.h / 2
          car.vx = car.vy = car.vz = car.spin = car.roll = 0
          this.fx('crash', car, 1, undefined, 'crash_heavy')
          continue
        }
        if (
          !isVehicle(b) &&
          b.kind !== 'boss' &&
          b.kind !== 'robot' &&
          b.y > a.y + a.h * 0.5 + 0.43 &&
          b.vy <= 0
        ) {
          b.y = a.y + a.h * 0.5 + b.h * 0.5
          b.grounded = true
          landGrapple(b, this.now)
          b.vy = 0
          continue
        }
        const dx = (shape.w + other.w) / 2 - Math.abs(b.x - a.x)
        const dz = (shape.d + other.d) / 2 - Math.abs(b.z - a.z)
        const nx = dx < dz ? Math.sign(b.x - a.x) : 0
        const nz = dx < dz ? 0 : Math.sign(b.z - a.z)
        const yaw = Math.atan2(nx, -nz)
        const toward = a.vx * nx + a.vz * nz
        const speed = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
        if (b.kind === 'robot') {
          if (speed > 6) this.hurt(b, speed * 6, a.owner)
          a.x -= nx * Math.min(dx, dz)
          a.z -= nz * Math.min(dx, dz)
          a.vx -= nx * Math.max(0, toward)
          a.vz -= nz * Math.max(0, toward)
          continue
        }
        const mass = isVehicle(b) ? 1 : 0.065
        const j = (Math.max(speed, 0) * 1.43) / (1 + mass)
        b.vx += nx * j
        b.vz += nz * j
        a.vx -= nx * j * mass
        a.vz -= nz * j * mass
        b.x += nx * 0.2
        b.z += nz * 0.2
        a.x -= nx * 0.2 * mass
        a.z -= nz * 0.2 * mass
        const impact = b.kind === 'player' ? (toward >= 12 && speed > 0 ? toward : 0) : speed
        if (impact > 6) {
          const carCollision = a.kind === 'car' && b.kind === 'car'
          if (!carCollision) this.hurt(b, impact * (mass === 1 ? 2.4 : 6), a.owner)
          if (mass === 1) {
            this.fx('crash', a, 1, void 0, speed > 18 ? 'crash_heavy' : void 0)
            a.spin += Math.sin(yaw - a.yaw) * speed * 0.22
            b.spin -= Math.sin(yaw - b.yaw) * speed * 0.22
            if (!carCollision) this.hurt(a, speed * 2.4, b.owner)
          } else b.vy = impact * 0.47
        }
      }
    if (starts) resolveGrinds(this, starts, dt)
    const balls = contacts.filter((b) => b.pieces?.length)
    if (balls.length) rollBalls(this, balls, dt, contacts)
    this.resolveSupport()
    // Resolve mounts after all hosts have moved, even for a later-joining player.
    for (const b of this.bodies.values()) {
      if (b.kind === 'bomb' && !b.holder && integrate(b, this, dt, () => false)) this.fx('bounce', b)
    }
    // Contacts, train pushes, dismounts and gravity-gun targets can all bypass integration.
    for (const b of this.bodies.values()) contain(b)
    // A fast car can travel several metres between input and the end of a tick.
    for (const p of this.players()) {
      const ride = this.bodies.get(p.ride)
      if (isVehicle(ride)) followRide(p, ride)
      p.airTime = airborne(this, p) ? p.airTime + dt : 0
      this.checkLava(p)
      // Check the mouth after vehicle motion, restraints and collisions.
      // Only uninterrupted submersion counts against the breath limit.
      if (!p.hp) continue
      if (underwater(this.earth, { x: p.x, y: p.y + 0.6, z: p.z })) {
        p.drownAt ||= this.now + BREATH_MS
        if (this.now >= p.drownAt) this.hurt(p, p.hp, 0, 'drown')
      } else p.drownAt = 0
    }
    // Home on the final rider position and inherit the vehicle's post-contact velocity.
    for (const b of this.bodies.values()) if (isNetRocket(b)) flyNet(this, b, dt)
  }
}
function followRide(p: Body, ride: Body) {
  p.x = ride.x
  p.z = ride.z
  p.y = ride.y + ride.h / 2 + (isVehicle(ride) ? -0.35 : p.h / 2)
  p.vx = ride.vx
  p.vy = ride.vy
  p.vz = ride.vz
}
export function usable(s: SceneState, p: Body) {
  let nearest: Body | undefined,
    best = 6.4
  for (const b of s.bodies.values()) {
    if (b.hp <= 0 || b.holder || !['pad', 'car', 'tank', 'train'].includes(b.kind)) continue
    // Keep the street and the platform separate even directly above a carriage.
    if (
      b.kind === 'train' &&
      (Math.abs(p.y - b.y) > 6 || (s.earth.transit.stationOpen && onStairs(p.x, p.z)))
    )
      continue
    const d = dist(p, b) - (b.kind === 'train' ? 5 : 0)
    if (d < best && !(isVehicle(b) && [...s.bodies.values()].some((v) => v.ride === b.id))) {
      best = d
      nearest = b
    }
  }
  return nearest
}
