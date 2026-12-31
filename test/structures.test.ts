import test from 'node:test'
import assert from 'node:assert/strict'
import { contextPrompt } from '../src/ui/context.ts'
import { predictFalls } from '../src/client/falling.ts'
import { dist } from '../src/shared/math.ts'
import { Simulation } from '../src/shared/simulation.ts'
import { fallingHit, panelPose } from '../src/shared/fall.ts'
import { CLIMB_SPEED, dropPanels, ladderNear, unsupported } from '../src/shared/structures.ts'
import { buildingParts, buildings, ground, ladders, parts, storey } from '../src/shared/map.ts'
import { BUILDING_RESET, RESET, STEP, skinTones, type SceneState } from '../src/shared/state.ts'
import { focus, shoot, hold, release } from '../src/shared/weapons.ts'
import { Encoder, decode, layout } from '../src/shared/wire.ts'
import { moveTrain } from '../src/shared/train.ts'

function city() {
  const s = new Simulation(5000),
    p = s.bodies.get(s.join('me'))!,
    input = s.inputs.get(p.id)!
  // These fixtures exercise specific geometry on Ocean Drive.
  Object.assign(p, { x: 1.6, y: 0.94, z: 12 })
  const view: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  const encoder = new Encoder()
  function sync(full = false) {
    decode(view, encoder.snapshot(s, full))
  }
  return { s, p, input, view, sync }
}

test('each entrance, flight and exterior ladder can be used in both directions', () => {
  const { s, p, input, view, sync } = city()
  function walk(x: number, z: number, feet: number, yaw: number, ticks: number) {
    Object.assign(p, { x, z, y: feet + p.h / 2, vx: 0, vy: 0, vz: 0, grounded: true, ladder: 0 })
    input.move = 1
    input.yaw = yaw
    for (let j = 0; j < ticks; j++) s.player(p, input, STEP)
  }
  sync(true)
  for (const [id, b] of buildings.entries()) {
    assert.deepEqual(unsupported(id, s.removed), [])
    const flights = buildingParts[id].filter((v) => v.kind === 'stairs')
    assert.equal(flights.length, b.floors)
    for (const stair of flights) {
      const h = stair.level * storey
      walk(stair.x - 4.5, stair.z, h, Math.PI / 2, 35)
      assert.ok(p.x > stair.x + 4 && Math.abs(p.y - p.h / 2 - h - stair.h) < 0.02, 'up ' + id)
      walk(stair.x + 4.5, stair.z, h + stair.h, -Math.PI / 2, 54)
      assert.ok(p.x < stair.x - 4 && Math.abs(p.y - p.h / 2 - h) < 0.1, 'down ' + id)
    }
    const door = buildingParts[id].find((q) => q.kind === 'entry')!
    const side = b.z > 90 ? -1 : 1
    walk(door.x, door.z + 1.25 * side, 0, side === 1 ? 0 : Math.PI, 12)
    assert.ok((p.z - door.z) * side < -0.5, 'entry ' + id)
    walk(door.x, door.z - 1.25 * side, 0, side === 1 ? Math.PI : 0, 12)
    assert.ok((p.z - door.z) * side > 0.5, 'exit ' + id)
    const l = ladders[id]
    assert.equal(l.anchors.length, b.floors)
    walk(l.x, l.z, 0, 0, 0)
    for (const move of [1, -1]) {
      assert.equal(ladderNear(s, p), id + 1)
      assert.equal(contextPrompt(s, p).prompt, 'Climb ladder')
      input.use = true
      input.move = move
      s.player(p, input, STEP)
      sync()
      assert.equal(view.bodies.get(p.id)!.ladder, id + 1)
      assert.equal(contextPrompt(view, view.bodies.get(p.id)!).prompt, '')
      for (let n = 0; n < Math.ceil(l.top / (STEP * CLIMB_SPEED)); n++) s.player(p, input, STEP)
      assert.equal(p.ladder, 0)
      assert.ok(move > 0 ? p.x < l.x - 1 && p.y > l.top + 0.89 : p.x > l.x && p.y < 1, 'ladder ' + id)
    }
  }
})

