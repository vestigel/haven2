import { clamp, type Box } from './math.ts'

// The eastbound line enters an open cutting, runs under the street grid,
// then climbs back to street level. Openings align with the 2 m terrain grid.
export const line = { west: -484, east: -64, north: -50, south: -42, z: -46, bed: -12 }
export const tunnel = { west: -440, east: -94, ceiling: -3 }
export const station = { west: -222, east: -150, south: -32, edge: -43.5, platform: -11, stop: -162 }
export const entrance = { west: -198, east: -174, north: -40, south: -36, z: -38 }

export function onTrack(x: number, z: number) {
  return x >= line.west && x <= line.east && z >= line.north && z <= line.south
}
export function inStation(x: number, z: number) {
  return x >= station.west && x <= station.east && z >= line.north && z <= station.south
}
export function inTunnel(x: number, z: number) {
  return (x >= tunnel.west && x <= tunnel.east && onTrack(x, z)) || inStation(x, z)
}
export function onStairs(x: number, z: number) {
  return x >= entrance.west && x <= entrance.east && z >= entrance.north && z <= entrance.south
}
export function opening(x: number, z: number) {
  return onStairs(x, z) || (onTrack(x, z) && !inTunnel(x, z))
}
export function trackHeight(x: number) {
  const t = clamp(Math.min((x - line.west) / 44, (line.east - x) / 36), 0, 1)
  return line.bed * t * t * (3 - 2 * t)
}
export function stairHeight(x: number) {
  return station.platform * clamp((entrance.east - x) / (entrance.east - entrance.west), 0, 1)
}

// Shared solid surfaces for the renderer, collision solver, aiming and camera.
// The roof is split around the stairs so the entire descent is playable.
export const subwayWalls: (Box & { color: string })[] = []
function wall(x1: number, x2: number, y1: number, y2: number, z1: number, z2: number, color = '#384554') {
  subwayWalls.push({
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2,
    z: (z1 + z2) / 2,
    w: x2 - x1,
    h: y2 - y1,
    d: z2 - z1,
    color,
  })
}
const { west, east, north, south } = entrance
const { bed } = line
const roof = tunnel.ceiling
wall(line.west, line.east, bed, -0.03, line.north - 0.3, line.north)
wall(line.west, station.west, bed, -0.03, line.south, line.south + 0.3)
wall(station.east, line.east, bed, -0.03, line.south, line.south + 0.3)
wall(station.west - 0.3, station.west, bed, roof, line.south, station.south)
wall(station.east, station.east + 0.3, bed, roof, line.south, station.south)
wall(station.west, station.east, bed, roof, station.south, station.south + 0.3, '#a8b9b8')
wall(tunnel.west, tunnel.east, roof, roof + 0.6, line.north, line.south)
wall(station.west, west, roof, roof + 0.6, line.south, station.south)
wall(east, station.east, roof, roof + 0.6, line.south, station.south)
wall(west, east, roof, roof + 0.6, line.south, north)
wall(west, east, roof, roof + 0.6, south, station.south)
wall(west, east, station.platform, 0.8, north - 0.24, north, '#708388')
wall(west, east, station.platform, 0.8, south, south + 0.24, '#708388')
wall(west - 0.24, west, roof, 0.8, north - 0.24, south + 0.24, '#708388')
wall(station.west, station.east, bed, station.platform, station.edge, station.south, '#77808b')
export function nearSubway(x: number, z: number, r: number) {
  if (x < line.west - r || x > line.east + r || z < line.north - r - 1 || z > station.south + r + 1) return []
  return subwayWalls.filter((b) => Math.abs(b.x - x) <= b.w / 2 + r && Math.abs(b.z - z) <= b.d / 2 + r)
}
