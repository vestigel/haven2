import { usable } from '../shared/simulation.ts'
import type { Body, SceneState } from '../shared/state.ts'
import { ladderNear } from '../shared/structures.ts'
import { grindTarget } from '../shared/grind.ts'

export function contextPrompt(s: SceneState, p: Body): { prompt: string; near?: Body } {
  if (!p.hp) return { prompt: 'Respawning…' }
  if (p.ladder) return { prompt: '' }
  if (ladderNear(s, p)) return { prompt: 'Climb ladder' }
  if (s.bodies.get(p.held)?.pieces?.length) return { prompt: 'Destroy ball' }
  if (s.bodies.has(p.ride)) return { prompt: '' }
  if (p.held) return { prompt: 'Place' }
  if (p.grind) return { prompt: '' }
  if (grindTarget(p)) return { prompt: 'Grind track' }
  const near = usable(s, p)
  if (near?.kind === 'train') return { prompt: 'Ride train', near }
  if (near?.kind === 'pad') return { prompt: 'Pick up trampoline', near }
  return { prompt: '' }
}