test('removing support brings down the entire span and replicates motion through landing', () => {
  const { s, p, view, sync } = city()
  const parts = buildingParts[0]
  const groundWalls = parts.filter((q) => q.kind === 'wall' && !q.level)
  const roof = parts.find((q) => q.kind === 'roof')!
  Object.assign(p, { x: buildings[0].x, z: buildings[0].z, immune: 0 })
  sync(true)
  for (const q of groundWalls) s.breakPart(q, 'blast')
  s.resolveSupport()
  assert.equal(s.toppling.size, 0)
  for (const q of parts) {
    if (q.kind === 'floor' && !q.level) assert.ok(!s.removed.has(q.id))
    else if (!groundWalls.includes(q)) assert.ok(s.falling.has(q.id), q.kind + ' ' + q.id)
  }
  sync()
  assert.equal(view.falling?.get(roof.id), 0)
  assert.ok(view.removed.has(roof.id))
  for (let i = 0; i < 10; i++) s.step()
  sync()
  assert.ok(view.falling!.get(roof.id)! > 1)
  for (let i = 0; i < 60; i++) s.step()
  sync()
  assert.equal(view.falling!.size, 0)
  assert.ok(p.hp < 100)
  assert.ok(s.removed.has(roof.id))
  s.now += RESET
  s.restore()
  assert.ok(!parts.some((q) => s.removed.has(q.id)))
})

test('a single collapsing panel sounds and damages the player who removed its support', () => {
  const { s, p } = city()
  const roof = buildingParts[0].find((q) => q.kind === 'roof')!
  Object.assign(p, { x: roof.x, z: roof.z, y: 0.94, immune: 0 })
  for (const q of buildingParts[0]) if (q !== roof) s.breakPart(q, 'grab', p.id)
  s.resolveSupport()
  assert.equal(s.falling.size, 1)
  const packet = new Encoder().snapshot(s, true)
  assert.equal(packet.effects.filter((e) => e.sound === 'collapse').length, 1)
  for (let i = 0; i < 45; i++) dropPanels(s, STEP)
  assert.ok(p.hp < 100)
  assert.equal(p.kills, 0)
  assert.equal(s.panelHits.size, 0)
  assert.ok(s.effects.some((e) => e.sound === 'collapse' && e.y === 0))
})

test('a loose building segment falling vertically hurts the player underneath it', () => {
  const { s, p } = city()
  const roof = buildingParts[0].find((q) => q.kind === 'roof')!
  Object.assign(p, { x: 0, z: 40, immune: 0 })
  const block = s.create('block', p.x, 3, p.z, roof.w, roof.h, roof.d)
  block.source = roof.id
  block.vy = -16
  s.step()
  s.step()
  assert.ok(p.hp > 0 && p.hp < 100)
  const hp = p.hp
  s.step()
  assert.equal(p.hp, hp)
})

test('losing one face shears the loaded edge and leaves the opposite side standing', () => {
  const id = 41
  for (const side of [0, 1, 2, 3]) {
    const { s } = city()
    const walls = buildingParts[id].filter((q) => q.kind === 'wall' && q.side === side && !q.level)
    s.breakPart(walls[0], 'grab')
    s.resolveSupport()
    assert.equal(s.falling.size, 0)
    for (const q of walls.slice(1)) s.breakPart(q, 'grab')
    s.resolveSupport()
    const roof = buildingParts[id].find((q) => q.kind === 'roof' && s.falling.has(q.id))!
    const tip = s.toppling.get(roof.id)!
    const upper = buildingParts[id].filter((q) => q.level && q.kind === 'wall')
    assert.ok(upper.filter((q) => q.side === side).every((q) => s.toppling.has(q.id)))
    assert.ok(upper.filter((q) => q.side === (side + 2) % 4).every((q) => !s.removed.has(q.id)))
    assert.ok(buildingParts[id].some((q) => q.kind === 'roof' && !s.removed.has(q.id)))
    assert.deepEqual(unsupported(id, s.removed), [])
    assert.equal(s.clouds.length, 0)
    for (let i = 0; i < 45; i++) dropPanels(s, STEP)
    assert.ok(s.falling.has(roof.id))
    const pose = panelPose(roof, s.falling.get(roof.id)!, tip)
    const toward = [pose.z - roof.z, pose.x - roof.x, roof.z - pose.z, roof.x - pose.x]
    assert.ok(toward[side] > 4 && tip.motion!.rotation.w < 1)
  }
})

