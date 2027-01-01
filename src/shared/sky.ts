import { bounds } from './city.ts'
import { random } from './math.ts'

// The renderer and the authoritative grapple solver share the same tapered polygons.
export const cloudSides = 7
export const cloudTop = 0.49
export const cloudPart = -5
export const skyClouds: { x: number; y: number; z: number; r: number; h: number }[] = []
// Original scenery seed after generating islands, skyline and bushes.
const rng = random(525329193)
function cluster(x: number, y: number, z: number) {
  for (let j = 0; j < 5; j++)
    skyClouds.push({
      x: x + rng() * 56,
      y: y + rng() * 7,
      z: z + rng() * 27,
      r: 11 + rng() * 21,
      h: 3 + rng() * 12,
    })
}
for (let i = 0; i < 30; i++)
  cluster(Math.sin(i * 2.36) * 340, 62 + rng() * 86, Math.cos(i * 2.36) * 340)

// The horizon ring leaves most of the city out of reach. Add overhead clouds.
for (let x = bounds.west + 30; x < bounds.east - 60; x += 135)
  for (let z = bounds.north + 42; z < bounds.south - 40; z += 130)
    cluster(x, 72 + rng() * 36, z)
