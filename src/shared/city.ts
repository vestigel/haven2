import { clamp } from './math.ts'

// Fixed addresses are also used by traffic routes and the older saved lots.
export const originalStreets = [-159, -106, -53, 0],
  westStreets = [-318, -265, -212],
  centralStreets = [...westStreets, ...originalStreets],
  streets = [-424, -371, ...centralStreets],
  originalAvenues = [-84, -25, 32, 87],
  northAvenues = [-255, -198, -141],
  avenues = [-369, -312, ...northAvenues, ...originalAvenues, 144]
export const bounds = { west: -460, east: 52, north: -400, south: 176 }
export const mapWidth = bounds.east - bounds.west,
  mapDepth = bounds.south - bounds.north
export const city = { west: streets[0], east: streets.at(-1)!, north: avenues[0], south: avenues.at(-1)! }

type Address = [x: number, z: number]
export const roads: Address[][] = []
function avenue(z: number, west: number, east: number) {
  roads.push([
    [west, z],
    [east, z],
  ])
}
function street(x: number, north: number, south: number) {
  roads.push([
    [x, north],
    [x, south],
  ])
}

// Keep the seven traffic circuits connected. Shorter cross streets open
// larger blocks for the rail approaches and the riverside park.
street(-424, -255, 144)
street(-371, -369, -255)
street(-371, -25, 87)
street(-318, -255, 144)
street(-265, -255, -198)
street(-265, -84, 32)
street(-212, -369, 32)
street(-159, -255, 144)
street(-106, -141, 87)
street(-53, -141, 144)
street(0, -369, 144)
avenue(-255, -424, 0)
avenue(-198, -318, -212)
avenue(-141, -318, 0)
avenue(-84, -424, 0)
avenue(-25, -424, 0)
avenue(32, -318, 0)
avenue(87, -424, 0)
avenue(144, -424, 0)
roads.push(
  [
    [-424, 87],
    [-318, 32],
  ],
  [
    [-424, -255],
    [-350, -173],
    [-350, -155],
    [-388, -84],
  ],
)
roads.push(
  [
    [-350, -173],
    [-318, -141],
  ],
  [
    [-424, -369],
    [-371, -369],
    [-301, -379],
    [-212, -369],
    [-116, -377],
    [0, -369],
  ],
)

// Segment vs. padded footprint. Include the whole sidewalk at every angle,
// and treat the square ends of intersecting streets as part of the junction.
export const pavement = 12
export function touchesRoad(x: number, z: number, w: number, d: number, margin = pavement) {
  for (const road of roads)
    for (let i = 1; i < road.length; i++) {
      const [ax, az] = road[i - 1],
        [bx, bz] = road[i]
      const dx = bx - ax,
        dz = bz - az
      const rx = w / 2 + margin,
        rz = d / 2 + margin
      if (
        Math.abs(x - (ax + bx) / 2) > Math.abs(dx) / 2 + rx ||
        Math.abs(z - (az + bz) / 2) > Math.abs(dz) / 2 + rz
      )
        continue
      if (Math.abs((x - ax) * dz - (z - az) * dx) <= Math.abs(dz) * rx + Math.abs(dx) * rz) return true
    }
  return false
}

export const riverLevel = -1.35
export function riverCenter(x: number) {
  return -296 + 10 * Math.sin((x + 70) / 43) + 4 * Math.sin(x / 17)
}
// Erode a broad channel and adjoining basins. Its waterline is computed
// separately from ground elevations, including any player-made channels.
export function riverDepth(x: number, z: number) {
  if (z < -342 || z > -262) return 0
  const offset = Math.abs(z - riverCenter(x))
  const bank = 18 + 2 * Math.cos(x / 13)
  const channel = (bank - offset) / 11
  const inlet = 1 - ((x + 272) / 29) ** 2 - ((z + 314) / 21) ** 2
  const lagoon = 1 - ((x + 111) / 34) ** 2 - ((z + 286) / 19) ** 2
  const t = clamp(Math.max(channel, inlet, lagoon), 0, 1)
  return 5.8 * t * t * (3 - 2 * t)
}
export const bridges = [-371, -212, 0, -412, -53].map((x, i) => {
  const rail = i >= 3
  const z = Math.round(riverCenter(x))
  return { id: -2 - i, x, z, w: rail ? 7 : 23, d: 52, rail }
})
export function bridgeAt(x: number, z: number) {
  if (z > -255 || z < -346) return
  return bridges.find((b) => Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2)
}

// Roadside positions share the same centre lines as the painted pavement.
export const sidewalks: { x: number; z: number; dx: number; dz: number }[] = []
for (const road of roads)
  for (let i = 1; i < road.length; i++) {
    const [x, z] = road[i - 1],
      [u, v] = road[i]
    const length = Math.hypot(u - x, v - z),
      dx = (u - x) / length,
      dz = (v - z) / length
    for (let t = 14; t < length - 12; t += 4)
      for (const side of [-10, 10]) {
        const px = x + t * dx + side * dz,
          pz = z + t * dz - side * dx
        if (!touchesRoad(px, pz, 0, 0, 8)) sidewalks.push({ x: px, z: pz, dx, dz })
      }
  }