test('the same number of lost supports can cause a vertical collapse, a mixed fall or a topple', () => {
  const id = 41
  const b = buildings[id]
  const panels = buildingParts[id]
  const roof = panels.filter((p) => p.kind === 'roof')
  const walls = panels.filter((p) => p.kind === 'wall' && !p.level)
  function measure(cut: (p: (typeof walls)[number]) => boolean) {
    const { s } = city()
    s.bodies.clear()
    const missing = walls.filter(cut)
    assert.equal(missing.length, 11)
    for (const p of missing) s.breakPart(p, 'grab')
    s.resolveSupport()
    assert.ok(roof.every((q) => s.toppling.has(q.id)))
    for (let i = 0; i < 45; i++) dropPanels(s, STEP)
    const drift = roof.map((p) => {
      const q = panelPose(p, s.falling.get(p.id)!, s.toppling.get(p.id))
      assert.ok(q.y < p.y - 8)
      return Math.hypot(q.x - p.x, q.z - p.z)
    })
    return { min: Math.min(...drift), max: Math.max(...drift) }
  }
  const balanced = measure((p) => p.side === 0 || p.side === 2)
  const leaning = measure(
    (p) =>
      p.side === 0 || (p.side === 2 && Math.abs(p.x - b.x) < 8) || (p.side === 1 && Math.abs(p.z - b.z) < 4),
  )
  const undercut = measure((p) => p.z > b.z)
  assert.ok(balanced.max < 2)
  assert.ok(leaning.min < 6 && leaning.max > leaning.min + 3)
  assert.ok(undercut.min > 20)
})

test('separate corner blasts shed local bays, then the remaining core drops inside the footprint', () => {
  const { s, p, view, sync } = city()
  s.bodies.clear()
  const b = buildings[41],
    panels = buildingParts[41]
  const roof = panels.filter((q) => q.kind === 'roof')
  for (const [x, z] of [
    [1, 1],
    [-1, -1],
    [-1, 1],
    [1, -1],
  ]) {
    const intact = roof.filter((q) => !s.removed.has(q.id))
    s.explode({ x: b.x + (x * b.w) / 2, y: b.base + 1.8, z: b.z + (z * b.d) / 2 }, 8, p.id)
    const standing = roof.filter((q) => !s.removed.has(q.id))
    assert.ok(standing.length < intact.length)
    if (!standing.length) {
      assert.ok(x === 1 && z === -1)
      for (let i = 0; i < 40; i++) dropPanels(s, STEP)
      for (const q of intact) {
        assert.equal(s.fallOwners.get(q.id), p.id)
        const pose = panelPose(q, s.falling.get(q.id)!, s.toppling.get(q.id))
        assert.ok(Math.abs(pose.x - b.x) < b.w / 2 + 2 && Math.abs(pose.z - b.z) < b.d / 2 + 2)
      }
      break
    }
    assert.ok(standing.length > roof.length / 2)
    assert.ok(standing.every((q) => !s.falling.has(q.id)))
    sync(true)
    assert.ok(standing.every((q) => !view.removed.has(q.id)))
    const resumed = new Simulation(s.now, s.save())
    assert.ok(panels.every((q) => resumed.removed.get(q.id) === s.removed.get(q.id)))
    for (let i = 0; i < 30; i++) {
      s.now += STEP * 1000
      dropPanels(s, STEP)
      s.resolveSupport()
    }
  }
  assert.ok(roof.every((q) => s.removed.has(q.id)))
})

test('an intact deck can arrest a roof, but several falling floors can punch through it', () => {
  const id = 41
  for (const level of [4, buildings[id].floors - 1]) {
    const { s, p } = city()
    s.bodies.clear()
    const panels = buildingParts[id]
    for (const q of panels) if (q.level === level && q.kind === 'wall') s.breakPart(q, 'grab', p.id)
    s.resolveSupport()
    const deck = panels.filter((q) => q.level === level && q.kind === 'floor')
    assert.ok(deck.every((q) => !s.removed.has(q.id)))
    let cascade = false
    for (let i = 0; i < 160 && s.falling.size; i++) {
      s.now += STEP * 1000
      dropPanels(s, STEP)
      s.resolveSupport()
      cascade ||= panels.some((q) => q.level < level && s.fallOwners.get(q.id) === p.id)
    }
    assert.equal(
      deck.some((q) => s.removed.has(q.id)),
      level === 4,
    )
    assert.equal(cascade, level === 4)
    assert.equal(s.falling.size, 0)
  }
})

