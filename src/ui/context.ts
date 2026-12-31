import { usable } from '../shared/simulation.ts'
import { streets } from '../shared/map.ts'
import { dist } from '../shared/math.ts'
import {
  ballHolding,
  powerNames,
  powerOn,
  type Power,
  isRocketCar,
  isSpeedCar,
  type Body,
  type SceneState,
} from '../shared/state.ts'
import { ladderNear } from '../shared/structures.ts'
import { grindTarget } from '../shared/grind.ts'

export function contextPrompt(s: SceneState, p: Body): { prompt: string; near?: Body } {
  if (!p.hp) return { prompt: 'Respawning…' }
  if (p.ladder || powerOn(s, p.id, 'freeze')) return { prompt: '' }
  if (ladderNear(s, p)) return { prompt: 'Climb ladder' }
  if (s.bodies.get(p.held)?.kind === 'ball') return { prompt: 'Destroy ball' }
  if (s.bodies.has(p.ride)) return { prompt: '' }
  if (p.held) return { prompt: 'Place' }
  if (p.grind) return { prompt: '' }
  if (grindTarget(p)) return { prompt: 'Grind track' }
  const near = usable(s, p)
  if (near?.kind === 'train') return { prompt: 'Ride train', near }
  if (near?.kind === 'pad') return { prompt: 'Pick up trampoline', near }
  return { prompt: '' }
}

export function powerNotice(s: SceneState, viewer: Body, power: Power) {
  if (power.owner !== viewer.id) return ''
  if (power.kind === 'eyes') return 'Laser eyes · Hold fire to cut through the city'
  if (power.robot) return 'Laser robot deployed'
  if (!power.target || power.target === viewer.id) return ''
  return powerNames[power.kind] + ' → ' + (s.bodies.get(power.target)?.name ?? 'Opponent')
}

const blockLength = streets[1] - streets[0]

export function inLabelRange(p: Body, b: Body) {
  if (b.kind === 'player') return b !== p && dist(p, b) <= blockLength
  if (b.kind === 'drone') return dist(p, b) < 100
  return (b.kind === 'boss' || b.kind === 'robot') && dist(p, b) < 95
}

export function showMapMarker(s: SceneState, b: Body, full: boolean) {
  if (b.kind === 'player' || ballHolding(s, b)) return false
  return !full || b.kind !== 'car' || isSpeedCar(b) || isRocketCar(b)
}
