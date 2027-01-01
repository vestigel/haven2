import { platform as platformSlab } from '../shared/transit.ts'
import * as T from 'three'
import {
  bore,
  entrance,
  line,
  stairHeight,
  stairWalls,
  shaftEnd,
  station,
  subwayWalls,
  trackHeight,
  tunnel,
} from '../shared/subway.ts'
import { Model, sign } from './shapes.ts'

export function subway(scene: T.Scene) {
  const m = new Model()
  const fittings = new T.Group()
  const details = new Model()
  scene.add(fittings)
  const { west, east, edge, platform, south } = station
  const center = (west + east) / 2
  const amber = '#ffc43a',
    teal = '#036f77',
    ink = '#142635',
    white = '#fff7cf'
  for (const b of subwayWalls) m.box(b.color, b.x, b.y, b.z, b.w, b.h, b.d)

  // The bare station floor and shaft lining remain after a collapse.
  m.face(
    '#514b49',
    [west, line.bed, line.south],
    [west, line.bed, south],
    [east, line.bed, south],
    [east, line.bed, line.south],
  )
  const end = new Model()
  end.box('#384554', shaftEnd.x, shaftEnd.y, shaftEnd.z, shaftEnd.w, shaftEnd.h, shaftEnd.d)
  const exposed = end.mesh(scene, false)
  exposed.visible = false
  for (const b of stairWalls) details.box('#708388', b.x, b.y, b.z, b.w, b.h, b.d)
  const slab = platformSlab
  details.box('#77808b', slab.x, slab.y, slab.z, slab.w, slab.h, slab.d)

  // The ballast follows the same grade as the rails all the way to daylight.
  for (let x = line.west; x < line.east; x++) {
    if (x >= tunnel.west && x < west) continue
    const a = trackHeight(x),
      b = trackHeight(x + 1)
    m.face('#514b49', [x, a, line.north], [x, a, line.south], [x + 1, b, line.south], [x + 1, b, line.north])
    m.face(
      '#343337',
      [x, a + 0.012, line.z - 2],
      [x, a + 0.012, line.z + 2],
      [x + 1, b + 0.012, line.z + 2],
      [x + 1, b + 0.012, line.z - 2],
    )
  }
  for (const x of [tunnel.west, tunnel.east]) {
    m.box('#536272', x, -1.5, line.z, 0.38, 3, 8.6)
    m.box(amber, x, -2.8, line.z, 0.44, 0.24, 8.4)
    for (const side of [-1, 1]) m.box('#65717a', x, -6, line.z + 4 * side, 0.72, 12, 0.54)
  }
  for (let x = west + 3; x < tunnel.east; x += 6) {
    const stop = x > west && x < east
    const trim = stop ? details : m
    for (const side of [-1, 1]) {
      if (side > 0 && stop) continue
      trim.box('#28303b', x, -7.6, line.z + side * 3.92, 0.36, 8.75, 0.16)
      trim.box(stop ? teal : '#787b7d', x, -8.7, line.z + side * 3.85, 6, stop ? 1.66 : 0.32, 0.16)
      trim.box(stop ? amber : '#e88539', x, -9.45, line.z + side * 3.74, 6, 0.14, 0.15)
    }
    trim.box('#1c2936', x, -3.23, line.z, 0.48, 0.46, 8)
    trim.box(white, x, -3.43, line.z, 2.9, 0.12, 0.38)
  }

  // Join both edges of each section, including the light bands, on bends.
  for (let start = 0; start < bore.length - 1; start += 60) {
    const section = new Model()
    for (let i = start; i < Math.min(start + 60, bore.length - 1); i++) {
      const point = (j: number, u: number, y: number): [number, number, number] => {
        const r = bore[j]
        return [r.x + u * Math.cos(r.yaw), y, r.z + u * Math.sin(r.yaw)]
      }
      const strip = (color: string, u: number, y: number, v: number, h: number) =>
        section.face(color, point(i, u, y), point(i, v, h), point(i + 1, v, h), point(i + 1, u, y))
      strip('#514b49', -4, line.bed, 4, line.bed)
      strip('#343337', -2, line.bed + 0.012, 2, line.bed + 0.012)
      strip('#293748', 4, tunnel.ceiling, -4, tunnel.ceiling)
      const r = bore[i]
      for (const side of [-1, 1]) {
        strip('#425263', side * 4, line.bed, side * 4, tunnel.ceiling)
        strip(teal, side * 3.98, -9.6, side * 3.98, -8.7)
        strip(amber, side * 3.96, -9.6, side * 3.96, -9.46)
        strip('#192533', side * 4, -4.5, side * 2.5, -3)
        if (i % 6 === 0) {
          const [x, y, z] = point(i, side * 3.92, -8)
          section.box('#273646', x, y, z, 0.18, 7.9, 0.34, 0, -r.yaw)
        }
      }
      if (i % 6 === 0) {
        section.box('#192533', r.x, -3.22, r.z, 6, 0.44, 0.44, 0, -r.yaw)
        section.box(white, r.x, -3.49, r.z, 0.46, 0.12, 3, 0, -r.yaw)
      }
    }
    section.mesh(scene, false)
  }

  // Platform tile joints, safety strip, boarding marks and overhead lighting.
  for (let x = west; x < east; x += 2) {
    details.box('#96a2a7', x + 1, platform + 0.008, (edge + south) / 2, 1.974, 0.02, south - edge - 0.1)
    details.box(amber, x + 1, platform + 0.034, edge + 0.51, 1.97, 0.045, 0.48)
    details.box(white, x + 1, platform + 0.032, edge + 0.08, 2, 0.045, 0.12)
    for (let j = 0; j < 8; j++)
      details.box('#d99624', x + 0.14 + j * 0.25, platform + 0.062, edge + 0.51, 0.07, 0.016, 0.34)
    if (x % 6 === 0) {
      details.box(ink, x, -3.22, edge + 1.7, 5.1, 0.36, 0.54)
      details.box(white, x, -3.44, edge + 1.7, 4.84, 0.1, 0.42)
      details.box(white, x, -3.22, south - 1.6, 4.8, 0.24, 0.38)
    }
  }
  details.box(teal, center, -8.84, south - 0.04, east - west, 1.48, 0.1)
  details.box(amber, center, -9.53, south - 0.1, east - west, 0.12, 0.1)
  for (const x of [center - 24, center, center + 24]) {
    sign(fittings, 'CENTRAL', ink, white, x, -8.68, line.north + 0.4, 6, 1.12)
    sign(fittings, 'CENTRAL', ink, white, x, -8.68, south - 0.22, 6, 1.12, Math.PI)
  }
  for (const x of [west + 9, east - 9]) {
    details.box(teal, x, -7, south - 2, 0.68, 8, 0.68)
    details.box(amber, x, -9.8, south - 2, 0.71, 0.22, 0.71)
    for (const side of [-1, 1]) {
      const bx = x + side * 3.5
      details.box('#e6873c', bx, platform + 0.49, south - 0.87, 4, 0.16, 0.62)
      details.box('#d86b32', bx, platform + 0.84, south - 0.57, 4, 0.57, 0.12)
      for (const leg of [-1, 1])
        details.box(ink, bx + leg * 1.62, platform + 0.24, south - 0.87, 0.16, 0.48, 0.51)
    }
  }
  const stairWidth = entrance.south - entrance.north
  for (let i = 0; i < 60; i++) {
    const x = entrance.west + (i + 0.5) * 0.4
    const y = stairHeight(x)
    details.box('#a8b4b5', x, (platform + y) / 2, entrance.z, 0.4, y - platform, stairWidth)
    details.box(amber, x - 0.165, y + 0.012, entrance.z, 0.068, 0.025, stairWidth)
  }
  for (const side of [-1, 1]) {
    const z = entrance.z + side * 2.12
    details.box(teal, center, 0.83, z, 24.4, 0.16, 0.32)
    details.box(amber, center, 0.66, z, 24.35, 0.12, 0.29)
    details.box(
      amber,
      center,
      platform / 2 + 0.95,
      z - side * 0.24,
      Math.hypot(24, 11),
      0.09,
      0.1,
      0,
      0,
      Math.atan2(11, 24),
    )
    for (let x = entrance.west + 2; x < entrance.east; x += 4) {
      details.box(white, x, stairHeight(x) + 0.44, z - side * 0.13, 0.84, 0.13, 0.07)
    }
    for (const x of [entrance.east, entrance.east - 4]) details.box(teal, x, 1.92, z, 0.22, 3.84, 0.22)
  }
  // Street landmark faces the approach from Ocean Drive.
  details.box(teal, entrance.east - 2, 3.92, entrance.z, 5.2, 0.3, 5.6)
  details.box(amber, entrance.east - 2, 3.7, entrance.z, 5.24, 0.14, 5.64)
  sign(fittings, 'M   CENTRAL', ink, white, entrance.east + 0.63, 3.2, entrance.z, 5.5, 1.04, Math.PI / 2)
  sign(fittings, 'M   CENTRAL', ink, white, entrance.east - 2, 3.2, entrance.south + 0.84, 5.2, 1.04)
  sign(fittings, 'EXIT  ↑', ink, amber, entrance.west - 0.3, -5.2, entrance.z, 3.6, 0.85, -Math.PI / 2)
  sign(fittings, 'PLATFORM  1', ink, white, entrance.west - 0.25, -5.2, entrance.z, 3.6, 0.85, Math.PI / 2)
  sign(fittings, '1   OCEAN DRIVE  →', ink, white, center, -6.6, entrance.north - 0.28, 7.2, 0.94, Math.PI)
  m.mesh(scene, false)
  details.mesh(fittings, false)
  return (open: boolean) => {
    fittings.visible = open
    exposed.visible = !open
  }
}