test('reinforced corners bridge the loss of two supports', () => {
  for (const id of [0, 6, 8, 24, 41, 48, 50]) {
    const b = buildings[id]
    const panels = buildingParts[id]
    const roof = panels.find((p) => p.kind === 'roof')!
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const s = new Simulation(5000)
        const corner = panels.filter(
          (p) =>
            p.kind === 'wall' &&
            !p.level &&
            x * (p.x - b.x) + p.w / 2 >= b.w / 2 &&
            z * (p.z - b.z) + p.d / 2 >= b.d / 2,
        )
        assert.equal(corner.length, 2)
        s.breakPart(corner[0], 'grab')
        s.resolveSupport()
        assert.equal(s.falling.size, 0)
        s.breakPart(corner[1], 'grab')
        s.resolveSupport()
        assert.ok(!s.removed.has(roof.id))
        assert.equal(s.toppling.size, 0)
      }
  }
})

test('the same straight opening carries a few floors but fails under the full tower load', () => {
  const id = 6
  const panels = buildingParts[id]
  const roof = panels.find(
    (p) => p.kind === 'roof' && Math.abs(p.x - buildings[id].x) < 4 && p.z < buildings[id].z - 9,
  )!
  for (const level of [0, buildings[id].floors - 2]) {
    const { s } = city()
    for (const p of panels)
      if (p.kind === 'wall' && p.level === level && p.side === 2 && Math.abs(p.x - buildings[id].x) < 8)
        s.breakPart(p, 'grab')
    s.resolveSupport()
    if (level) assert.equal(s.falling.size, 0)
    else assert.ok(s.toppling.get(roof.id)!.z < 0)
  }
})

function fallingTower(now = 5000) {
  const room = city()
  const { s, p, input } = room
  s.now = now
  s.bodies.clear()
  s.bodies.set(p.id, p)
  const b = buildings[41]
  Object.assign(p, { x: b.x, y: 24, z: b.z + 32 })
  Object.assign(input, { yaw: 0, pitch: 0, weapon: 1 })
  for (const q of buildingParts[41])
    if (q.kind === 'wall' && !q.level && q.side === 0) s.breakPart(q, 'blast', p.id)
  s.resolveSupport()
  for (let i = 0; i < 30; i++) dropPanels(s, STEP)
  return room
}

test('loose slab hit tests follow the tipped surface and leave the space above it clear', () => {
  const { view } = city()
  const q = buildingParts[0].find(
    (p) => p.kind === 'roof' && p.w === 4 && Math.abs(Math.sin(p.id * 19)) > 0.8,
  )!
  view.falling = new Map([[q.id, 8]])
  const pose = panelPose(q, 8)
  const eye = { x: q.x + Math.cos(pose.angle), y: pose.y + Math.sin(pose.angle), z: q.z + 5 }
  const aim = { x: 0, y: 0, z: -1 }
  assert.equal(fallingHit(view, eye, aim, 10)?.part.id, q.id)
  eye.y = pose.y
  assert.equal(fallingHit(view, eye, aim, 10), undefined)
})

test('a vertical tower collapse breaks into sections even when no supports remain', () => {
  const { s, view, sync } = city()
  s.bodies.clear()
  for (const q of buildingParts[8]) if (!q.level && q.kind === 'wall') s.breakPart(q, 'blast')
  s.resolveSupport()
  const roof = buildingParts[8].filter((p) => p.kind === 'roof')
  const tips = new Set(roof.map((p) => s.toppling.get(p.id)))
  assert.ok(tips.size > 1)
  for (const tip of tips) assert.ok(tip?.motion && !tip.x && !tip.z)
  for (let i = 0; i < 30; i++) dropPanels(s, STEP)
  sync(true)
  assert.ok(roof.every((p) => view.toppling?.has(p.id)))
  for (let i = 0; i < 90; i++) dropPanels(s, STEP)
  sync()
  assert.equal(view.falling!.size, 0)
  assert.equal(s.toppling.size, 0)
  assert.equal(s.fallOwners.size, 0)
})

test('the rifle shoots through a moving facade one panel at a time and the hole replicates', () => {
  const { s, p, input, sync, view } = fallingTower()
  const { part, point } = focus(s, p, input)
  assert.ok(part && s.falling.has(part.id) && point.z > part.z + 5)
  const blocker = s.create('block', point.x, point.y, point.z + 4, 2, 2, 2)
  assert.equal(focus(s, p, input).object, blocker)
  s.bodies.delete(blocker.id)
  const tip = s.toppling.get(part.id)!
  const spin = tip.motion!.spin
  const repair = s.removed.get(part.id)
  sync(true)
  const count = s.falling.size
  shoot(s, p, input)
  assert.equal(s.falling.size, count - 1)
  assert.ok(!s.falling.has(part.id) && !s.fallOwners.has(part.id))
  assert.equal(s.removed.get(part.id), repair)
  assert.notDeepEqual(tip.motion!.spin, spin)
  assert.ok(s.effects.some((e) => e.type === 'debris' && dist(e, point) < 0.01))
  assert.ok(focus(s, p, input).point.z < point.z)
  assert.ok(view.falling!.has(part.id))
  sync()
  assert.ok(!view.falling!.has(part.id) && !view.toppling!.has(part.id) && view.removed.has(part.id))
})

test('the gravity gun catches an airborne panel at its current position without duplicating it', () => {
  const { s, p, input } = fallingTower()
  p.weapon = input.weapon = 4
  const part = focus(s, p, input, 28).part!
  const pose = panelPose(part, s.falling.get(part.id)!, s.toppling.get(part.id))
  shoot(s, p, input)
  const block = s.bodies.get(p.held)!
  assert.equal(block.source, part.id)
  assert.ok(dist(block, pose) < 0.001 && dist(block, part) > 5)
  assert.ok(!s.falling.has(part.id) && !s.toppling.has(part.id) && s.removed.has(part.id))
})

test('a midair blast removes a cluster and deflects the surviving section', () => {
  const { s, p, input } = fallingTower()
  const { part, point } = focus(s, p, input)
  const tip = s.toppling.get(part!.id)!
  const { velocity, spin } = tip.motion!
  const count = s.falling.size
  s.explode(point, 8, p.id)
  assert.ok(!s.falling.has(part!.id) && count - s.falling.size > 5)
  assert.ok([...s.toppling.values()].includes(tip))
  assert.ok(dist(tip.motion!.velocity, velocity) > 1 && dist(tip.motion!.spin, spin) > 0.1)
})

test('sections rotate independently and clients predict their motion from one snapshot per section', () => {
  const { s, view } = fallingTower()
  const packet = new Encoder().snapshot(s, true)
  const tips = new Set(s.toppling.values())
  assert.ok(tips.size > 4 && tips.size < 40)
  assert.equal(packet.toppling?.length, tips.size)
  assert.ok(new Set([...tips].map((t) => t.motion!.rotation.w)).size > 4)
  const roof = buildingParts[41].find((q) => q.kind === 'roof' && s.toppling.has(q.id))!
  const pose = (state: SceneState) =>
    panelPose(roof, state.falling!.get(roof.id)!, state.toppling!.get(roof.id))
  decode(view, JSON.parse(JSON.stringify(packet)))
  assert.ok(dist(pose(view), pose(s)) < 0.01)
  const predicted: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  predictFalls(predicted, view, STEP)
  assert.ok(dist(pose(predicted), pose(view)) > 0.5)
  dropPanels(s, STEP)
  assert.ok(dist(pose(predicted), pose(s)) < 0.05)
  assert.ok(dist(pose(view), pose(fallingTower(15000).s)) > 0.1)
})

test('a Palm Heights corner falls independently, takes hits in flight and leaves the other corner intact', () => {
  const id = 6
  const b = buildings[id]
  const panels = buildingParts[id]
  const wall = panels.find(
    (p) => p.kind === 'wall' && p.level === b.floors - 1 && p.side === 0 && p.x > b.x + 8,
  )!
  const { s, view } = city()
  s.bodies.clear()
  function fire(x: number, y: number, z: number) {
    const rocket = s.create('rocket', x, y, z, 0.22, 0.22, 0.22)
    rocket.vz = -53
    rocket.until = s.now + 3200
    s.step()
    assert.ok(!s.bodies.has(rocket.id))
    assert.ok(s.effects.some((e) => e.type === 'blast' && Math.abs(e.y - y) < 0.1))
  }
  function advance(ticks: number) {
    for (let i = 0; i < ticks; i++) {
      s.now += STEP * 1000
      dropPanels(s, STEP)
      s.resolveSupport()
    }
  }
  const encoder = new Encoder()
  function receive(full: boolean) {
    const packet = JSON.parse(JSON.stringify(encoder.snapshot(s, full)))
    if (full) assert.equal(packet.layout, layout)
    decode(view, packet)
    assert.ok(view.removed.has(wall.id))
    assert.ok(
      panels.filter((p) => p.level && p.x < b.x - 6 && p.z < b.z - 6).every((p) => !view.removed.has(p.id)),
    )
  }
  fire(b.x + b.w / 2 - 0.55, 1.8, b.z + b.d / 2 + 1)
  for (const panel of panels)
    if (
      panel.kind === 'wall' &&
      !panel.level &&
      (panel.side === 0 || panel.side === 1) &&
      panel.x > b.x &&
      panel.z > b.z
    )
      s.breakPart(panel, 'blast')
  s.resolveSupport()
  advance(30)
  receive(true)
  const predicted: SceneState = { bodies: new Map(), removed: new Map(), craters: [] }
  predictFalls(predicted, view, STEP)
  const pose = panelPose(wall, predicted.falling!.get(wall.id)!, predicted.toppling!.get(wall.id))
  assert.ok(pose.x > wall.x + 1 && pose.z > wall.z + 1)
  fire(pose.x, pose.y, pose.z + 1.5)
  receive(false)
  assert.ok(!view.falling!.has(wall.id))
  advance(150)
  for (const full of [false, true]) {
    receive(full)
    assert.equal(view.falling!.size, 0)
    assert.equal(view.toppling!.size, 0)
    assert.ok(view.clouds!.some((c) => c.building === id && c.x > b.x + b.w / 2 && c.z > b.z + b.d / 2))
  }
})

test('a saved five-storey collapse includes the added floors and stairs until the original repair', () => {
  const id = 6
  const { s } = city()
  const until = s.now + BUILDING_RESET
  // The old roof and its final flight kept their IDs when the tower grew.
  for (const p of buildingParts[id]) {
    if (p.kind === 'floor' && !p.level) continue
    if (
      p.kind === 'stairs'
        ? p.level < 4 || p.level === buildings[id].floors - 1
        : p.level < 5 || p.kind === 'roof'
    )
      s.removed.set(p.id, until)
  }
  const resumed = new Simulation(s.now + 30000, s.save())
  assert.equal(resumed.falling.size, 0)
  assert.ok(
    buildingParts[id].every((p) => (p.kind === 'floor' && !p.level) || resumed.removed.get(p.id) === until),
  )
  resumed.now = until
  resumed.restore()
  assert.ok(buildingParts[id].every((p) => !resumed.removed.has(p.id)))
})

// Undercut half the footprint, including the returns on both adjacent
// sides. This removes the bracing that arrests a local facade failure.
function undercut(s: Simulation, id: number, side: number, owner = 0) {
  const b = buildings[id]
  for (const q of buildingParts[id]) {
    const depth = [q.z - b.z, q.x - b.x, b.z - q.z, b.x - q.x][side]
    if (!q.level && q.kind === 'wall' && depth > 0) s.breakPart(q, 'blast', owner)
  }
}

test('falling panels move, hurt people and raise dust beyond the original footprint in multiplayer', () => {
  const { s, view, p, sync } = city()
  const id = 8
  const b = buildings[id]
  const roof = buildingParts[id].find((q) => q.kind === 'roof')!
  s.bodies.clear()
  s.bodies.set(p.id, p)
  Object.assign(p, { x: b.x + 24, z: b.z, immune: 0 })
  s.craters.push({ x: b.x + 34, y: 0, z: b.z, radius: 9, until: s.now + RESET })
  undercut(s, id, 1)
  s.resolveSupport()
  function advance(n: number) {
    for (let i = 0; i < n; i++) {
      s.now += STEP * 1000
      dropPanels(s, STEP)
    }
  }
  advance(10)
  assert.equal(s.clouds.length, 0)
  advance(35)
  sync(true)
  const pose = (state: SceneState) =>
    panelPose(roof, state.falling!.get(roof.id)!, state.toppling!.get(roof.id))
  assert.ok(pose(view).x > roof.x + 15)
  assert.ok(Math.abs(pose(view).x - pose(s).x) < 0.01)
  advance(60)
  sync()
  assert.ok(p.hp < 100)
  assert.equal(view.falling!.size, 0)
  assert.equal(view.toppling!.size, 0)
  assert.ok(view.clouds!.some((c) => c.x > b.x + b.w / 2 + 20))
  assert.ok(view.clouds!.some((c) => c.y < 0))
  for (const c of view.clouds!) assert.equal(c.y, ground(c.x, c.z, s.craters))
  assert.ok(view.clouds!.every((c) => c.x > b.x - b.w / 2 && c.start > 5000))
  assert.ok(new Set(view.clouds!.map((c) => c.start)).size > 1)
})

test('two towers falling toward one another shed panels over the street', () => {
  const { s } = city()
  s.bodies.clear()
  for (const [id, side] of [
    [41, 0],
    [50, 2],
  ])
    undercut(s, id, side)
  s.resolveSupport()
  s.effects.length = 0
  for (let i = 0; i < 50; i++) {
    s.now += STEP * 1000
    dropPanels(s, STEP)
  }
  const north = buildings[41],
    south = buildings[50]
  assert.ok(
    s.effects.some(
      (e) => e.type === 'debris' && e.y > 6 && e.z > north.z + north.d / 2 && e.z < south.z - south.d / 2,
    ),
  )
  assert.equal(s.damaged.size, 0)
})

test('a falling tower breaks on its neighbor and can trigger a second collapse', () => {
  const { s, p } = city()
  s.bodies.clear()
  const source = 41,
    neighbor = 50
  undercut(s, source, 0, p.id)
  s.resolveSupport()
  const struck = () => buildingParts[neighbor].some((q) => s.removed.has(q.id))
  assert.equal(struck(), false)
  let shattered = false
  for (let i = 0; i < 100; i++) {
    const before = [...s.toppling.keys()]
    s.now += STEP * 1000
    dropPanels(s, STEP)
    if (s.damaged.has(neighbor)) {
      assert.equal(s.damageOwners.get(neighbor), p.id)
      shattered ||= before.some((id) => parts[id].kind === 'roof' && !s.falling.has(id))
    }
    s.resolveSupport()
  }
  assert.ok(shattered && struck())
  assert.ok(buildingParts[neighbor].some((q) => s.fallOwners.get(q.id) === p.id))
  assert.ok(buildingParts[39].every((q) => !s.removed.has(q.id)))
})

test('an upper storey can fail independently and repairs with its supporting walls', () => {
  const { s } = city()
  const parts = buildingParts[0]
  const walls = parts.filter((q) => q.kind === 'wall' && q.level === 1)
  s.breakPart(walls[0], 'grab')
  s.resolveSupport()
  assert.equal(s.falling.size, 0)
  s.now += 10000
  for (const q of walls.slice(1)) s.breakPart(q, 'train')
  s.resolveSupport()
  for (const q of parts) {
    if (q.level > 1) assert.ok(s.falling.has(q.id))
    if (!q.level || (q.level === 1 && q.kind === 'floor')) assert.ok(!s.removed.has(q.id))
  }
  const deadlines = new Set(parts.map((q) => s.removed.get(q.id)).filter(Boolean))
  assert.equal(deadlines.size, 1)
  assert.equal(deadlines.has(s.now + BUILDING_RESET), true)
})

test('bullets and vehicle impacts leave buildings intact, both blasts and trains can destroy them', () => {
  const { s, p, input } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 1 })
  const wall = focus(s, p, input).part!
  assert.equal(wall.kind, 'wall')
  s.rng = () => 0
  for (let i = 0; i < 20; i++) shoot(s, p, input)
  const car = s.bodies.get(1)!
  Object.assign(car, { x: -8, z: 5, vx: -24, yaw: -Math.PI / 2 })
  for (let i = 0; i < 8; i++) s.step()
  assert.ok(car.hp < 150 && car.hp > 0)
  assert.ok(!buildingParts[0].some((q) => s.removed.has(q.id)))
  for (const q of buildingParts[0]) {
    assert.equal(s.breakPart(q, 'impact'), false)
    assert.equal(s.breakPart(q, 'bullet'), false)
  }
  s.explode({ ...wall }, 4, p.id)
  assert.ok(s.removed.has(wall.id))
  assert.ok(![...s.bodies.values()].some((b) => b.kind === 'block'))
  const other = buildingParts[0].find((q) => q.kind === 'wall' && !q.level && !s.removed.has(q.id))!
  Object.assign(s.train[0], { x: other.x, z: other.z })
  s.derailed = s.now + 10000
  moveTrain(s, 0)
  assert.ok(s.removed.has(other.id))
})

test('a gravity gun saves the pulled block intact even as the building collapses', () => {
  const { s, p, input } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 4 })
  p.weapon = 4
  const wall = focus(s, p, input).part!
  for (const q of buildingParts[0]) if (!q.level && q.kind === 'wall' && q !== wall) s.breakPart(q, 'train')
  shoot(s, p, input)
  s.resolveSupport()
  const block = s.bodies.get(p.held)!
  assert.equal(block.source, wall.id)
  assert.ok(s.falling.size > 0 && !s.falling.has(wall.id))
  release(s, p, false)
  s.hurt(block, 500, p.id)
  assert.ok(block.hp > 0 && s.bodies.has(block.id))
  s.explode({ ...block }, 4, p.id)
  assert.ok(!s.bodies.has(block.id))
})

test('a loose panel needs ten uninterrupted seconds at rest before it disappears', () => {
  const { s, p, input, sync, view } = city()
  Object.assign(input, { yaw: -Math.PI / 2, pitch: -0.05, weapon: 4 })
  p.weapon = 4
  shoot(s, p, input)
  s.resolveSupport()
  const block = s.bodies.get(p.held)!
  const repair = s.now + BUILDING_RESET
  s.now += 11_000
  s.restore()
  assert.equal(p.held, block.id)
  release(s, p, true)
  s.now += 11_000
  s.restore()
  assert.ok(s.bodies.has(block.id))

  Object.assign(block, { grounded: true, vx: 0, vy: 0, vz: 0 })
  s.restore()
  s.now += 9000
  hold(s, p, block)
  s.restore()
  release(s, p, false)
  block.grounded = true
  s.restore()
  s.now += 9999
  s.restore()
  sync(true)
  assert.ok(view.bodies.has(block.id))
  const restored = new Simulation(s.now, s.save())
  for (const room of [s, restored]) {
    room.now++
    room.restore()
    assert.ok(!room.bodies.has(block.id))
    assert.equal(room.removed.get(block.source), repair)
  }
  assert.equal(p.held, 0)
  sync()
  assert.ok(!view.bodies.has(block.id))
  assert.ok(view.removed.has(block.source))
})

test('a thrown pedestrian dies on a hard landing and remains down', () => {
  const { s, p } = city()
  const n = s.create('npc', p.x, 0.87, p.z - 2, 0.68, 1.74, 0.68)
  hold(s, p, n)
  release(s, p, true)
  for (let i = 0; i < 130; i++) s.step()
  assert.equal(n.hp, 0)
  assert.equal(n.stun, 0)
})

test('skin tone is replicated independently of player order and validated', () => {
  const { s, view, sync } = city()
  for (const tone of [7, 2, 0, 99, -1, NaN]) {
    const id = s.join('test', tone)
    sync()
    const style = view.bodies.get(id)!.style
    assert.ok(skinTones[style])
    if (skinTones[tone]) assert.equal(style, tone)
  }
})

test('walking toward a ladder climbs it without pressing use', () => {
  const { s, p, input } = city()
  const ladder = ladders[0]
  Object.assign(p, { x: ladder.x + 0.5, z: ladder.z, y: p.h / 2, grounded: true })
  input.yaw = -Math.PI / 2
  input.move = 1
  s.player(p, input, STEP)
  assert.equal(p.ladder, 1)
  assert.equal(p.vy, 9.6)
  for (let i = 0; i < Math.ceil(ladder.top / (STEP * CLIMB_SPEED)); i++) s.player(p, input, STEP)
  assert.equal(p.ladder, 0)
  input.move = -1
  s.player(p, input, STEP)
  assert.equal(p.ladder, 1)
  assert.equal(p.vy, -9.6)
})

test('rooms saved on a larger map ignore missing panels without resetting valid damage', () => {
  const { s, view, sync } = city()
  const wall = buildingParts[0][0]
  const missing = parts.length + 100
  for (const id of [wall.id, missing]) {
    s.removed.set(id, s.now + BUILDING_RESET)
    const b = s.create('block', 0, 2, 0, 4, 3.6, 0.44)
    b.source = id
    b.until = s.now + BUILDING_RESET
  }
  s.falling.set(missing, 1)
  sync(true)
  const restored = new Simulation(s.now, s.save())
  for (const state of [view, restored]) {
    assert.ok(state.removed.has(wall.id))
    assert.ok(!state.removed.has(missing))
    assert.ok(!state.falling?.has(missing))
    const blocks = [...state.bodies.values()].filter((b) => b.kind === 'block')
    assert.deepEqual(
      blocks.map((b) => b.source),
      [wall.id],
    )
  }
})
