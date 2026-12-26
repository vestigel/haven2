var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// server/worker.ts
import { DurableObject } from "cloudflare:workers";

// src/shared/math.ts
var clamp = /* @__PURE__ */ __name((v, a, b) => Math.max(a, Math.min(b, v)), "clamp");
var mix = /* @__PURE__ */ __name((a, b, t) => a + (b - a) * t, "mix");
var angle = /* @__PURE__ */ __name((a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t, "angle");
var dist = /* @__PURE__ */ __name((a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), "dist");
var forward = /* @__PURE__ */ __name((yaw, pitch = 0) => ({
  x: Math.sin(yaw) * Math.cos(pitch),
  y: Math.sin(pitch),
  z: -Math.cos(yaw) * Math.cos(pitch)
}), "forward");
var add = /* @__PURE__ */ __name((a, b, t = 1) => ({ x: a.x + b.x * t, y: a.y + b.y * t, z: a.z + b.z * t }), "add");
function random(seed) {
  return () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
}
__name(random, "random");
var overlap = /* @__PURE__ */ __name((a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h && Math.abs(a.z - b.z) * 2 < a.d + b.d, "overlap");
function rayBox(o, v, b, limit) {
  let near = 0, far = limit;
  for (const axis of ["x", "y", "z"]) {
    const r = (axis === "x" ? b.w : axis === "y" ? b.h : b.d) * 0.5;
    const t = b[axis] - o[axis], u = v[axis] || 1e-9;
    const a = (t - r) / u, c = (t + r) / u;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (far < near) return Infinity;
  }
  return near;
}
__name(rayBox, "rayBox");
var position = /* @__PURE__ */ __name(({ x, y, z }) => ({ x, y, z }), "position");
var facing = /* @__PURE__ */ __name((a, b) => Math.atan2(b.x - a.x, a.z - b.z), "facing");

// src/shared/subway.ts
var line = { west: -378, east: -64, north: -50, south: -42, z: -46, bed: -12 };
var tunnel = { west: -334, east: -94, ceiling: -3 };
var station = { west: -222, east: -150, south: -32, edge: -43.5, platform: -11, stop: -162 };
var entrance = { west: -198, east: -174, north: -40, south: -36, z: -38 };
function onTrack(x, z) {
  return x >= line.west && x <= line.east && z >= line.north && z <= line.south;
}
__name(onTrack, "onTrack");
function inStation(x, z) {
  return x >= station.west && x <= station.east && z >= line.north && z <= station.south;
}
__name(inStation, "inStation");
function inTunnel(x, z) {
  return x >= tunnel.west && x <= tunnel.east && onTrack(x, z) || inStation(x, z);
}
__name(inTunnel, "inTunnel");
function onStairs(x, z) {
  return x >= entrance.west && x <= entrance.east && z >= entrance.north && z <= entrance.south;
}
__name(onStairs, "onStairs");
function opening(x, z) {
  return onStairs(x, z) || onTrack(x, z) && !inTunnel(x, z);
}
__name(opening, "opening");
function trackHeight(x) {
  const t = clamp(Math.min((x - line.west) / 44, (line.east - x) / 36), 0, 1);
  return line.bed * t * t * (3 - 2 * t);
}
__name(trackHeight, "trackHeight");
function stairHeight(x) {
  return station.platform * clamp((entrance.east - x) / (entrance.east - entrance.west), 0, 1);
}
__name(stairHeight, "stairHeight");
var subwayWalls = [];
function wall(x1, x2, y1, y2, z1, z2, color = "#384554") {
  subwayWalls.push({
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2,
    z: (z1 + z2) / 2,
    w: x2 - x1,
    h: y2 - y1,
    d: z2 - z1,
    color
  });
}
__name(wall, "wall");
var { west, east, north, south } = entrance;
var { bed } = line;
var roof = tunnel.ceiling;
wall(line.west, line.east, bed, -0.03, line.north - 0.3, line.north);
wall(line.west, station.west, bed, -0.03, line.south, line.south + 0.3);
wall(station.east, line.east, bed, -0.03, line.south, line.south + 0.3);
wall(station.west - 0.3, station.west, bed, roof, line.south, station.south);
wall(station.east, station.east + 0.3, bed, roof, line.south, station.south);
wall(station.west, station.east, bed, roof, station.south, station.south + 0.3, "#a8b9b8");
wall(tunnel.west, tunnel.east, roof, roof + 0.6, line.north, line.south);
wall(station.west, west, roof, roof + 0.6, line.south, station.south);
wall(east, station.east, roof, roof + 0.6, line.south, station.south);
wall(west, east, roof, roof + 0.6, line.south, north);
wall(west, east, roof, roof + 0.6, south, station.south);
wall(west, east, station.platform, 0.8, north - 0.24, north, "#708388");
wall(west, east, station.platform, 0.8, south, south + 0.24, "#708388");
wall(west - 0.24, west, roof, 0.8, north - 0.24, south + 0.24, "#708388");
wall(station.west, station.east, bed, station.platform, station.edge, station.south, "#77808b");
function nearSubway(x, z, r) {
  if (x < line.west - r || x > line.east + r || z < line.north - r - 1 || z > station.south + r + 1) return [];
  return subwayWalls.filter((b) => Math.abs(b.x - x) <= b.w / 2 + r && Math.abs(b.z - z) <= b.d / 2 + r);
}
__name(nearSubway, "nearSubway");

// src/shared/map.ts
var originalStreets = [-159, -106, -53, 0];
var westStreets = [-318, -265, -212];
var streets = [...westStreets, ...originalStreets];
var originalAvenues = [-84, -25, 32, 87];
var northAvenues = [-255, -198, -141];
var avenues = [...northAvenues, ...originalAvenues];
var bounds = { west: -524, east: 52, north: -400, south: 240 };
var mapWidth = bounds.east - bounds.west;
var mapDepth = bounds.south - bounds.north;
var coast = bounds.east;
var circuit = { west: -468, north: -342, east: 0, south: 184, radius: 44 };
var city = { west: streets[0], east: streets.at(-1), north: avenues[0], south: avenues.at(-1) };
var ramps = [
  { x: 3, z: -10, w: 4.8, d: 9, h: 2.1 },
  { x: -56, z: 8, w: 6, d: 13, h: 5 },
  { x: -103, z: 59, w: 7, d: 14, h: 7 },
  { x: 18, z: 65, w: 6, d: 10, h: 4 },
  { x: -159, z: -120, w: 11, d: 19, h: 9 },
  { x: -25, z: 108, w: 7, d: 10, h: 2.7 },
  { x: 0, z: -110, w: 7, d: 12, h: 4 },
  { x: -238, z: -45, w: 7, d: 9, h: 3 }
];
var smooth = /* @__PURE__ */ __name((x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}, "smooth");
function ground(x, z, craters = [], inside = false) {
  if (onStairs(x, z)) return stairHeight(x);
  if (inside && inStation(x, z) && z >= station.edge) return station.platform;
  if (onTrack(x, z) && (inside || opening(x, z))) return trackHeight(x);
  return terrainHeight(x, z, craters);
}
__name(ground, "ground");
function terrainHeight(x, z, craters = []) {
  const fields2 = 1 - (1 - smooth(Math.max(z - 100, city.north - 16 - z) / 84)) * (1 - smooth((-x - 390) / 94));
  let h = 0;
  if (fields2 > 0) {
    h = fields2 * (14 + 8 * Math.cos(x * 0.022 + z * 9e-3) + 8 * Math.cos((Math.hypot(z, 24) - 174) * 0.036 + x * 0.012) + 4 * Math.sin(x * 0.013 - z * 0.018));
  }
  h *= 1 - smooth((x + 46) / 81);
  h -= smooth((x - 30) / 20) * 0.78;
  const edge = Math.min(x - bounds.west, bounds.east - x, z - bounds.north, bounds.south - z);
  for (const c of craters) {
    if (Math.abs(x - c.x) > c.radius || Math.abs(z - c.z) > c.radius) continue;
    const t = ((x - c.x) ** 2 + (z - c.z) ** 2) / c.radius ** 2;
    if (t < 1) h -= c.radius * 0.32 * (1 - t) ** 2 * smooth((edge - 1) / 4);
  }
  if (x >= line.west - 2 && x <= line.east + 2 && z >= line.north - 2 && z <= station.south + 2) {
    if (inTunnel(x, z)) return Math.max(tunnel.ceiling + 0.6, h);
    if (z >= line.north - 1 && z <= line.south + 1) return 0;
  }
  return Math.max(-8, h);
}
__name(terrainHeight, "terrainHeight");
var wedges = ramps.map((r) => {
  const back = r.z - r.d / 2, front = r.z + r.d / 2, base = ground(r.x, front);
  const height = r.h + Math.max(0, ground(r.x, back) - base);
  return {
    ...r,
    back,
    front,
    base,
    height,
    top: /* @__PURE__ */ __name((z) => base + height * clamp((front - z) / r.d, 0, 1), "top")
  };
});
function surface(x, z, craters, y) {
  let h = ground(x, z, craters, y < tunnel.ceiling);
  if (y < tunnel.ceiling && inTunnel(x, z)) return h;
  for (const r of wedges)
    if (Math.abs(x - r.x) <= r.w / 2 && z >= r.back && z <= r.front) h = Math.max(h, r.top(z));
  return h;
}
__name(surface, "surface");
var parts = [];
var grid = /* @__PURE__ */ new Map();
function part(kind, x, y, z, w, h, d, style = 0, level = 0, side = 0, building2 = -1) {
  const p = { kind, x, y, z, w, h, d, style, level, side, building: building2, id: parts.length };
  parts.push(p);
  for (let a = Math.floor((x - w / 2) / 10); a <= Math.floor((x + w / 2) / 10); a++)
    for (let b = Math.floor((z - d / 2) / 10); b <= Math.floor((z + d / 2) / 10); b++) {
      const k = a * 1e3 + b;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(p);
    }
}
__name(part, "part");
function nearby(x, z, r, y = 0, halfHeight = Infinity) {
  const result = /* @__PURE__ */ new Set();
  for (let a = Math.floor((x - r) / 10); a <= Math.floor((x + r) / 10); a++)
    for (let b = Math.floor((z - r) / 10); b <= Math.floor((z + r) / 10); b++) {
      const group = grid.get(a * 1e3 + b);
      if (group) {
        for (const p of group)
          if (Math.abs(p.y - y) <= halfHeight + p.h / 2 && Math.abs(p.x - x) <= r + p.w / 2 && Math.abs(p.z - z) <= r + p.d / 2)
            result.add(p);
      }
    }
  return result;
}
__name(nearby, "nearby");
var storey = 3.6;
var ladders = [];
var ladderPanels = /* @__PURE__ */ new Set();
var buildings = [];
function building(x, z, nx, nz, floors, style) {
  const id = buildings.length, w = nx * 4, d = nz * 4;
  buildings.push({ x, z, w, d, floors, style });
  for (let l = 0; l < floors; l++) {
    for (let s = 0; s < 4; s++) {
      const horizontal = s % 2 === 0, count = horizontal ? nx : nz;
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5 - count * 0.5) * 4, sign = s < 2 ? 1 : -1;
        part(
          "wall",
          x + (horizontal ? u : sign * (w - 0.44) / 2),
          l * 3.6 + 1.8,
          z + (horizontal ? sign * (d - 0.44) / 2 : u),
          horizontal ? 4 : 0.44,
          3.6,
          horizontal ? 0.44 : 4,
          style,
          l,
          s,
          id
        );
      }
    }
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++)
      part(
        "roof",
        x + (i + 0.5 - nx / 2) * 4,
        floors * 3.6 + 0.17,
        z + (j + 0.5 - nz / 2) * 4,
        4,
        0.34,
        4,
        style,
        floors,
        0,
        id
      );
}
__name(building, "building");
var rng = random(1942);
building(-21, 3, 4, 7, 4, 0);
building(-21, 42 + 14, 4, 5, 3, 3);
for (let i = 0; i < 3; i++)
  for (let j = 0; j < 3; j++) {
    if (i === 2 && j !== 0) continue;
    const x = originalStreets[i] + 26.5, z = (originalAvenues[j] + originalAvenues[j + 1]) / 2 + (j === 0 ? -7 : 0);
    building(x, z, 6, j === 0 ? 4 : 7, 2 + Math.floor(rng() * 5), 1 + (i + j) % 5);
  }
for (let i = 0; i < 3; i++) building(-134 + i * 54, -97, 6, 1, 3 + i * 2, i + 1);
for (let i = 0; i < 5; i++) building(-114 + i * 30, 98, 5, 1, 2 + i % 2, 5 - i);
for (const z of [-92, -70, -53, -32, -15, 1, 17, 39, 57, 76, 98]) {
  part("palm", 11, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4));
  if (z !== 1) part("palm", -10, 3.4, z + 2, 0.55, 6.8, 0.55, Math.floor(rng() * 4));
  for (const x of [-149, -96, -63, -43]) {
    part("palm", x === -43 && z === 98 ? -41.2 : x, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4));
  }
}
for (let z = -150; z < 160; z += 8 + 10 * rng()) {
  const x = 22 + rng() * 15;
  part("palm", x, ground(x, z) + 3.4, z, 0.65, 6.8, 0.65, Math.floor(rng() * 5));
}
for (const x of originalStreets) {
  for (const z of [-62, -6, 19, 54, 80]) part("light", x + 8.5, 3.3, z, 0.28, 6.6, 0.28);
  for (const z of originalAvenues) part("signal", x - 8.6, 3, z + 8.8, 0.35, 6, 0.35);
}
for (const [x, z] of [
  [-9, 7],
  [-10.2, 7],
  [-9, 5.7],
  [14, 26],
  [14, 27.4],
  [-44, 6],
  [-41, -51],
  [-40, -51],
  [15, -34]
])
  part("crate", x, 0.6, z, 1.2, 1.2, 1.2);
function interior(id) {
  const b = buildings[id];
  const front = b.z > 90 ? -1 : 1;
  const doorX = b.x - (b.w % 8 ? 4 : 2);
  const walls = parts.filter((p) => p.building === id && p.kind === "wall");
  const door = walls.find((p) => p.level === 0 && p.side === (front > 0 ? 0 : 2) && p.x === doorX);
  door.kind = "entry";
  door.h = 0.8;
  door.y = storey - door.h / 2;
  const ladderZ = b.z + Math.max(0, b.d / 2 - 6);
  const anchors = walls.filter((p) => p.side === 1 && p.z === ladderZ).map((p) => p.id);
  for (const anchor of anchors) ladderPanels.add(anchor);
  ladders.push({ x: b.x + b.w / 2 + 0.62, z: ladderZ, top: b.floors * storey + 0.34, anchors });
  const stairZ = b.z - front * (b.d === 4 ? 0.76 : 1.25);
  const width2 = b.d === 4 ? 1.48 : 2.2;
  const left = b.x - 3.6, right = b.x + 3.6;
  for (let level = 0; level < b.floors; level++) {
    const deck = level * storey;
    const slab = /* @__PURE__ */ __name((x0, x1, z0, z1) => {
      for (let x = x0; x < x1 - 0.01; x += 4)
        for (let z = z0; z < z1 - 0.01; z += 4) {
          const w = Math.min(4, x1 - x), d = Math.min(4, z1 - z);
          part("floor", x + w / 2, deck - 0.1, z + d / 2, w, 0.2, d, b.style, level, 0, id);
        }
    }, "slab");
    const west3 = b.x - b.w / 2, east2 = b.x + b.w / 2, north2 = b.z - b.d / 2, south2 = b.z + b.d / 2;
    if (level === 0) slab(west3, east2, north2, south2);
    else {
      slab(west3, left, north2, south2);
      slab(right, east2, north2, south2);
      slab(left, right, north2, stairZ - width2 / 2);
      slab(left, right, stairZ + width2 / 2, south2);
    }
    if (level + 1 < b.floors)
      part("stairs", b.x, deck + storey / 2, stairZ, 7.2, storey, width2, b.style, level, 0, id);
  }
}
__name(interior, "interior");
for (const id of buildings.keys()) interior(id);
var firstWest = buildings.length;
for (const [i, x] of westStreets.entries()) {
  const mid = x + 26.5;
  building(mid, -62, 6, 4, 3 + i, i + 2);
  building(mid, 3, i === 1 ? 4 : 6, 7, 6 - i, (i + 4) % 6);
  building(mid, 59, 5, 6, 3 + i % 2, i);
  building(mid, -97, 6, 1, 2 + i, 5 - i);
  for (const side of [-1, 1]) building(mid + side * 13, 98, 5, 1, 2 + i % 2, i + 1);
  for (const z of [-62, -6, 19, 54, 80]) part("light", x + 8.5, 3.3, z, 0.28, 6.6, 0.28);
  for (const z of originalAvenues) part("signal", x - 8.6, 3, z + 8.8, 0.35, 6, 0.35);
  for (const z of [-71, -54, -14, 1, 17, 44, 59, 74]) {
    for (const side of [-1, 1]) part("palm", mid + side * 16, 3.4, z, 0.55, 6.8, 0.55, Math.floor(rng() * 4));
  }
}
for (let i = firstWest; i < buildings.length; i++) interior(i);
var firstNorth = buildings.length;
for (const [row2, z] of northAvenues.entries()) {
  for (const [col, x] of streets.entries()) {
    part("signal", x - 8.6, 3, z + 8.8, 0.35, 6, 0.35);
    part("light", x + 8.5, 3.3, z + 32, 0.28, 6.6, 0.28);
    if (x === city.east) continue;
    const mid = x + 26.5, style = (row2 * 3 + col) % 6;
    const depth = row2 === 2 ? 4 : 6;
    building(mid, z + (row2 === 2 ? 26 : 28), 5 + col % 2, depth, 3 + (row2 + col * 3) % 5, style);
    if (!row2) building(mid, z - 14, 5, 1, 2 + col % 3, (style + 1) % 6);
    for (const side of [-1, 1]) part("palm", mid + side * 16, 3.4, z + 19, 0.55, 6.8, 0.55, (col + row2) % 4);
  }
}
for (let i = firstNorth; i < buildings.length; i++) interior(i);
var roofs = parts.filter((p) => p.kind === "roof");
var lastFlights = parts.filter((p) => p.kind === "stairs" && p.level === buildings[p.building].floors - 2);
for (const flight of lastFlights) {
  const { x, z, w, d, style, building: building2 } = flight;
  const level = flight.level + 1;
  const height = storey + 0.34;
  part("stairs", x, level * storey + height / 2, z, w, height, d, style, level, 0, building2);
  for (const tile of roofs) {
    let keep2 = function(a, b, c, e) {
      if (b - a < 1e-3 || e - c < 1e-3) return;
      const piece = { x: (a + b) / 2, z: (c + e) / 2, w: b - a, d: e - c };
      if (first) Object.assign(tile, piece);
      else part("roof", piece.x, tile.y, piece.z, piece.w, tile.h, piece.d, style, tile.level, 0, building2);
      first = false;
    };
    keep = keep2;
    __name(keep2, "keep");
    if (tile.building !== building2) continue;
    const left = tile.x - 2, right = tile.x + 2, top = tile.z - 2, bottom = tile.z + 2;
    const x0 = Math.max(left, x - w / 2), x1 = Math.min(right, x + w / 2);
    const z0 = Math.max(top, z - d / 2), z1 = Math.min(bottom, z + d / 2);
    if (x0 >= x1 || z0 >= z1) continue;
    let first = true;
    keep2(left, x0, top, bottom);
    keep2(x1, right, top, bottom);
    keep2(x0, x1, top, z0);
    keep2(x0, x1, z1, bottom);
  }
}
var keep;
var buildingParts = buildings.map(() => []);
for (const p of parts) if (p.building >= 0) buildingParts[p.building].push(p);
var steps = 18;
var treads = /* @__PURE__ */ new Map();
for (const p of parts)
  if (p.kind === "stairs") {
    const w = p.w / steps, h = p.h / steps;
    treads.set(
      p.id,
      Array.from({ length: steps }, (_, i) => ({
        x: p.x - p.w / 2 + (i + 0.5) * w,
        y: p.y - p.h / 2 + (i + 0.5) * h,
        z: p.z,
        w,
        h,
        d: p.d
      }))
    );
  }
function stairSteps(p) {
  return treads.get(p.id);
}
__name(stairSteps, "stairSteps");
var radius = 24;
var west2 = -388;
var width = 2 - west2;
var length = 125;
var curve = radius * Math.PI / 2;
var stationDistance = station.stop - west2;
var initialDistance = -32 - west2;
var loop = 2 * (width + length) + 4 * curve;
function railAt(distance) {
  let t = (distance % loop + loop) % loop;
  const arc = /* @__PURE__ */ __name((x, z, a) => ({
    x: x + Math.sin(a) * radius,
    z: z - Math.cos(a) * radius,
    yaw: a + Math.PI / 2
  }), "arc");
  if (t < width) return { x: west2 + t, z: line.z, yaw: Math.PI / 2 };
  if ((t -= width) < curve) return arc(2, -22, t / radius);
  if ((t -= curve) < length) return { x: 26, z: -22 + t, yaw: Math.PI };
  if ((t -= length) < curve) return arc(2, 103, t / radius + Math.PI / 2);
  if ((t -= curve) < width) return { x: 2 - t, z: 127, yaw: -Math.PI / 2 };
  if ((t -= width) < curve) return arc(west2, 103, t / radius + Math.PI);
  if ((t -= curve) < length) return { x: west2 - radius, z: 103 - t, yaw: 0 };
  return arc(west2, -22, (t - length) / radius + Math.PI * 1.5);
}
__name(railAt, "railAt");
var railOffset = 1.21;
function railPose(distance, span = 1) {
  const r = railAt(distance);
  const before = railAt(distance - span / 2), after = railAt(distance + span / 2);
  const dx = Math.cos(r.yaw) * railOffset, dz = Math.sin(r.yaw) * railOffset;
  const left = ground(r.x - dx, r.z - dz, [], true);
  const right = ground(r.x + dx, r.z + dz, [], true);
  const rise = ground(after.x, after.z, [], true) - ground(before.x, before.z, [], true);
  return {
    ...r,
    y: (left + right) / 2,
    pitch: Math.atan2(rise, span),
    roll: Math.atan2(right - left, 2 * railOffset)
  };
}
__name(railPose, "railPose");
var treeRandom = random(470);
var groves = [];
for (let i = 0; i < 60; i++) {
  const cx = bounds.west + 26 + treeRandom() * (mapWidth - 76);
  const cz = bounds.north + 26 + treeRandom() * (mapDepth - 52);
  const grove = [];
  for (let j = 0; j < 11; j++) {
    const x = cx + (treeRandom() - 0.5) * 46, z = cz + (treeRandom() - 0.5) * 46;
    if (x > -422 && z > city.north - 22 && z < 141) continue;
    if (Math.abs(x - city.west) < 14 || x < city.west && Math.abs(z - city.north) < 14) continue;
    const dx = Math.max(circuit.west - x, x - circuit.east) + circuit.radius;
    const dz = Math.max(circuit.north - z, z - circuit.south) + circuit.radius;
    if (Math.abs(Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - circuit.radius) < 14) continue;
    grove.push({ x, y: ground(x, z) - 0.39, z, scale: 0.52 + treeRandom() * 1.3 });
  }
  if (grove.length) groves.push(grove);
}
var pineGrid = /* @__PURE__ */ new Map();
for (const grove of groves)
  for (const { x, y, z, scale } of grove) {
    const trunk = { x, y: y + scale * 2, z, w: 0.78 * scale, h: 4 * scale, d: 0.78 * scale };
    for (let a = Math.floor((x - 1) / 10); a <= Math.floor((x + 1) / 10); a++)
      for (let b = Math.floor((z - 1) / 10); b <= Math.floor((z + 1) / 10); b++) {
        const key = a * 1e3 + b;
        if (!pineGrid.has(key)) pineGrid.set(key, []);
        pineGrid.get(key).push(trunk);
      }
  }
function nearbyPines(x, z) {
  return pineGrid.get(Math.floor(x / 10) * 1e3 + Math.floor(z / 10)) ?? [];
}
__name(nearbyPines, "nearbyPines");

// src/shared/state.ts
function displayName(name) {
  return Array.from(
    name.normalize().replace(/[^\p{L}\p{M}\p{N} _.'-]/gu, "").trim()
  ).slice(0, 16).join("") || "Guest";
}
__name(displayName, "displayName");
var weapons = ["Assault rifle", "Launcher", "Pipe bomb", "Gravity gun", "Attack drone"];
var skinTones = [
  "#ffe0c2",
  "#a9603e",
  "#f4b385",
  "#704333",
  "#ebc5a0",
  "#8e5137",
  "#d68e59",
  "#53352e"
];
var TANK_HP = 1e5;
var BOSS_HP = 2400;
var BUILDING_RESET = 6e5;
var TANK_BLAST = 17;
var NUKE_BLAST = 52;
var NUKE_DUST_MS = 6e4;
var COLLAPSE_DUST_MS = 1e4;
var NUKE_RESPAWN = 3e5;
var CAR_HEIGHT = 1.48;
var crushed = /* @__PURE__ */ __name((b) => b.kind === "car" && !b.hp && b.h < 0.5, "crushed");
var isTank = /* @__PURE__ */ __name((b) => b?.kind === "tank", "isTank");
var isVehicle = /* @__PURE__ */ __name((b) => b?.kind === "car" || b?.kind === "tank", "isVehicle");
var RESPAWN = 3e4;
var RESET = 9e5;
var STEP = 1 / 30;
var MOVE_SCALE = 1.5;
var TRAIN_SPEED = 8;
var MAX_PLAYERS = 8;
var MAX_BOMBS = 8;
var idle = /* @__PURE__ */ __name(() => ({
  move: 0,
  strafe: 0,
  yaw: 0,
  pitch: -0.157,
  weapon: 1,
  fire: false,
  detonate: false,
  jump: false,
  use: false,
  drop: false,
  sprint: false,
  brake: false,
  respawn: false
}), "idle");
function parseInput(data) {
  if (!data || typeof data !== "object") return null;
  const i = data;
  const n = /* @__PURE__ */ __name((v, max = 1) => Number.isFinite(v) ? clamp(v, -max, max) : 0, "n");
  return {
    move: n(i.move),
    strafe: n(i.strafe),
    yaw: n(i.yaw, 1e5),
    pitch: clamp(n(i.pitch, 1.45), -1.45, 1.35),
    weapon: clamp(Math.floor(n(i.weapon, weapons.length)), 1, weapons.length),
    fire: !!i.fire,
    detonate: i.detonate === true,
    jump: !!i.jump,
    use: !!i.use,
    drop: !!i.drop,
    sprint: !!i.sprint,
    brake: !!i.brake,
    respawn: !!i.respawn
  };
}
__name(parseInput, "parseInput");
function body(id, kind, x, y, z, w, h, d, style = 0) {
  return {
    id,
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    style,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    hp: kind === "tank" ? TANK_HP : kind === "boss" ? BOSS_HP : 100,
    grounded: false,
    until: 0,
    owner: 0,
    source: -1,
    holder: 0,
    held: 0,
    ladder: 0,
    ride: 0,
    weapon: 1,
    tires: 0,
    name: "",
    kills: 0,
    aggressor: 0,
    swing: 0,
    cooldown: 0,
    target: 0,
    stun: 0,
    immune: 0,
    spin: 0
  };
}
__name(body, "body");
function hitbox(b) {
  if (!isVehicle(b) && b.kind !== "train") return b;
  const c = Math.abs(Math.cos(b.yaw)), s = Math.abs(Math.sin(b.yaw));
  return { x: b.x, y: b.y, z: b.z, w: c * b.w + s * b.d, h: b.h, d: c * b.d + s * b.w };
}
__name(hitbox, "hitbox");
function camera(state, p, yaw, pitch) {
  const ride = state.bodies.get(p.ride);
  const front = forward(yaw, pitch), right = forward(yaw + Math.PI / 2);
  const inside = !ride && (p.y < tunnel.ceiling || buildings.some(
    (b) => Math.abs(p.x - b.x) < b.w / 2 + 1 && Math.abs(p.z - b.z) < b.d / 2 + 1 && p.y < b.floors * 3.6
  ));
  const length2 = inside ? 3 : isTank(ride) ? 11 : ride?.kind === "car" ? 8 : ride ? 9 : 5.98;
  const shoulder = ride || p.ladder ? 0 : inside ? 0.67 : 1.05;
  const start = {
    x: p.x,
    y: p.y + (inside ? 0.67 : isTank(ride) ? 2.35 : ride?.kind === "car" ? 1.75 : 1.59),
    z: p.z
  };
  let eye = start;
  const obstacles = nearSubway(p.x, p.z, length2 + 1);
  for (const part2 of nearby(p.x, p.z, length2 + 1, start.y, Math.abs(front.y) * length2 + 0.25)) {
    if (state.removed.has(part2.id)) continue;
    if (part2.kind === "stairs") obstacles.push(...stairSteps(part2));
    else obstacles.push(part2);
  }
  for (let t = 0.2; t <= length2 + 0.01; t += 0.2) {
    const pt = add(add(start, front, -t), right, shoulder * Math.min(t / 2, 1));
    if (pt.y < surface(pt.x, pt.z, state.craters, p.y) + 0.22) break;
    let blocked = false;
    for (const b of obstacles) {
      if (Math.abs(pt.x - b.x) < b.w * 0.5 + 0.18 && Math.abs(pt.y - b.y) < b.h * 0.5 + 0.18 && Math.abs(pt.z - b.z) < b.d * 0.5 + 0.18) {
        blocked = true;
        break;
      }
    }
    if (blocked) break;
    eye = pt;
  }
  return { eye, front };
}
__name(camera, "camera");

// src/shared/bombs.ts
var mounts = /* @__PURE__ */ new WeakMap();
function detach(b) {
  mounts.delete(b);
  b.target = 0;
  b.grounded = false;
}
__name(detach, "detach");
function stick(b, mount = {}) {
  mounts.set(b, mount);
  b.vx = b.vy = b.vz = b.pitch = b.roll = 0;
  b.grounded = !!mount.ground;
}
__name(stick, "stick");
function axes(host) {
  const yaw = host.ladder ? -Math.PI / 2 : host.yaw;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pitch = host.kind === "player" || host.kind === "boss" ? 0 : host.pitch;
  const a = Math.cos(pitch), b = Math.sin(pitch), d = Math.cos(host.roll), e = Math.sin(host.roll);
  return [
    { x: c * d - s * b * e, y: a * e, z: s * d + c * b * e },
    { x: -c * e - s * b * d, y: a * d, z: -s * e + c * b * d },
    { x: -s * a, y: -b, z: c * a }
  ];
}
__name(axes, "axes");
function align(b, host, offset, across = false) {
  const [x, y, z] = axes(host);
  Object.assign(b, add(add(add(host, x, offset.x), y, offset.y), z, offset.z));
  const axis = across ? x : z;
  b.yaw = Math.atan2(axis.x, -axis.z);
  b.pitch = Math.asin(axis.y);
  b.vx = host.vx;
  b.vy = host.vy;
  b.vz = host.vz;
}
__name(align, "align");
function followBomb(b, s) {
  const mount = mounts.get(b);
  if (!mount) return false;
  const host = s.bodies.get(b.target);
  if (mount.part !== void 0 && s.removed.has(mount.part) || mount.offset && !host) {
    detach(b);
    return false;
  }
  if (host && mount.offset) {
    align(b, host, mount.offset, mount.across);
  } else if (mount.ground) b.y = surface(b.x, b.z, s.craters, b.y) + b.h / 2;
  return true;
}
__name(followBomb, "followBomb");
function stickFace(b, box, part2, host) {
  const x = b.x - box.x, y = b.y - box.y, z = b.z - box.z;
  const w = (box.w + b.w) / 2, h = (box.h + b.h) / 2, d = (box.d + b.d) / 2;
  if (Math.abs(x) > w + d || Math.abs(z) > w + d || Math.abs(y) > h + d) return false;
  const project = /* @__PURE__ */ __name((axis) => x * axis.x + y * axis.y + z * axis.z, "project");
  const frame = host && axes(host);
  const local = frame ? { x: project(frame[0]), y: project(frame[1]), z: project(frame[2]) } : { x, y, z };
  const dx = w - Math.abs(local.x), dy = h - Math.abs(local.y), dz = d - Math.abs(local.z);
  if (Math.min(dx, dy, dz) < 0) return false;
  const face = dx < dy && dx < dz ? "x" : dy < dz ? "y" : "z";
  local[face] = (local[face] < 0 ? -1 : 1) * (face === "x" ? w : face === "y" ? h : d);
  const across = face === "z";
  if (host) {
    b.target = host.id;
    stick(b, { offset: local, across });
    align(b, host, local, across);
  } else {
    stick(b, { part: part2 });
    b.yaw = across ? Math.PI / 2 : 0;
    Object.assign(b, add(box, local));
  }
  return true;
}
__name(stickFace, "stickFace");

// src/shared/drones.ts
function droneTarget(state, shooter, yaw, pitch) {
  const f = forward(yaw, pitch);
  let best = -Infinity, target;
  for (const p of state.bodies.values()) {
    if (p.kind !== "player" || p.id === shooter.id || p.hp <= 0) continue;
    const d = Math.max(0.01, dist(shooter, p));
    const align2 = ((p.x - shooter.x) * f.x + (p.y - shooter.y) * f.y + (p.z - shooter.z) * f.z) / d;
    const score = align2 - d * 1e-3;
    if (score > best) {
      best = score;
      target = p;
    }
  }
  return target;
}
__name(droneTarget, "droneTarget");
function deployDrone(sim, p) {
  const target = droneTarget(sim, p, p.yaw, p.pitch);
  if (!target || [...sim.bodies.values()].some((b) => b.kind === "drone" && b.owner === p.id)) return;
  const d = sim.create("drone", p.x, p.y + 2.2, p.z, 1.55, 0.76, 1.55);
  d.owner = p.id;
  d.target = target.id;
  d.until = sim.now + 4e4;
  d.hp = 48;
  sim.fx("horn", target);
}
__name(deployDrone, "deployDrone");
function flyDrone(sim, d, dt) {
  const t = sim.bodies.get(d.target);
  if (!t?.hp || t.kind !== "player" || !sim.inputs.has(d.owner) || d.until <= sim.now) {
    sim.bodies.delete(d.id);
    return;
  }
  d.yaw = facing(d, t);
  const distance = dist(d, t);
  const destination = { x: t.x, z: t.z, y: t.y + 0.25 + Math.min(6, Math.max(0, distance - 5) * 0.32) };
  const k = Math.min(1, dt * 13 / Math.max(0.01, dist(d, destination)));
  for (const axis of ["x", "y", "z"]) d[axis] += (destination[axis] - d[axis]) * k;
  const impact = dist(d, t) < 1.6 || d.y - d.h / 2 <= surface(d.x, d.z, sim.craters, d.y) || nearSubway(d.x, d.z, 1).some((wall2) => overlap(d, wall2)) || [...nearby(d.x, d.z, 1)].some((part2) => !sim.removed.has(part2.id) && overlap(d, part2)) || [...sim.bodies.values()].some(
    (b) => b.id !== sim.bodies.get(d.owner)?.ride && ["car", "tank", "boss", "train", "block"].includes(b.kind) && overlap(d, hitbox(b))
  );
  if (impact) sim.hurt(d, 999, d.owner);
}
__name(flyDrone, "flyDrone");

// src/shared/physics.ts
function velocity(b) {
  return Math.hypot(b.vx, b.vz);
}
__name(velocity, "velocity");
function impulse(b, yaw, speed, up) {
  b.vx += Math.sin(yaw) * speed;
  b.vz -= Math.cos(yaw) * speed;
  b.vy = up;
  b.grounded = false;
}
__name(impulse, "impulse");
function drive(b, gas, steer, brake, dt) {
  if (!b.grounded || b.hp <= 0) return;
  if (b.kind === "tank") {
    b.yaw += steer * dt * 1.28;
    const dir = forward(b.yaw);
    const speed2 = mix(
      b.vx * dir.x + b.vz * dir.z,
      brake ? 0 : gas * (gas > 0 ? 19 : 10),
      dt * (brake ? 6 : 1.2)
    );
    b.vx = dir.x * speed2;
    b.vz = dir.z * speed2;
    return;
  }
  const f = forward(b.yaw), side = forward(b.yaw + Math.PI / 2);
  const flats = [1, 2, 4, 8].map((mask) => Number(!!(b.tires & mask)));
  const left = flats[0] + flats[2], right = flats[1] + flats[3], traction = 1 - (left + right) * 0.18;
  let speed = (b.vx * f.x + b.vz * f.z) / MOVE_SCALE;
  const slip = b.vx * side.x + b.vz * side.z;
  const power = speed * gas < 0 ? 27 : gas > 0 ? 16 : 10;
  speed += (power * gas * traction - (0.15 + Math.abs(speed) * 6e-3 + (1 - traction) * 0.85) * speed - 10 * Math.sin(b.pitch)) * dt;
  if (brake) speed *= 1 - 4 * dt;
  speed = clamp(speed, -15, 48);
  const turn = (steer * 0.54 + (right - left) * 0.032) / (1 + 45e-4 * speed ** 2);
  b.yaw += speed * Math.tan(turn) / 2.6 * dt * (brake ? 1.7 : 1);
  b.yaw += b.spin * dt;
  b.spin *= Math.exp(-dt * 3.6);
  const lateral = slip * Math.exp(-dt * (brake ? 1.6 : 11) * traction);
  speed *= MOVE_SCALE;
  b.vx = f.x * speed + side.x * lateral;
  b.vz = f.z * speed + side.z * lateral;
  b.roll = mix(
    b.roll,
    clamp(-slip * 0.04 + steer * speed * 5e-3 + (left - right) * 0.05, -0.32, 0.32),
    dt * 6
  );
}
__name(drive, "drive");
function wheelHeight(b, s) {
  const f = forward(b.yaw), r = forward(b.yaw + Math.PI / 2);
  function wheel(u, v, mask) {
    return surface(b.x + f.x * u + r.x * v, b.z + f.z * u + r.z * v, s.craters, b.y) - (b.tires & mask && !crushed(b) ? 0.15 : 0);
  }
  __name(wheel, "wheel");
  const front = (wheel(1.35, -0.8, 1) + wheel(1.35, 0.8, 2)) * 0.5;
  const rear = (wheel(-1.35, -0.8, 4) + wheel(-1.35, 0.8, 8)) * 0.5;
  return { height: (front + rear) * 0.5, slope: Math.atan2(front - rear, 2.7) };
}
__name(wheelHeight, "wheelHeight");
function contain(b) {
  const { w, d } = hitbox(b);
  const x = clamp(b.x, bounds.west + w / 2 + 0.18, bounds.east - w / 2 - 0.18);
  const z = clamp(b.z, bounds.north + d / 2 + 0.18, bounds.south - d / 2 - 0.18);
  if ((b.x - x) * b.vx > 0) b.vx *= -0.28;
  if ((b.z - z) * b.vz > 0) b.vz *= -0.28;
  b.x = x;
  b.z = z;
}
__name(contain, "contain");
function rampFaces(b, prev, impact) {
  const { w, d } = hitbox(b);
  const floor = prev.y - b.h / 2;
  const stop = /* @__PURE__ */ __name((vel) => {
    if (isVehicle(b) && Math.abs(b[vel]) > 8) impact(-2, Math.abs(b[vel]));
    if (b.kind === "bomb") stick(b);
    b[vel] *= isVehicle(b) ? -0.28 : 0;
  }, "stop");
  for (const r of wedges) {
    if (Math.abs(b.x - r.x) * 2 > r.w + w || b.z + d / 2 < r.back || b.z - d / 2 > r.front) continue;
    if (prev.y + b.h / 2 <= r.base) continue;
    if (prev.z < r.back && b.z > prev.z && floor < r.top(r.back) - 0.16) {
      b.z = r.back - d / 2;
      stop("vz");
    }
    for (const side of [-1, 1]) {
      const edge = r.x + side * (r.w + w) / 2;
      if ((prev.x - r.x) * side < r.w / 2 || (b.x - prev.x) * side >= 0) continue;
      const t = clamp((edge - prev.x) / (b.x - prev.x), 0, 1);
      const z = mix(prev.z, b.z, t);
      if (z + d / 2 <= r.back || z - d / 2 >= r.front || floor >= r.top(z) - 0.18) continue;
      b.x = edge;
      stop("vx");
    }
  }
}
__name(rampFaces, "rampFaces");
var strides = {
  car: 1.6,
  tank: 1.6,
  bomb: 0.16,
  player: 0.42 * MOVE_SCALE
};
function integrate(b, s, dt, onImpact) {
  if (b.kind === "bomb" && followBomb(b, s)) return false;
  const travel = Math.max(velocity(b), Math.abs(b.vy)) * dt;
  const maxTravel = strides[b.kind] ?? 0.42;
  const count = clamp(Math.ceil(travel / maxTravel), 1, 12);
  for (let i = 0; i < count; i++) {
    if (integrateSlice(b, s, dt / count, onImpact)) return true;
    if (b.kind === "bomb" && followBomb(b, s)) break;
  }
  return false;
}
__name(integrate, "integrate");
function integrateSlice(b, s, dt, onImpact) {
  const car = isVehicle(b), projectile = b.kind === "bomb";
  const previous = { x: b.x, y: b.y, z: b.z }, base = b.y - b.h * 0.5;
  const was = b.grounded;
  b.grounded = false;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  contain(b);
  if (projectile && (b.vx * (b.x - previous.x) < 0 || b.vz * (b.z - previous.z) < 0)) {
    stick(b);
    return false;
  }
  rampFaces(b, previous, onImpact);
  if (projectile && followBomb(b, s)) return false;
  b.vy -= 19 * dt;
  b.y += b.vy * dt;
  let landingVy = 0;
  let floor = surface(b.x, b.z, s.craters, b.y);
  if (car) {
    const wheels = wheelHeight(b, s);
    floor = wheels.height;
    if (!was) {
      const dir = forward(b.yaw);
      landingVy = Math.min(0, (b.vx * dir.x + b.vz * dir.z) * Math.tan(wheels.slope));
    }
    if (Math.abs(floor - base) < 0.55) b.pitch = mix(b.pitch, clamp(wheels.slope, -0.8, 0.8), dt * 12);
    else b.pitch = mix(b.pitch, clamp(Math.atan2(b.vy, velocity(b)), -0.75, 0.75), dt * 2);
  }
  if (floor > base + 1.1 && was && !(car && velocity(b) * dt > 1)) {
    b.x = previous.x;
    b.z = previous.z;
    b.vx *= -0.1;
    b.vz *= -0.1;
    floor = base;
  }
  if (projectile) {
    const r = b.w / 2;
    for (const p of nearby(b.x, b.z, r, b.y, b.h / 2)) {
      if (s.removed.has(p.id)) continue;
      if (p.kind === "stairs") {
        for (const tread of stairSteps(p)) if (stickFace(b, tread, p.id)) return false;
      } else if (stickFace(b, p, p.id)) return false;
    }
    for (const wall2 of nearSubway(b.x, b.z, r)) if (stickFace(b, wall2)) return false;
    for (const tree of nearbyPines(b.x, b.z)) if (stickFace(b, tree)) return false;
    const owner = s.bodies.get(b.owner);
    for (const host of s.bodies.values()) {
      if (host.id === b.owner || host.id === owner?.ride || host.ride || host.kind === "bomb" || host.kind === "rocket" || Math.abs(host.x - b.x) > 8 || Math.abs(host.z - b.z) > 8)
        continue;
      if (host.kind === "pad" && b.vy <= 0 && base >= host.y && overlap(b, host)) {
        b.vy = 22;
        b.y = host.y + host.h / 2 + b.h / 2;
        return true;
      }
      if (stickFace(b, host, void 0, host)) return false;
    }
    if (b.y - b.h / 2 <= floor + 0.012) {
      b.y = floor + b.h / 2;
      stick(b, { ground: true });
    }
    return false;
  }
  const shape = hitbox(b);
  function collide(p, id) {
    shape.x = b.x;
    shape.y = b.y;
    shape.z = b.z;
    if (!overlap(shape, p)) return;
    const top = p.y + p.h / 2;
    if (base >= top - 0.34 && b.vy <= 1) {
      floor = Math.max(floor, top);
      return;
    }
    if (previous.y + b.h / 2 <= p.y - p.h / 2 + 0.08 && b.vy > 0) {
      b.vy = 0;
      b.y = p.y - p.h / 2 - b.h / 2;
      return;
    }
    if (id >= 0 && onImpact(id, velocity(b))) return;
    const dx = (shape.w + p.w) * 0.5 - Math.abs(b.x - p.x), dz = (shape.d + p.d) * 0.5 - Math.abs(b.z - p.z);
    const axis = dx < dz ? "x" : "z", v = axis === "x" ? "vx" : "vz";
    const sign = b[axis] >= p[axis] ? 1 : -1;
    b[axis] += sign * Math.min(dx, dz);
    if (b[v] * sign < 0) b[v] *= car ? -0.32 : 0;
  }
  __name(collide, "collide");
  const reach = Math.max(shape.w, shape.d) / 2 + 0.2;
  for (const wall2 of nearSubway(b.x, b.z, reach)) collide(wall2, -1);
  let stepDown = was && !car && Math.abs(floor - base) < 0.34 && (onStairs(previous.x, previous.z) || onTrack(previous.x, previous.z));
  for (const p of nearby(b.x, b.z, reach, b.y, b.h / 2 + 0.32)) {
    if (s.removed.has(p.id)) continue;
    if (p.kind === "stairs") {
      for (const tread of stairSteps(p)) {
        const top = tread.y + tread.h / 2;
        if (was && !car && b.vy <= 0 && Math.abs(top - base) < 0.28 && Math.abs(tread.x - b.x) < (tread.w + b.w) / 2 && Math.abs(tread.z - b.z) < (tread.d + b.d) / 2) {
          stepDown = true;
          floor = Math.max(floor, top);
        } else collide(tread, p.id);
      }
    } else collide(p, p.id);
  }
  if (stepDown && floor < base && b.vy <= 0) b.y = floor + b.h / 2;
  for (const p of s.bodies.values()) {
    if (p === b || p.holder || Math.abs(p.x - b.x) > 7) continue;
    if (p.kind === "block") collide(p, -1);
    else if ((b.kind === "player" || b.kind === "npc" || b.kind === "boss") && (p.kind === "player" || p.kind === "npc" || p.kind === "boss") && p.hp > 0 && b.hp > 0 && !p.ride) {
      collide(p, -1);
    } else if (p.kind === "pad" && Math.abs(p.z - b.z) < (shape.d + p.d) / 2 && Math.abs(p.x - b.x) < (shape.w + p.w) / 2 && base > p.y - 1 && base < p.y + 0.55 && b.vy <= 0 && b.kind !== "pad") {
      b.vy = car ? 18 : 22;
      b.y = p.y + p.h / 2 + b.h / 2;
      return true;
    }
  }
  if (b.y - b.h * 0.5 <= floor + 0.012) {
    b.y = floor + b.h * 0.5;
    b.grounded = true;
    b.vy = car && was ? clamp((floor - base) / dt, -22, 22) : landingVy;
    if (!car || b.hp <= 0) {
      const damp = b.stun ? 0.89 : 0.78;
      b.vx *= damp ** (dt * 30);
      b.vz *= damp ** (dt * 30);
    }
  }
  return false;
}
__name(integrateSlice, "integrateSlice");

// src/shared/weapons.ts
function focus(sim, p, i, limit = 120) {
  const { eye, front } = camera(sim, p, i.yaw, i.pitch);
  return trace(sim, p, eye, front, limit);
}
__name(focus, "focus");
function trace(sim, p, eye, front, limit) {
  let distance = limit, object, part2;
  for (const wall2 of nearSubway(eye.x, eye.z, limit))
    distance = Math.min(distance, rayBox(eye, front, wall2, distance));
  const exclude = sim.bodies.get(p.held);
  for (const b of sim.bodies.values()) {
    if (b === p || b.id === p.ride || b === exclude || b.holder || b.kind === "rocket") continue;
    const t = rayBox(eye, front, hitbox(b), distance);
    if (t < distance) {
      distance = t;
      object = b;
    }
  }
  const tested = /* @__PURE__ */ new Set();
  for (let step = 0; step <= distance + 3; step += 0.55) {
    const v = add(eye, front, step);
    if (step < distance && surface(v.x, v.z, sim.craters, p.y) > v.y) {
      distance = step;
      part2 = object = void 0;
      break;
    }
    if (step % 4 > 0.55) continue;
    for (const b of nearby(v.x, v.z, 4)) {
      if (tested.has(b.id) || sim.removed.has(b.id)) continue;
      tested.add(b.id);
      const t = b.kind === "stairs" ? Math.min(...stairSteps(b).map((step2) => rayBox(eye, front, step2, distance))) : rayBox(eye, front, b, distance);
      if (t < distance) {
        distance = t;
        part2 = b;
        object = void 0;
      }
    }
  }
  return { point: add(eye, front, distance), object, part: part2 };
}
__name(trace, "trace");
function moveHeld(sim, b, p, i) {
  const start = position(b);
  const target = add(
    { ...position(p), y: p.y + 1.1 },
    forward(i.yaw, i.pitch),
    b.kind === "train" ? 11 : p.ride ? 7 : 4.6
  );
  const box = hitbox(b);
  const motion = { x: target.x - b.x, y: target.y - b.y, z: target.z - b.z };
  const reach = Math.max(Math.abs(motion.x), Math.abs(motion.z)) * 0.32 + Math.max(box.w, box.d) / 2;
  const obstacles = nearSubway(b.x, b.z, reach);
  for (const wall2 of nearby(b.x, b.z, reach)) {
    if (sim.removed.has(wall2.id)) continue;
    if (wall2.kind === "stairs") obstacles.push(...stairSteps(wall2));
    else obstacles.push(wall2);
  }
  for (const other of sim.bodies.values())
    if (other !== b && other.kind === "block" && !other.holder) obstacles.push(other);
  function sweep(v) {
    let t = 0.32;
    for (const wall2 of obstacles) {
      const k = rayBox(
        b,
        v,
        {
          x: wall2.x,
          y: wall2.y,
          z: wall2.z,
          w: wall2.w + box.w - 0.02,
          h: wall2.h + box.h - 0.02,
          d: wall2.d + box.d - 0.02
        },
        t
      );
      if (k > 0 && k < t) t = Math.max(0, k - 1e-3);
    }
    Object.assign(b, add(b, v, t));
  }
  __name(sweep, "sweep");
  if (b.kind === "block") {
    const part2 = parts[b.source];
    const slab = part2?.kind === "floor" || part2?.kind === "roof";
    const axes2 = slab ? ["y", "x", "z"] : part2?.side % 2 ? ["x", "z", "y"] : ["z", "x", "y"];
    for (const axis of axes2) {
      const v = { x: 0, y: 0, z: 0 };
      v[axis] = motion[axis];
      if (v[axis]) sweep(v);
    }
  } else sweep(motion);
  b.y = Math.max(b.y, surface(b.x, b.z, sim.craters, b.y) + b.h / 2 + 0.18);
  b.vx = b.vy = b.vz = 0;
  if (b.kind === "train") {
    for (const car of sim.train) {
      if (car === b) continue;
      car.x += b.x - start.x;
      car.y += b.y - start.y;
      car.z += b.z - start.z;
    }
  }
}
__name(moveHeld, "moveHeld");
function release(sim, p, launch) {
  const b = sim.bodies.get(p.held);
  p.held = 0;
  if (!b) return;
  b.holder = 0;
  b.vx = b.vy = b.vz = 0;
  if (launch) {
    const i = sim.inputs.get(p.id);
    impulse(b, i.yaw, 37 * Math.cos(i.pitch), 36 * Math.sin(i.pitch) + 4);
    if (b.kind !== "bomb" && b.kind !== "train") b.owner = p.id;
    if (b.kind === "npc") {
      b.stun = 2;
    }
    sim.fx("launch", b, 1, void 0, "swish");
  } else if (b.kind === "block" || b.kind === "pad") {
    let y = surface(b.x, b.z, sim.craters, b.y);
    for (const v of nearby(b.x, b.z, 3)) {
      const top = v.y + v.h / 2;
      if (!sim.removed.has(v.id) && top <= b.y + 0.4 && Math.abs(b.x - v.x) < (b.w + v.w) / 2 && Math.abs(b.z - v.z) < (b.d + v.d) / 2)
        y = Math.max(y, top);
    }
    for (const v of sim.bodies.values()) {
      if (v === b || v.kind !== "block" || v.y > b.y + 1 || Math.abs(v.x - b.x) > (v.w + b.w) / 2 || Math.abs(v.z - b.z) > (v.d + b.d) / 2)
        continue;
      if (v.y + v.h / 2 >= y) {
        y = v.y + v.h / 2;
        b.x = v.x;
        b.z = v.z;
      }
    }
    b.y = y + b.h / 2;
  }
  if (b.kind === "train") {
    for (const car of sim.train) Object.assign(car, { holder: 0, vx: b.vx, vy: b.vy, vz: b.vz });
    sim.thrownTrain = true;
    sim.derailed = sim.now + 23e3;
    sim.fx("derail", b);
  }
}
__name(release, "release");
function hold(sim, p, b) {
  if (p.held || b.kind === "player" || b.kind === "boss" || b.kind === "drone" || b.holder || [...sim.players()].some((q) => q.ride === b.id))
    return;
  if (b.kind === "train") {
    if ([...sim.players()].some((q) => sim.bodies.get(q.ride)?.kind === "train")) return;
    sim.derailed = 0;
    sim.thrownTrain = false;
    sim.manualSpeed = void 0;
    for (const car of sim.train)
      Object.assign(car, { holder: p.id, owner: 0, grounded: false, vx: 0, vy: 0, vz: 0 });
  }
  if (b.kind === "bomb") detach(b);
  if (b.kind === "npc" && b.hp) alertWitnesses(sim, p, b);
  b.holder = p.id;
  p.held = b.id;
  b.grounded = false;
  if (b.kind === "npc") {
    b.owner = p.id;
    b.stun = 1;
  }
  sim.fx("grab", b);
}
__name(hold, "hold");
function armedBombs(scene, owner) {
  const bombs = [];
  for (const b of scene.bodies.values()) if (b.kind === "bomb" && b.owner === owner) bombs.push(b);
  return bombs;
}
__name(armedBombs, "armedBombs");
function bulletDamage(object, damage) {
  return damage * (isTank(object) ? 0.05 : object.kind === "car" ? 0.1 : 1);
}
__name(bulletDamage, "bulletDamage");
function shoot(sim, p, i) {
  const ride = sim.bodies.get(p.ride);
  const tank = isTank(ride);
  const weapon = tank ? 2 : i.weapon;
  p.cooldown = tank ? 1.25 : [0.105, 0.88, 0.66, 0.32, 0.6][weapon - 1];
  if (p.held) {
    release(sim, p, !tank);
    return;
  }
  if (weapon === 5) {
    deployDrone(sim, p);
    return;
  }
  if (weapon === 3 && armedBombs(sim, p.id).length >= MAX_BOMBS) return;
  const { point, object, part: part2 } = focus(sim, p, i, weapon === 4 ? 28 : 130);
  if (weapon === 4) {
    if (object) hold(sim, p, object);
    else if (part2) {
      sim.breakPart(part2, "grab", p.id);
      const b = sim.create("block", part2.x, part2.y, part2.z, part2.w, part2.h, part2.d, part2.style);
      b.source = part2.id;
      b.until = sim.removed.get(part2.id);
      hold(sim, p, b);
    }
    return;
  }
  if (weapon === 1 || weapon === 2) alertWitnesses(sim, p);
  const from = tank && ride ? add({ ...position(ride), y: ride.y + 0.95 }, forward(i.yaw, i.pitch), 1.4) : add(
    add({ ...position(p), y: p.y + 0.49 }, forward(i.yaw + Math.PI / 2), 0.37),
    forward(i.yaw, i.pitch),
    0.68
  );
  const yaw = facing(from, point), pitch = Math.atan2(point.y - from.y, Math.hypot(point.x - from.x, point.z - from.z));
  if (weapon === 2 || weapon === 3) {
    const rocket = weapon === 2, b = sim.create(rocket ? "rocket" : "bomb", from.x, from.y, from.z, 0.22, 0.22, 0.22, tank ? 1 : 0);
    const v = forward(yaw, pitch + (rocket ? 0 : 0.27)), speed = tank ? 78 : rocket ? 53 : 21;
    b.vx = v.x * speed;
    b.vy = v.y * speed;
    b.vz = v.z * speed;
    b.owner = p.id;
    b.yaw = yaw;
    b.pitch = pitch;
    if (rocket) b.until = sim.now + 3200;
    sim.fx(rocket ? "launch" : "throw", from);
  } else {
    sim.fx("shot", point, 1, from, "rifle");
    if (object) {
      if (object.kind === "car" && point.y < object.y - 0.06) {
        const side = (point.x - object.x) * Math.cos(object.yaw) + (point.z - object.z) * Math.sin(object.yaw);
        const rear = (point.z - object.z) * Math.cos(object.yaw) - (point.x - object.x) * Math.sin(object.yaw);
        object.tires |= (side > 0 ? 2 : 1) * (rear > 0 ? 4 : 1);
      }
      sim.hurt(object, bulletDamage(object, 24), p.id);
      if (object.kind === "npc") impulse(object, yaw, 6, 3);
    }
    if (part2 && sim.rng() < (part2.kind === "crate" ? 0.55 : 0.19)) sim.breakPart(part2, "bullet");
    if (object || part2)
      sim.fx(
        "hit",
        point,
        1,
        void 0,
        object?.kind === "player" || object?.kind === "npc" || object?.kind === "boss" ? "flesh_hit" : void 0
      );
  }
}
__name(shoot, "shoot");

// src/shared/pedestrians.ts
var routes = [];
for (const x of originalStreets) {
  for (const z of [-73, -12, 12, 56, 78]) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.35, z, dx: 0, dz: z === 56 ? 12 : 7 });
  }
}
for (const z of originalAvenues)
  for (const x of [-132, -80, -26]) {
    routes.push({ x, z: z + (z === 87 ? -9.5 : 9.5), dx: 10, dz: 0 });
  }
for (const z of [-164, -104, -64, -13, 16, 55, 98, 151]) {
  routes.push({ x: 38, z, dx: 0, dz: 12 });
}
for (const x of [-244, -180, -114, -66, -9]) {
  routes.push({ x, z: 167, dx: 0, dz: 18 }, { x, z: -305, dx: 0, dz: 20 });
}
for (const z of [-95, -5, 45, 100]) routes.push({ x: -259, z, dx: 10, dz: 0 });
for (const x of westStreets) {
  for (const z of [-64, -9, 14, 55, 72]) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.35, z, dx: 0, dz: 7 });
  }
  for (const z of originalAvenues) routes.push({ x: x + 26.5, z: z + (z === 87 ? -9.5 : 9.5), dx: 10, dz: 0 });
}
for (const z of [-104, 0, 104]) routes.push({ x: -355, z, dx: 12, dz: 0 });
for (const x of [...originalStreets, ...westStreets])
  for (const z of [-57, -1, 23, 41, 65])
    for (const side of [-1, 1]) routes.push({ x: x + side * 7.85, z, dx: 0, dz: 5 });
for (const z of [-88, -61, -27, -9, 8, 25, 47, 70, 90])
  routes.push({ x: 16.5, z, dx: 0, dz: 7 }, { x: 34, z, dx: 0, dz: 7 });
for (const z of northAvenues)
  for (const x of streets) {
    for (const side of [-1, 1]) routes.push({ x: x + side * 9.5, z: z + 31, dx: 0, dz: 9 });
    if (x < 0) routes.push({ x: x + 26.5, z: z + 9.5, dx: 10, dz: 0 });
  }
function pedestrian(id, index, offset = (index * 17 % 21 - 10) / 13) {
  const { x, z, dx, dz } = routes[index];
  const px = x + dx * offset, pz = z + dz * offset;
  const n = body(id, "npc", px, ground(px, pz) + 0.87, pz, 0.68, 1.74, 0.68, index % 7);
  n.source = index;
  n.target = offset < 0 ? 1 : -1;
  n.cooldown = 1;
  return n;
}
__name(pedestrian, "pedestrian");
function sees(sim, n, target) {
  const d = dist(n, target);
  if (!d) return true;
  const direction = { x: target.x - n.x, y: target.y - n.y, z: target.z - n.z };
  const front = forward(n.yaw);
  if (front.x * direction.x + front.z * direction.z < 0) return false;
  const ray = { x: direction.x / d, y: direction.y / d, z: direction.z / d };
  return trace(sim, n, n, ray, d + 0.1).object === target;
}
__name(sees, "sees");
function alertWitnesses(sim, attacker, victim) {
  for (const n of sim.bodies.values()) {
    if (n.kind !== "npc" || !n.hp || n.holder || n.stun || n.id % 3 !== 0 || n === victim) continue;
    if (Math.abs(n.x - attacker.x) > 26 || dist(n, attacker) > (victim ? 26 : 13)) continue;
    if (victim && (dist(n, victim) > 20 || !sees(sim, n, victim))) continue;
    if (n.aggressor !== attacker.id) n.cooldown = 0.42;
    n.aggressor = attacker.id;
    n.until = sim.now + 9e3;
  }
}
__name(alertWitnesses, "alertWitnesses");
function fight(sim, n) {
  const target = sim.bodies.get(n.aggressor);
  if (!target?.hp || sim.now >= n.until || dist(n, target) > 32) {
    n.aggressor = n.swing = 0;
    return false;
  }
  n.yaw = facing(n, target);
  const reach = 1.7 + (target.kind === "boss" ? 2 : 0);
  const distance = Math.hypot(n.x - target.x, n.z - target.z);
  const speed = distance > reach - 0.35 ? 5.8 : 0;
  n.vx = Math.sin(n.yaw) * speed;
  n.vz = -Math.cos(n.yaw) * speed;
  if (distance <= reach && n.cooldown <= 0 && Math.abs(n.y - (target.y - target.h / 2 + 1)) < 1.4 && sees(sim, n, target)) {
    n.cooldown = 1.05;
    n.swing = 0.38;
    sim.fx("hit", target, 1, void 0, "flesh_hit");
    sim.hurt(target, 16, n.id);
  }
  return true;
}
__name(fight, "fight");
function walk(n, dt, sim) {
  n.swing = Math.max(0, n.swing - dt);
  n.stun = Math.max(0, n.stun - dt);
  if (n.stun || !n.hp) return;
  n.cooldown -= dt;
  if (sim && n.aggressor && fight(sim, n)) return;
  const r = routes[n.source];
  if (r) {
    const target = /* @__PURE__ */ __name(() => ({ x: r.x + n.target * r.dx, z: r.z + n.target * r.dz, y: n.y }), "target");
    const destination = target();
    if (Math.hypot(n.x - destination.x, n.z - destination.z) < 0.45 || n.cooldown <= 0 && Math.hypot(n.vx, n.vz) < 0.1) {
      n.target *= -1;
      n.cooldown = 1.2;
    }
    n.yaw = facing(n, target());
  }
  const speed = (1.1 + n.style * 0.09) * MOVE_SCALE;
  n.vx = Math.sin(n.yaw) * speed;
  n.vz = -Math.cos(n.yaw) * speed;
}
__name(walk, "walk");

// src/shared/boss.ts
function marshal(id) {
  const boss = body(id, "boss", -106, 4.6, 32, 4.4, 9.2, 3.5);
  boss.name = "The Marshal";
  return boss;
}
__name(marshal, "marshal");
function hunt(sim, boss, dt) {
  let target;
  let range = 75;
  for (const p of sim.players()) {
    const d = dist(boss, p);
    if (p.hp && p.y > -3 && d < range) {
      target = p;
      range = d;
    }
  }
  boss.vx = boss.vz = 0;
  if (!target) {
    boss.target = 0;
    boss.pitch = 0;
    return;
  }
  if (boss.target !== target.id) {
    boss.target = target.id;
    boss.until = sim.now + 900;
  }
  boss.yaw = facing(boss, target);
  const pivot = add({ ...position(boss), y: boss.y + 0.45 }, forward(boss.yaw + Math.PI / 2), 1.8);
  const aim = facing(pivot, target);
  boss.pitch = Math.atan2(target.y - pivot.y, Math.hypot(target.x - pivot.x, target.z - pivot.z));
  if (range > 9) {
    const dir = forward(boss.yaw);
    boss.vx = dir.x * 3.8;
    boss.vz = dir.z * 3.8;
  }
  boss.cooldown -= dt;
  const elapsed = sim.now - boss.until;
  if (range > 48 || elapsed < 0 || elapsed % 2800 >= 1400 || boss.cooldown > 0) return;
  boss.cooldown = 0.09;
  const spread = /* @__PURE__ */ __name(() => (sim.rng() - 0.5) * 0.038, "spread");
  const direction = forward(aim + spread(), boss.pitch + spread());
  const { point, object } = trace(sim, boss, pivot, direction, 50);
  alertWitnesses(sim, boss);
  sim.fx("shot", point, 1, add(pivot, direction, Math.min(4.5, dist(pivot, point))), "rifle");
  if (object) {
    sim.hurt(object, bulletDamage(object, 4), boss.id);
    sim.fx("hit", point);
  }
}
__name(hunt, "hunt");

// src/shared/spawn.ts
function clear(s, p, radius2) {
  if (opening(p.x, p.z) || nearSubway(p.x, p.z, radius2).some((w) => w.y + w.h / 2 > 0)) return false;
  if (nearby(p.x, p.z, radius2, p.y, radius2).size) return false;
  if (nearbyPines(p.x, p.z).some((t) => Math.hypot(t.x - p.x, t.z - p.z) < radius2 + t.w)) return false;
  if (wedges.some((r) => Math.abs(p.x - r.x) < r.w / 2 + radius2 && Math.abs(p.z - r.z) < r.d / 2 + radius2))
    return false;
  if (s.craters.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.radius + radius2)) return false;
  for (const b of s.bodies.values()) {
    if (Math.abs(b.x - p.x) < 12 && dist(b, p) < radius2 + Math.max(b.w, b.d) * 0.6) return false;
  }
  return true;
}
__name(clear, "clear");
var starts = [];
function candidate(x, z) {
  starts.push({ x, z, y: ground(x, z) + 0.94 });
}
__name(candidate, "candidate");
for (const x of streets)
  for (let z = city.north + 13; z < city.south; z += 4) {
    if (avenues.some((a) => Math.abs(a - z) < 12) || Math.abs(z + 46) < 8) continue;
    if (x > city.west) candidate(x - 10, z);
    if (x < city.east) candidate(x + 10, z);
  }
function playerSpawn(s, previous) {
  const first = Math.floor(Math.random() * starts.length);
  for (let i = 0; i < starts.length; i++) {
    const p = starts[(first + i) % starts.length];
    if ((!previous || dist(p, previous) > 35) && clear(s, p, 1.2)) return p;
  }
  const { x, z } = starts[first];
  return { x, z, y: ground(x, z, s.craters) + 0.94 };
}
__name(playerSpawn, "playerSpawn");

// src/shared/traffic.ts
function circuit2(west3, north2, east2, south2) {
  const lane = 2.85;
  return [
    { x: west3 + lane, z: north2 + lane, y: 0 },
    { x: east2 - lane, z: north2 + lane, y: 0 },
    { x: east2 - lane, z: south2 - lane, y: 0 },
    { x: west3 + lane, z: south2 - lane, y: 0 }
  ];
}
__name(circuit2, "circuit");
var circuits = [
  circuit2(-318, -255, -159, -141),
  circuit2(-159, -255, 0, -141),
  circuit2(-318, -141, -212, -25),
  circuit2(-212, -84, -106, -25),
  circuit2(-318, -25, -159, 87),
  circuit2(-159, -25, 0, 32),
  circuit2(-159, 32, 0, 87)
];
function trafficCar(id, route, leg, fraction, style) {
  const path = circuits[route];
  const start = path[leg], next = (leg + 1) % path.length, end = path[next];
  const car = body(
    id,
    "car",
    mix(start.x, end.x, fraction),
    0.74,
    mix(start.z, end.z, fraction),
    2,
    CAR_HEIGHT,
    4.45,
    style
  );
  car.yaw = facing(start, end);
  car.source = route;
  car.target = next + 1;
  return car;
}
__name(trafficCar, "trafficCar");
function cruise(car, s, dt) {
  if (!car.hp || !car.grounded) return;
  const path = circuits[car.source];
  let end = path[car.target - 1];
  const distance = /* @__PURE__ */ __name((p) => Math.hypot(car.x - p.x, car.z - p.z), "distance");
  if (distance(end) < 6) {
    car.target = car.target % path.length + 1;
    end = path[car.target - 1];
  }
  const start = path[(car.target + path.length - 2) % path.length];
  const aim = {
    x: start.x === end.x ? end.x : car.x + clamp(end.x - car.x, -6, 6),
    z: start.z === end.z ? end.z : car.z + clamp(end.z - car.z, -6, 6),
    y: 0
  };
  const turn = facing(car, aim) - car.yaw;
  const steer = clamp(2.5 * Math.atan2(Math.sin(turn), Math.cos(turn)), -1, 1);
  const dir = forward(car.yaw);
  let speed = distance(end) < 14 || Math.abs(steer) > 0.6 ? 7 : 11;
  for (const b of s.bodies.values()) {
    if (b === car || crushed(b) || b.ride || b.holder || Math.abs(car.y - b.y) > 2 || Math.abs(car.x - b.x) > 14)
      continue;
    if (!isVehicle(b) && b.kind !== "boss" && b.kind !== "block" && b.kind !== "player" && b.kind !== "npc")
      continue;
    const dx = b.x - car.x, dz = b.z - car.z;
    const ahead = dx * dir.x + dz * dir.z;
    if (ahead <= 0 || ahead > 14 || Math.abs(dx * dir.z - dz * dir.x) > 2.1) continue;
    speed = Math.min(speed, Math.max(0, (ahead - (isVehicle(b) ? 5 : 3)) * 1.4));
  }
  drive(car, clamp((speed - velocity(car)) * 0.4, 0, 1), steer, velocity(car) > speed + 0.3, dt);
}
__name(cruise, "cruise");

// src/shared/nuke.ts
var hideouts = buildings.filter((b) => b.d >= 16).map((b, id) => ({ id, x: b.x + b.w / 2 - 2, y: 1, z: b.z - b.d / 2 + 2 }));
var pickupRadius = 1.65;
function hideNuke(s) {
  const last = s.usedNukeHideouts.at(-1);
  const players = [...s.players()];
  const other = hideouts.filter((p) => p.id !== last);
  const open = other.filter(
    (p) => clear(s, p, 0.9) && !players.some((player) => player.hp && dist(player, p) < pickupRadius)
  );
  const available = open.length ? open : other;
  const unused = available.filter((p) => !s.usedNukeHideouts.includes(p.id));
  if (!unused.length) s.usedNukeHideouts = [];
  const pool = unused.length ? unused : available;
  const spot = pool[Math.floor(Math.random() * pool.length)];
  return { ...position(spot), target: 0, owner: 0, remaining: 0 };
}
__name(hideNuke, "hideNuke");
function updateNuke(s) {
  if (s.marshalNuke?.target) return updateToken(s, true);
  updateToken(s, false);
  if (!s.nuke?.target) updateToken(s, true);
}
__name(updateNuke, "updateNuke");
function cancelStrike(s, id) {
  if (s.nuke?.target === id || s.nuke?.owner === id) s.nuke = hideNuke(s);
  if (s.marshalNuke?.target === id || s.marshalNuke?.owner === id)
    s.marshalNuke = s.marshalDrop && { ...s.marshalDrop };
}
__name(cancelStrike, "cancelStrike");
function updateToken(s, dropped) {
  const n = dropped ? s.marshalNuke : s.nuke;
  if (!n) return;
  if (!n.target) {
    let owner;
    for (const p of s.players())
      if (p.hp && dist(p, n) < pickupRadius) {
        owner = p;
        break;
      }
    if (!owner) return;
    let target2;
    for (const p of s.players()) {
      if (!p.hp || p === owner) continue;
      if (!target2 || dist(owner, p) < dist(owner, target2)) target2 = p;
    }
    if (!target2) return;
    if (!dropped) s.usedNukeHideouts.push(hideouts.findIndex((p) => p.x === n.x && p.z === n.z));
    n.owner = owner.id;
    n.target = target2.id;
    s.launchAt = s.now + 3e3;
  }
  const target = s.bodies.get(n.target);
  if (!target?.hp || !s.inputs.has(n.owner)) {
    cancelStrike(s, n.target);
    return;
  }
  Object.assign(n, position(target));
  n.remaining = Math.round(s.launchAt - s.now);
  if (n.remaining > 0) return;
  if (dropped) s.marshalNuke = s.marshalDrop = void 0;
  else {
    s.nuke = void 0;
    s.nukeReady = s.now + NUKE_RESPAWN;
  }
  s.explode(n, NUKE_BLAST, n.owner, 2);
}
__name(updateToken, "updateToken");
function levelBuildings(s, at) {
  s.clouds.push({
    ...position(at),
    y: ground(at.x, at.z),
    radius: NUKE_BLAST,
    height: 19,
    building: -1,
    start: s.now
  });
  for (const [id, b] of buildings.entries()) {
    const dx = Math.max(0, Math.abs(at.x - b.x) - b.w / 2);
    const dz = Math.max(0, Math.abs(at.z - b.z) - b.d / 2);
    if (Math.hypot(dx, dz) > NUKE_BLAST) continue;
    const panels = buildingParts[id];
    if (panels.some((p) => !s.removed.has(p.id))) s.collapseDust(id);
    for (const p of panels) {
      s.removed.set(p.id, s.now + BUILDING_RESET);
      s.falling.delete(p.id);
      s.landing.delete(p.id);
      s.fallOwners.delete(p.id);
    }
  }
}
__name(levelBuildings, "levelBuildings");

// src/shared/structures.ts
function adjacent(a, b) {
  const x = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
  const z = (a.d + b.d) / 2 - Math.abs(a.z - b.z);
  return x >= -1e-3 && z >= -1e-3 && (x > 0.01 || z > 0.01);
}
__name(adjacent, "adjacent");
function unsupported(id, removed) {
  const active = buildingParts[id].filter((p) => !removed.has(p.id));
  const loose = [];
  let supports = [];
  const decks = [];
  function supported(group, below, grounded) {
    if (grounded) return group;
    const stable = group.filter((a) => below.some((b) => adjacent(a, b)));
    const pending = new Set(group);
    for (const p of stable) pending.delete(p);
    for (const p of stable) {
      for (const q of pending)
        if (adjacent(p, q)) {
          stable.push(q);
          pending.delete(q);
        }
    }
    loose.push(...pending);
    return stable;
  }
  __name(supported, "supported");
  for (let level = 0; level <= buildings[id].floors; level++) {
    const row2 = active.filter((p) => p.level === level);
    const deck = supported(
      row2.filter((p) => p.kind === "floor" || p.kind === "roof"),
      supports,
      level === 0
    );
    decks.push(deck);
    const walls = supported(
      row2.filter((p) => p.kind === "wall"),
      [...deck, ...supports],
      level === 0
    );
    for (const p of row2) if (p.kind === "entry" && !walls.some((q) => adjacent(p, q))) loose.push(p);
    const b = buildings[id];
    const balanced = [-1, 1].every(
      (sign) => walls.some((p) => sign * (p.x - b.x) + p.w / 2 >= -1) && walls.some((p) => sign * (p.z - b.z) + p.d / 2 >= -1)
    );
    supports = balanced ? walls : [];
  }
  for (const stair of active)
    if (stair.kind === "stairs") {
      const attached = [-1, 1].every((sign) => {
        const x = stair.x + sign * stair.w / 2;
        return decks[stair.level + (sign > 0 ? 1 : 0)].some(
          (p) => Math.abs(x - p.x) <= p.w / 2 + 1e-3 && Math.abs(stair.z - p.z) < (stair.d + p.d) / 2 - 1e-3
        );
      });
      if (!attached) loose.push(stair);
    }
  return loose;
}
__name(unsupported, "unsupported");
function collapse(sim, id) {
  const loose = unsupported(id, sim.removed);
  if (loose.length > 3) {
    sim.fx("debris", loose[0], 2, void 0, "collapse");
    sim.collapseDust(id);
  }
  for (const p of loose) {
    sim.removed.set(p.id, sim.now + BUILDING_RESET);
    sim.falling.set(p.id, 0);
    sim.fallOwners.set(p.id, sim.damageOwners.get(id) ?? 0);
  }
  for (const p of loose) {
    let base = ground(p.x, p.z, sim.craters);
    for (const q of buildingParts[id])
      if (q.kind === "floor" && !sim.removed.has(q.id) && q.level <= p.level && adjacent(p, q))
        base = Math.max(base, q.y + q.h / 2);
    sim.landing.set(p.id, base);
  }
  let until = 0;
  for (const p of buildingParts[id]) until = Math.max(until, sim.removed.get(p.id) ?? 0);
  for (const p of buildingParts[id]) if (sim.removed.has(p.id)) sim.removed.set(p.id, until);
}
__name(collapse, "collapse");
function dropPanels(sim, dt) {
  for (const [id, drop] of sim.falling) {
    const p = parts[id];
    const next = (Math.sqrt(drop) + Math.sqrt(19 / 2) * dt) ** 2;
    const bottom = p.y - p.h / 2;
    const base = sim.landing.get(id) ?? 0;
    if (next > 0.4)
      for (const b of sim.bodies.values()) {
        if (!b.hp || b.ride || b.holder || !(b.kind === "player" || b.kind === "npc" || isVehicle(b)))
          continue;
        if (Math.abs(b.x - p.x) > (b.w + p.w) / 2 || Math.abs(b.z - p.z) > (b.d + p.d) / 2) continue;
        const top = b.y + b.h / 2;
        if (bottom - drop >= top && bottom - next <= top)
          sim.hurt(b, Math.min(120, next * 22), sim.fallOwners.get(id) ?? 0);
      }
    if (bottom - next > base) sim.falling.set(id, next);
    else {
      sim.falling.delete(id);
      sim.landing.delete(id);
      sim.fallOwners.delete(id);
      if (id % 4 === 0 && sim.effects.length < 80) sim.fx("debris", { x: p.x, y: base + 0.2, z: p.z });
    }
  }
}
__name(dropPanels, "dropPanels");
function ladderNear(s, p) {
  if (p.ride || p.held || p.ladder || p.hp <= 0) return 0;
  const index = ladders.findIndex((l) => {
    const feet = p.y - p.h / 2;
    const roof2 = Math.abs(feet - l.top) < 0.5;
    return Math.abs(p.z - l.z) < 0.85 && p.x > l.x - (roof2 ? 1.65 : 0.55) && p.x < l.x + 0.8 && (roof2 || Math.abs(feet - ground(l.x, l.z, s.craters)) < 0.55) && !l.anchors.some((id) => s.removed.has(id));
  });
  return index + 1;
}
__name(ladderNear, "ladderNear");
var climbAxes = /* @__PURE__ */ new WeakMap();
function climb(s, p, i, dt) {
  if (!p.ladder) {
    if (i.jump || p.vy > 0 || !i.use && !i.move && !i.strafe) return false;
    const id = ladderNear(s, p);
    if (!id) return false;
    const l2 = ladders[id - 1];
    if (i.use) {
      climbAxes.set(p, { move: 1, strafe: 0 });
      i.use = false;
    } else {
      const direction = p.y > l2.top ? -1 : 1;
      const dx = i.move * Math.sin(i.yaw) + i.strafe * Math.cos(i.yaw);
      const dz = i.strafe * Math.sin(i.yaw) - i.move * Math.cos(i.yaw);
      const fromSide = direction > 0 && Math.abs(p.x - l2.x) < 0.4 && Math.abs(dx) < 0.1 && Math.abs(dz) > 0.1 && dz * (l2.z - p.z) >= 0;
      if (dx * direction >= -0.1 && !fromSide) return false;
      const scale = direction / Math.hypot(i.move, i.strafe);
      climbAxes.set(p, { move: i.move * scale, strafe: i.strafe * scale });
    }
    p.ladder = id;
  }
  const l = ladders[p.ladder - 1];
  if (i.use || i.jump || l.anchors.some((id) => s.removed.has(id))) {
    p.ladder = 0;
    p.vx = 4;
    p.vy = i.jump ? 6 : 0;
    i.jump = i.use = false;
    return false;
  }
  const axis = climbAxes.get(p) ?? { move: 1, strafe: 0 };
  const speed = Math.max(-1, Math.min(1, i.move * axis.move + i.strafe * axis.strafe));
  p.x = l.x;
  p.z = l.z;
  p.vx = p.vz = 0;
  p.vy = speed * 4.8;
  p.y += p.vy * dt;
  p.grounded = false;
  const feet = p.y - p.h / 2;
  if (feet >= l.top && speed > 0 || feet <= ground(l.x, l.z, s.craters) && speed < 0) {
    p.x += speed > 0 ? -1.45 : 0.7;
    p.y = (speed > 0 ? l.top : ground(p.x, p.z, s.craters)) + p.h / 2;
    p.ladder = 0;
    p.vy = 0;
    p.grounded = true;
  }
  return true;
}
__name(climb, "climb");

// src/shared/train.ts
var rail = Array.from({ length: Math.ceil(loop) }, (_, d) => railPose(d));
var spacing = 12.1;
function trackContact(sim) {
  if (sim.derailed - sim.now > 22500 && !sim.thrownTrain) return;
  for (const car of sim.train) {
    if (sim.thrownTrain && car.vy > 1) continue;
    const offset = car.style * spacing;
    if (!sim.thrownTrain && offset) {
      const original = railPose(sim.distance - offset);
      if (Math.hypot(car.x - original.x, car.z - original.z) < 3) continue;
    }
    let best = 2.25 ** 2, match;
    for (let d = 0; d < rail.length; d++) {
      const r = rail[d];
      if (Math.abs(car.x - r.x) > 2.25 || Math.abs(car.y - car.h / 2 - r.y) > 1.25) continue;
      const distance = (car.x - r.x) ** 2 + (car.z - r.z) ** 2;
      if (distance < best) {
        best = distance;
        match = d;
      }
    }
    if (match !== void 0) return (match + offset) % loop;
  }
}
__name(trackContact, "trackContact");
var boarding = /* @__PURE__ */ new WeakMap();
function bounceOntoRoof(p, car, now) {
  const jump = boarding.get(p);
  if (!jump) return;
  const t = clamp((now - jump.start) / 850, 0, 1);
  const slide = Math.max(0, 1 - 2 * t) ** 2;
  p.x += jump.dx * slide;
  p.z += jump.dz * slide;
  p.y += 7 * t * (1 - t) - jump.rise * slide;
  p.vy += (7 * (1 - 2 * t) + 4 * jump.rise * Math.max(0, 1 - 2 * t)) / 0.85;
  if (t === 1) {
    boarding.delete(p);
    p.vy = car.vy;
  }
}
__name(bounceOntoRoof, "bounceOntoRoof");
function moveTrain(sim, dt) {
  const engine = sim.train[0];
  if (engine.holder) return;
  const contact = sim.derailed ? trackContact(sim) : void 0;
  const rejoining = sim.derailed && (contact !== void 0 || sim.now >= sim.derailed);
  if (contact !== void 0) {
    sim.distance = contact;
    sim.stationUntil = 0;
  }
  if (rejoining) {
    sim.derailed = 0;
    sim.thrownTrain = false;
  }
  const riders = [...sim.players()].filter((p) => p.hp && sim.bodies.get(p.ride)?.kind === "train");
  const driver = sim.derailed ? void 0 : riders.find((p) => p.id === engine.owner) ?? riders[0];
  for (const car of sim.train) car.owner = driver?.id ?? 0;
  if (!driver) sim.manualSpeed = void 0;
  else {
    const throttle = sim.inputs.get(driver.id).move;
    if (throttle) {
      const current = sim.manualSpeed ?? Math.hypot(engine.vx, engine.vz);
      sim.manualSpeed = clamp(current + throttle * dt * 7, 0, 32);
      sim.stationUntil = 0;
    }
  }
  if (sim.manualSpeed !== void 0) {
    sim.distance = (sim.distance + dt * sim.manualSpeed) % loop;
  } else if (!sim.derailed && sim.now >= sim.stationUntil) {
    const remaining = (stationDistance - sim.distance + loop) % loop;
    const approach = remaining > 0 ? Math.sqrt(4 * remaining) : TRAIN_SPEED;
    const departure = sim.stationUntil ? 2 * (sim.now - sim.stationUntil) / 1e3 : TRAIN_SPEED;
    const advance = dt * Math.min(TRAIN_SPEED, approach, departure);
    if (remaining > 0 && advance >= remaining) {
      sim.distance = stationDistance;
      sim.stationUntil = sim.now + 1e4;
    } else sim.distance = (sim.distance + advance) % loop;
  }
  const enclosed = sim.derailed && sim.train.some((car) => inTunnel(car.x, car.z) && car.y < 0);
  for (const b of sim.train) {
    const prev = position(b);
    if (sim.thrownTrain) {
      integrate(b, sim, dt, (id) => id >= 0 && sim.breakPart(parts[id], "train", b.owner));
    } else if (!sim.derailed || enclosed) {
      const r = railPose(sim.distance - b.style * spacing, 9);
      Object.assign(b, r);
      b.y += 2;
      if (enclosed) {
        const elapsed = 23 - (sim.derailed - sim.now) / 1e3;
        b.roll += 0.32 * Math.sin(6 * elapsed + b.style) * Math.exp(-elapsed * 0.32);
        b.z += 0.4 * Math.sin(elapsed * 1.5) * Math.exp(-elapsed * 0.25);
      }
    } else {
      const t = (sim.derailed - sim.now) / 1e3;
      if (b === engine) {
        b.yaw += dt * (Math.sin(t * 2.1) * 1.95 + Math.cos(t * 4) * 1.1);
        if (b.x > 24 || b.x < -320 || Math.abs(b.z) > 114)
          b.yaw = angle(b.yaw, facing(b, { x: -80, y: 0, z: 12 }), 0.1);
        Object.assign(b, add(b, forward(b.yaw), dt * 24));
      } else {
        const link = sim.train[b.style - 1];
        b.yaw = facing(b, link);
        Object.assign(b, add(position(link), forward(b.yaw), -11.6));
      }
      b.roll = 0.32 * Math.sin(t * 6 + b.style);
      b.y = ground(b.x, b.z) + 2 + Math.max(0, t - 21) * 2;
    }
    if (rejoining) b.vx = b.vy = b.vz = 0;
    else if (dt && !sim.thrownTrain) {
      b.vx = (b.x - prev.x) / dt;
      b.vy = (b.y - prev.y) / dt;
      b.vz = (b.z - prev.z) / dt;
    }
    const box = hitbox(b);
    for (const obj of sim.bodies.values()) {
      if (obj.kind === "train" || obj.kind === "bomb" || obj.ride || obj.holder || Math.abs(obj.x - b.x) > 11 || !overlap(box, hitbox(obj)))
        continue;
      if (obj.kind === "pad" && !sim.derailed) {
        sim.derailed = sim.now + 23e3;
        engine.yaw += 0.56;
        sim.fx("derail", b);
      }
      if (obj.kind === "player") {
        if (!obj.hp) continue;
        const roof2 = b.y + b.h / 2;
        if (obj.y > roof2 + 0.32 && obj.vy > 0) continue;
        obj.ladder = 0;
        obj.ride = b.id;
        if (obj.y < roof2 + 0.32) {
          boarding.set(obj, {
            start: sim.now,
            rise: roof2 + obj.h / 2 - obj.y,
            dx: obj.x - b.x,
            dz: obj.z - b.z
          });
          sim.fx("bounce", obj);
        }
        continue;
      }
      const side = (obj.x - b.x) * Math.cos(b.yaw) + (obj.z - b.z) * Math.sin(b.yaw);
      const dir = b.yaw + (side > 0 ? 1 : -1) * Math.PI / 2;
      impulse(obj, dir, 28, 11);
      Object.assign(obj, add(obj, forward(dir), 2));
      sim.hurt(obj, 9999, b.id, "train");
    }
    for (const p of nearby(b.x, b.z, 7)) if (overlap(box, p)) sim.breakPart(p, "train", b.owner);
  }
}
__name(moveTrain, "moveTrain");

// src/shared/simulation.ts
var placements = [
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
  [-6, -77, 6, Math.PI]
];
var Simulation = class {
  static {
    __name(this, "Simulation");
  }
  bodies = /* @__PURE__ */ new Map();
  removed = /* @__PURE__ */ new Map();
  falling = /* @__PURE__ */ new Map();
  landing = /* @__PURE__ */ new Map();
  damaged = /* @__PURE__ */ new Set();
  damageOwners = /* @__PURE__ */ new Map();
  fallOwners = /* @__PURE__ */ new Map();
  clouds = [];
  eliminations = [];
  marshalDrop;
  marshalNuke;
  craters = [];
  effects = [];
  inputs = /* @__PURE__ */ new Map();
  queuedFire = /* @__PURE__ */ new Set();
  rng = random(1003);
  now;
  seq = 0;
  distance = initialDistance;
  thrownTrain = false;
  bossReturnsAt = 0;
  manualSpeed;
  nuke;
  launchAt = 0;
  nukeReady = 0;
  usedNukeHideouts = [];
  stationUntil = 0;
  derailed = 0;
  train = [];
  constructor(now = Date.now(), save) {
    this.now = now;
    if (save && [1, 2, 3, 4].includes(save.version)) {
      this.seq = save.seq;
      this.clouds = save.clouds?.slice() ?? [];
      if (save.marshalDrop) {
        this.marshalDrop = save.marshalDrop;
        this.marshalNuke = { ...save.marshalDrop };
      }
      this.thrownTrain = !!save.thrownTrain;
      this.bossReturnsAt = save.bossReturnsAt ?? 0;
      this.nukeReady = save.nukeReady ?? 0;
      this.nuke = save.pickup && { ...save.pickup };
      this.usedNukeHideouts = save.usedNukeHideouts?.slice() ?? [];
      if (!save.usedNukeHideouts && !this.nuke && this.nukeReady) this.nukeReady += NUKE_RESPAWN - 9e4;
      this.distance = save.version === 1 ? initialDistance : save.distance;
      this.stationUntil = save.stationUntil ?? 0;
      this.derailed = save.derailed;
      this.removed = new Map(save.removed);
      if (save.version < 3) {
        for (const [id, until] of this.removed)
          if (parts[id]?.building >= 0) this.removed.set(id, until - RESET + BUILDING_RESET);
      }
      this.craters = save.craters;
      let count = 0;
      for (const b of save.bodies) {
        if (b.kind === "drone" || b.kind === "bomb") continue;
        b.grounded = false;
        if (b.kind === "pad" && b.x === 16 && b.z === 98) b.x = 20;
        if (b.kind === "pad" && b.x === -96 && b.z === 18) b.x = -94;
        b.ladder = 0;
        b.kills = b.aggressor = b.swing = 0;
        contain(b);
        b.target ??= 0;
        if (save.version < 3 && b.kind === "block" && parts[b.source]?.building >= 0)
          b.until -= RESET - BUILDING_RESET;
        if (save.version < 4) {
          if (!b.hp && isVehicle(b)) b.until += RESPAWN - RESET;
          if (b.kind === "car" && b.x === -11 && b.z === 36) b.z = 38.5;
          if (b.kind === "pad" && Math.abs(b.x + 5.1) < 0.1 && Math.abs(b.z - 22.9) < 0.1) b.x = -10;
          if (b.kind === "npc" && b.hp && b.z < -120 && routes[count])
            Object.assign(b, pedestrian(b.id, count));
        }
        if (b.kind === "npc") {
          if (b.hp > 0 && !routes[b.source] && routes[count]) Object.assign(b, pedestrian(b.id, count));
          count++;
        }
        this.bodies.set(b.id, b);
        if (b.kind === "train") this.train.push(b);
      }
      if (save.version === 1) this.westCars();
      if (save.version < 4) this.expandFleet();
      this.populate(count);
      this.restore();
      for (const id of this.removed.keys()) if (parts[id]?.building >= 0) this.damaged.add(parts[id].building);
      this.resolveSupport();
      return;
    }
    for (const [x, z, c, yaw] of placements) {
      const b = this.create("car", x, 0.74, z, 2, CAR_HEIGHT, 4.45, c);
      b.yaw = yaw;
    }
    for (const [x, z] of [
      [13, -6],
      [-9, 14],
      [19, 12],
      [-40, 41],
      [-19, -36],
      [-94, 18],
      [20, 98],
      [-149, -13],
      [-118, 113]
    ]) {
      this.create("pad", x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8);
    }
    for (let i = 0; i < 9; i++) {
      const x = -150 + this.rng() * 164, z = -110 + this.rng() * 220;
      if (Math.abs(x) > 8 && nearby(x, z, 2).size === 0)
        this.create("pad", x, ground(x, z) + 0.21, z, 2.8, 0.42, 2.8);
    }
    this.westCars();
    this.expandFleet();
    this.nuke = hideNuke(this);
    this.populate(0);
    for (let i = 0; i < 5; i++) this.train.push(this.create("train", 0, 2, 0, 3.65, 4, 11.8, i));
    moveTrain(this, 0);
  }
  westCars() {
    for (const x of westStreets) {
      for (const [side, z, style] of [
        [1, -64, 3],
        [-1, -7, 5],
        [1, 18, 1],
        [-1, 50, 0],
        [1, 71, 4]
      ]) {
        const car = this.create("car", x + side * 6, 0.74, z, 2, CAR_HEIGHT, 4.45, style);
        car.yaw = side > 0 ? 0 : Math.PI;
      }
    }
  }
  expandFleet() {
    for (const [i, x] of streets.entries()) {
      for (const [j, z] of northAvenues.entries()) {
        const side = (i + j) % 2 ? -1 : 1;
        const spot = { x: x + side * 6, y: 0.74, z: z + 24 };
        if (!clear(this, spot, 2)) continue;
        const car = this.create("car", spot.x, spot.y, spot.z, 2, CAR_HEIGHT, 4.45, (i + j) % 7);
        car.yaw = side === 1 ? 0 : Math.PI;
      }
    }
    if (![...this.bodies.values()].some(isTank))
      for (const [x, z] of [
        [-312, 3],
        [-100, -213],
        [-206, -158]
      ])
        this.create("tank", x, 1.35, z, 3.5, 2.7, 6);
    for (const route of circuits.keys()) {
      for (let leg = 0; leg < 4; leg++) {
        for (const fraction of [0.26, 0.74]) {
          const car = trafficCar(++this.seq, route, leg, fraction, this.seq % 7);
          this.bodies.set(car.id, car);
        }
      }
    }
  }
  spawnBoss() {
    this.bossReturnsAt = 0;
    const boss = marshal(++this.seq);
    this.bodies.set(boss.id, boss);
  }
  populate(start) {
    if (!this.bossReturnsAt && ![...this.bodies.values()].some((b) => b.kind === "boss")) this.spawnBoss();
    for (let i = start; i < routes.length; i++) {
      const n = pedestrian(++this.seq, i);
      this.bodies.set(n.id, n);
    }
  }
  save() {
    return {
      version: 4,
      clouds: this.clouds.slice(),
      marshalDrop: this.marshalDrop,
      thrownTrain: this.thrownTrain,
      bossReturnsAt: this.bossReturnsAt,
      nukeReady: this.nukeReady,
      usedNukeHideouts: this.usedNukeHideouts.slice(),
      pickup: this.nuke && !this.nuke.target ? { ...this.nuke } : void 0,
      seq: this.seq,
      distance: this.distance,
      stationUntil: this.stationUntil,
      derailed: this.derailed,
      removed: [...this.removed],
      craters: this.craters,
      bodies: [...this.bodies.values()].filter((b) => b.kind !== "player" && b.kind !== "drone" && b.kind !== "bomb").map((b) => ({ ...b, holder: 0, ride: 0, owner: 0 }))
    };
  }
  create(kind, x, y, z, w, h, d, style = 0) {
    const b = body(++this.seq, kind, x, y, z, w, h, d, style);
    this.bodies.set(b.id, b);
    return b;
  }
  join(name, tone = -1) {
    const spawn = playerSpawn(this), p = this.create(
      "player",
      spawn.x,
      spawn.y,
      spawn.z,
      0.72,
      1.88,
      0.72,
      Number.isInteger(tone) && tone >= 0 && tone < skinTones.length ? tone : this.seq % skinTones.length
    );
    p.name = name;
    p.immune = 3;
    this.inputs.set(p.id, idle());
    return p.id;
  }
  leave(id) {
    const p = this.bodies.get(id);
    if (p) release(this, p, false);
    this.bodies.delete(id);
    this.inputs.delete(id);
    this.clearBombs(id, false);
    for (const b of this.bodies.values())
      if (b.kind === "drone" && (b.owner === id || b.target === id)) this.bodies.delete(b.id);
    this.queuedFire.delete(id);
    cancelStrike(this, id);
  }
  input(id, i) {
    const old = this.inputs.get(id);
    if (!old) return;
    if (i.fire && !old.fire) this.queuedFire.add(id);
    for (const k of ["jump", "use", "drop", "respawn", "detonate"]) i[k] ||= old[k];
    this.inputs.set(id, i);
  }
  clearBombs(owner, detonate) {
    const bombs = armedBombs(this, owner);
    for (const b of bombs) {
      const holder = this.bodies.get(b.holder);
      if (holder) holder.held = 0;
      this.bodies.delete(b.id);
    }
    if (detonate)
      for (const b of bombs) {
        followBomb(b, this);
        this.explode(b, 8, owner);
      }
  }
  fx(type, p, scale = 1, from, sound) {
    this.effects.push({ type, sound, ...position(p), scale, from: from && position(from) });
  }
  resolveSupport() {
    for (const id of this.damaged) collapse(this, id);
    this.damaged.clear();
    this.damageOwners.clear();
  }
  collapseDust(id) {
    const b = buildings[id];
    this.clouds = this.clouds.filter((c) => c.building !== id);
    this.clouds.push({
      x: b.x,
      y: 0,
      z: b.z,
      radius: Math.hypot(b.w, b.d) / 2 + 3,
      height: b.floors * storey + 3,
      building: id,
      start: this.now
    });
  }
  breakPart(p, cause, owner = 0) {
    if (this.removed.has(p.id) || p.building >= 0 && (cause === "bullet" || cause === "impact"))
      return false;
    if (p.building >= 0) {
      this.damaged.add(p.building);
      this.damageOwners.set(p.building, owner);
    }
    this.removed.set(p.id, this.now + (p.building >= 0 ? BUILDING_RESET : RESET));
    if (cause !== "grab" && this.effects.length < 80) this.fx("debris", p, p.kind === "wall" ? 2 : 1);
    return true;
  }
  crush(b, part2) {
    if (part2.building < 0) return this.breakPart(part2, "impact");
    if (b.kind === "boss") {
      for (const wall2 of buildingParts[part2.building])
        if (!wall2.level && wall2.kind === "wall") this.breakPart(wall2, "crush");
    }
    this.breakPart(part2, "crush", b.owner);
    return true;
  }
  hurt(b, amount, owner, cause = "normal", protectedCar = 0) {
    const force = cause === "train";
    if (b.kind === "block" && parts[b.source]?.building >= 0) {
      if (cause === "normal") return;
      amount = b.hp;
    }
    if (b.kind === "bomb") return;
    if (b.kind === "train" || b.hp <= 0 || b.kind === "pad" || b.kind === "player" && (owner === b.id || !force && b.immune > 0))
      return;
    if (amount <= 0) return;
    if (b.kind === "npc" || b.kind === "player" || b.kind === "boss") {
      const attacker = this.bodies.get(owner);
      if (attacker?.kind === "player" || attacker?.kind === "boss") alertWitnesses(this, attacker, b);
    }
    b.hp = b.kind === "npc" ? 0 : b.hp - amount;
    if (b.hp > 0) return;
    b.hp = 0;
    if (b.holder) {
      const p = this.bodies.get(b.holder);
      if (p) release(this, p, false);
    }
    if (b.kind === "player") {
      const killer = this.bodies.get(owner);
      if (killer?.kind === "player") {
        killer.kills++;
        this.eliminations.push({ killer: owner, victim: b.id, killerName: killer.name, victimName: b.name });
      }
      release(this, b, false);
      b.ride = b.ladder = 0;
      b.until = this.now + 2600;
      return;
    }
    if (b.kind === "npc") {
      b.until = this.now + RESPAWN;
      b.stun = 0;
      return;
    }
    if (b.kind === "boss") {
      this.bodies.delete(b.id);
      this.bossReturnsAt = this.now + 6e5;
      this.marshalDrop = {
        x: b.x,
        y: surface(b.x, b.z, this.craters, b.y) + 1,
        z: b.z,
        owner: 0,
        target: 0,
        remaining: 0
      };
      this.marshalNuke = { ...this.marshalDrop };
      this.fx("blast", b, 6);
      return;
    }
    if (isVehicle(b)) {
      b.until = this.now + RESPAWN;
      if (b.kind === "car") b.tires = 15;
      for (const p of this.players())
        if (p.ride === b.id) {
          p.ride = 0;
          p.y += 1.5;
          impulse(p, b.yaw + Math.PI / 2, 7, 7);
        }
      if (cause !== "crush") this.explode(b, 9, owner, 1, protectedCar);
      return;
    }
    this.bodies.delete(b.id);
    if (b.kind === "rocket" && b.style === 1) this.explode(b, TANK_BLAST, owner, 1.6, protectedCar);
    else if (b.kind === "drone" || b.kind === "rocket")
      this.explode(b, b.kind === "drone" ? 6 : 8, owner, 1, protectedCar);
    else this.fx("debris", b);
  }
  explode(at, radius2, owner, damage = 1, protectedCar = 0) {
    const source = "kind" in at ? at.kind : void 0;
    if (radius2 === NUKE_BLAST) {
      this.effects.unshift({ type: "blast", ...position(at), scale: radius2 });
      levelBuildings(this, at);
    } else this.fx("blast", at, radius2);
    const driver = this.bodies.get(owner);
    const car = driver && this.bodies.get(driver.ride);
    if (source === "rocket" && car?.kind === "car" && car.hp && at.y < car.y && dist(car, at) < 4.6) {
      protectedCar = car.id;
      impulse(car, facing(at, car), 3, 21);
    }
    const below = at.y < tunnel.ceiling && inTunnel(at.x, at.z) || opening(at.x, at.z);
    const floor = ground(at.x, at.z, this.craters);
    if (!below && at.y - floor < radius2 * 0.6 && radius2 >= 7) {
      this.craters.push({ ...position(at), radius: radius2 * 0.62, until: this.now + RESET });
      if (this.craters.length > 48) this.craters.shift();
    }
    for (const p of nearby(at.x, at.z, radius2))
      if (dist(at, p) < radius2 * 0.91) this.breakPart(p, "blast", owner);
    this.resolveSupport();
    for (const b of [...this.bodies.values()]) {
      if (b.kind === "train" || b.id === protectedCar || b === at || !this.bodies.has(b.id) || b.holder && b.kind !== "block")
        continue;
      if (b.kind === "bomb" && followBomb(b, this)) continue;
      const d = dist(at, b);
      if (d >= radius2) continue;
      const power = 1 - d / radius2;
      if (source === "car" && b.kind === "player") continue;
      const jump = source === "rocket" && b.kind === "player" && b.id === owner && !b.ride && !b.ladder && b.y - at.y > 0.45 && d < 3.2;
      if (jump) impulse(b, facing(at, b), power * 4, 17 + 6 * power);
      else impulse(b, facing(at, b), power * 19, power * 12);
      if (b.hp <= 0) continue;
      const amount = (isVehicle(b) ? 285 : 145) * power * damage;
      this.hurt(b, amount, owner, "blast", protectedCar);
    }
  }
  *players() {
    for (const id of this.inputs.keys()) {
      const p = this.bodies.get(id);
      if (p) yield p;
    }
  }
  restore() {
    if (this.clouds.length)
      this.clouds = this.clouds.filter(
        (c) => this.now - c.start < (c.building < 0 ? NUKE_DUST_MS : COLLAPSE_DUST_MS + 1e3)
      );
    if (this.bossReturnsAt && this.bossReturnsAt <= this.now) this.spawnBoss();
    for (const [id, time] of this.removed)
      if (time <= this.now) {
        this.removed.delete(id);
        this.falling.delete(id);
        this.landing.delete(id);
        this.fallOwners.delete(id);
      }
    if (this.craters.some((c) => c.until <= this.now))
      this.craters = this.craters.filter((c) => c.until > this.now);
    if (!this.nuke && this.now >= this.nukeReady) this.nuke = hideNuke(this);
    for (const b of this.bodies.values()) {
      if (b.kind === "block" && b.until <= this.now) {
        if (b.holder) {
          const p = this.bodies.get(b.holder);
          if (p) release(this, p, false);
        }
        this.bodies.delete(b.id);
      }
      if (b.hp > 0 || b.until > this.now) continue;
      if (b.kind === "player") this.respawn(b, 5);
      if (isVehicle(b) || b.kind === "npc") this.replace(b);
    }
  }
  respawn(p, immune) {
    release(this, p, false);
    const spawn = playerSpawn(this, p);
    Object.assign(p, body(p.id, "player", spawn.x, spawn.y, spawn.z, 0.72, 1.88, 0.72, p.style), {
      name: p.name,
      kills: p.kills,
      immune,
      weapon: p.weapon
    });
  }
  replace(b) {
    const holder = this.bodies.get(b.holder);
    if (holder) release(this, holder, false);
    for (const bomb of this.bodies.values()) if (bomb.kind === "bomb" && bomb.target === b.id) detach(bomb);
    const attempts = b.kind === "npc" ? routes.length : 100;
    const start = Math.floor(this.rng() * attempts);
    for (let i = 0; i < attempts; i++) {
      let next;
      if (b.kind === "npc") {
        next = pedestrian(b.id, (start + i) % routes.length, this.rng() * 1.6 - 0.8);
        next.style = b.style;
      } else if (circuits[b.source]) {
        next = trafficCar(b.id, b.source, (start + i) % 4, 0.1 + this.rng() * 0.8, b.style);
      } else {
        const side = i % 2 ? -1 : 1;
        const x = streets[(start + i) % streets.length] + side * 6;
        const z = city.north + this.rng() * (city.south - city.north);
        if (Math.abs(z + 46) < 7 || avenues.some((a) => Math.abs(a - z) < 12)) continue;
        const height = b.kind === "car" ? CAR_HEIGHT : b.h;
        next = body(b.id, b.kind, x, height / 2, z, b.w, height, b.d, b.style);
        next.yaw = side > 0 ? 0 : Math.PI;
      }
      if (Math.hypot(b.x - next.x, b.z - next.z) < 35 || !clear(this, next, b.kind === "npc" ? 0.65 : next.d / 2))
        continue;
      Object.assign(b, next);
      return;
    }
  }
  interact(p) {
    if (p.held) {
      release(this, p, false);
      return;
    }
    if (p.ride) {
      const b2 = this.bodies.get(p.ride);
      Object.assign(p, add(p, forward(b2.yaw + Math.PI / 2), b2.w / 2 + 1));
      p.ride = 0;
      p.vy = 3;
      return;
    }
    const b = usable(this, p);
    if (b?.kind === "pad") {
      hold(this, p, b);
      return;
    }
    if (b) {
      if (b.kind === "car") b.target = 0;
      p.ride = b.id;
      if (b.kind === "train" && !this.train[0].owner && !this.derailed)
        for (const car of this.train) car.owner = p.id;
    }
  }
  seat(p, ride) {
    p.x = ride.x;
    p.z = ride.z;
    p.y = ride.y + ride.h / 2 + (isVehicle(ride) ? -0.35 : p.h / 2);
    p.vx = ride.vx;
    p.vy = ride.vy;
    p.vz = ride.vz;
  }
  player(p, i, dt) {
    if (i.detonate) {
      i.detonate = false;
      if (p.hp > 0 && !isTank(this.bodies.get(p.ride))) this.clearBombs(p.id, true);
    }
    if (p.hp <= 0) return;
    p.immune -= dt;
    p.cooldown -= dt;
    p.weapon = i.weapon;
    p.yaw = i.yaw;
    p.pitch = i.pitch;
    if (i.respawn) this.respawn(p, 3);
    if (climb(this, p, i, dt)) {
      this.queuedFire.delete(p.id);
      i.use = i.jump = i.drop = i.respawn = false;
      return;
    }
    if (i.use) this.interact(p);
    if (i.drop) release(this, p, false);
    const ride = this.bodies.get(p.ride);
    if (isTank(ride)) p.weapon = 2;
    if (ride) {
      if (isVehicle(ride)) {
        drive(ride, i.move, i.strafe, i.brake || i.jump, dt);
        ride.owner = p.id;
      }
      this.seat(p, ride);
      if (ride.kind === "train") bounceOntoRoof(p, ride, this.now);
      if (ride.kind === "train" && i.jump) {
        p.ride = 0;
        p.vy = 10;
        impulse(p, i.yaw, 7, 10);
      }
    } else {
      const dir = forward(i.yaw), spd = MOVE_SCALE * (i.sprint ? 11 : 7) / Math.max(1, Math.hypot(i.move, i.strafe));
      const grip = p.grounded ? 0.48 : 0.075;
      p.vx = mix(p.vx, (dir.x * i.move - dir.z * i.strafe) * spd, grip);
      p.vz = mix(p.vz, (dir.z * i.move + dir.x * i.strafe) * spd, grip);
      if (i.jump && p.grounded) p.vy = 8.8;
      if (integrate(p, this, dt, () => false)) this.fx("bounce", p);
    }
    const fired = this.queuedFire.delete(p.id);
    if ((fired || i.fire && p.weapon !== 5) && p.cooldown <= 0) shoot(this, p, i);
    const held = this.bodies.get(p.held);
    if (held) moveHeld(this, held, p, i);
    i.use = i.jump = i.drop = i.respawn = false;
  }
  step(dt = STEP, now = this.now + dt * 1e3) {
    this.now = now;
    this.restore();
    moveTrain(this, dt);
    this.resolveSupport();
    dropPanels(this, dt);
    for (const p of this.players()) this.player(p, this.inputs.get(p.id), dt);
    this.resolveSupport();
    updateNuke(this);
    const driven = new Set([...this.players()].map((p) => p.ride));
    const cars = [];
    for (const b of this.bodies.values()) {
      if (b.holder || b.kind === "train" || b.kind === "player") continue;
      if (b.kind === "bomb") continue;
      if (b.kind === "drone") {
        flyDrone(this, b, dt);
        continue;
      }
      if (b.kind === "rocket") {
        const slices = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy, b.vz) * dt / 0.25));
        for (let slice = 0; slice < slices; slice++) {
          b.x += b.vx * dt / slices;
          b.y += b.vy * dt / slices;
          b.z += b.vz * dt / slices;
          if (b.until < now || b.y - b.h / 2 <= surface(b.x, b.z, this.craters, b.y) || nearSubway(b.x, b.z, 1).some((wall2) => overlap(b, wall2)) || [...nearby(b.x, b.z, 1)].some((p) => !this.removed.has(p.id) && overlap(b, p)) || [...this.bodies.values()].some(
            (v) => v.id !== b.owner && v !== b && v.id !== this.bodies.get(b.owner)?.ride && overlap(b, hitbox(v))
          )) {
            this.hurt(b, 999, b.owner);
            break;
          }
        }
        continue;
      }
      if (isVehicle(b)) {
        cars.push(b);
        if (!driven.has(b.id)) {
          if (b.target && circuits[b.source]) cruise(b, this, dt);
          else drive(b, 0, 0, false, dt);
        }
      }
      if (b.kind === "boss") hunt(this, b, dt);
      if (b.kind === "npc") walk(b, dt, this);
      if ((b.kind === "block" || b.kind === "npc") && b.owner && velocity(b) > 9) {
        for (const v of this.bodies.values()) {
          if (v.id === b.owner || v === b || v.ride || v.holder || !v.hp || !["car", "tank", "boss", "npc", "player"].includes(v.kind))
            continue;
          if (!overlap(hitbox(v), b)) continue;
          const speed = velocity(b);
          if (b.kind === "npc") this.hurt(b, speed, b.owner);
          this.hurt(v, speed * 3, b.owner);
          impulse(v, Math.atan2(b.vx, -b.vz), speed * 0.58, 6);
          b.vx *= -0.23;
          b.vz *= -0.23;
          this.fx("hit", v);
          break;
        }
      }
      if (b.grounded && velocity(b) < 0.01 && !b.vy && !this.craters.length && b.kind !== "npc" && b.y < 1)
        continue;
      const hardLanding = b.kind === "npc" && b.hp > 0 && !!b.owner && (b.vy < -8 || velocity(b) > 9);
      if (integrate(b, this, dt, (id, speed) => {
        if (b.kind === "npc" && speed > 9) this.hurt(b, speed, b.owner);
        if (b.hp && id >= 0 && speed > 0.01 && (isTank(b) || b.kind === "boss"))
          return this.crush(b, parts[id]);
        if (speed > 9 && (isVehicle(b) || b.kind === "block")) {
          if (isVehicle(b)) {
            this.fx("crash", b, 1, void 0, speed > 18 ? "crash_heavy" : void 0);
            this.hurt(b, speed * 1.55, b.owner);
          }
          if (speed > 13 && id >= 0 && this.breakPart(parts[id], "impact")) {
            b.vx *= 0.81;
            b.vz *= 0.81;
            return true;
          }
        }
        return false;
      }))
        this.fx("bounce", b);
      if (hardLanding && b.grounded) this.hurt(b, 100, b.owner);
    }
    this.resolveSupport();
    for (const a of cars)
      for (const b of this.bodies.values()) {
        if (a.holder || b.holder || b.ride || a === b || Math.abs(a.x - b.x) > 6 || !["car", "tank", "boss", "npc", "player"].includes(b.kind) || isVehicle(b) && b.id < a.id)
          continue;
        const shape = hitbox(a), other = hitbox(b);
        if (!overlap(shape, other) || crushed(a) || crushed(b)) continue;
        const tank = isTank(a) ? a : isTank(b) ? b : void 0;
        const car = tank === a ? b : a;
        if (tank?.hp && car.kind === "car") {
          this.hurt(car, car.hp, tank.owner, "crush");
          car.h = 0.32;
          car.y = surface(car.x, car.z, this.craters, car.y) + car.h / 2;
          car.vx = car.vy = car.vz = car.spin = car.roll = 0;
          this.fx("crash", car, 1, void 0, "crash_heavy");
          continue;
        }
        if (!isVehicle(b) && b.kind !== "boss" && b.y > a.y + a.h * 0.5 + 0.43 && b.vy <= 0) {
          b.y = a.y + a.h * 0.5 + b.h * 0.5;
          b.grounded = true;
          b.vy = 0;
          continue;
        }
        const dx = (shape.w + other.w) / 2 - Math.abs(b.x - a.x);
        const dz = (shape.d + other.d) / 2 - Math.abs(b.z - a.z);
        const nx = dx < dz ? Math.sign(b.x - a.x) : 0;
        const nz = dx < dz ? 0 : Math.sign(b.z - a.z);
        const yaw = Math.atan2(nx, -nz);
        const toward = a.vx * nx + a.vz * nz;
        const speed = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        const mass = isVehicle(b) ? 1 : 0.065;
        const j = Math.max(speed, 0) * 1.43 / (1 + mass);
        b.vx += nx * j;
        b.vz += nz * j;
        a.vx -= nx * j * mass;
        a.vz -= nz * j * mass;
        b.x += nx * 0.2;
        b.z += nz * 0.2;
        a.x -= nx * 0.2 * mass;
        a.z -= nz * 0.2 * mass;
        const impact = b.kind === "player" ? toward >= 12 && speed > 0 ? toward : 0 : speed;
        if (impact > 6) {
          this.hurt(b, impact * (mass === 1 ? 2.4 : 6), a.owner);
          if (mass === 1) {
            this.fx("crash", a, 1, void 0, speed > 18 ? "crash_heavy" : void 0);
            a.spin += Math.sin(yaw - a.yaw) * speed * 0.22;
            b.spin -= Math.sin(yaw - b.yaw) * speed * 0.22;
            this.hurt(a, speed * 2.4, b.owner);
          } else b.vy = impact * 0.47;
        }
      }
    for (const p of this.players()) {
      const ride = this.bodies.get(p.ride);
      if (isVehicle(ride)) this.seat(p, ride);
    }
    for (const b of this.bodies.values()) {
      if (b.kind === "bomb" && !b.holder && integrate(b, this, dt, () => false)) this.fx("bounce", b);
    }
    for (const b of this.bodies.values()) contain(b);
  }
};
function usable(s, p) {
  let nearest, best = 6.4;
  for (const b of s.bodies.values()) {
    if (b.hp <= 0 || b.holder || !["pad", "car", "tank", "train"].includes(b.kind)) continue;
    if (b.kind === "train" && (Math.abs(p.y - b.y) > 6 || onStairs(p.x, p.z))) continue;
    const d = dist(p, b) - (b.kind === "train" ? 5 : 0);
    if (d < best && !(isVehicle(b) && [...s.bodies.values()].some((v) => v.ride === b.id))) {
      best = d;
      nearest = b;
    }
  }
  return nearest;
}
__name(usable, "usable");

// src/shared/wire.ts
var fields = [
  "x",
  "y",
  "z",
  "vx",
  "vy",
  "vz",
  "yaw",
  "pitch",
  "roll",
  "hp",
  "tires",
  "holder",
  "held",
  "ride",
  "weapon",
  "stun",
  "target",
  "grounded",
  "owner",
  "ladder",
  "source"
];
var round = /* @__PURE__ */ __name((n) => Math.round(n * 100) / 100, "round");
function row(b) {
  const values = [b.id, ...fields.map((k) => round(Number(b[k])))];
  if (b.kind === "player") values.push(b.kills);
  if (b.kind === "npc") values.push(b.aggressor, round(b.swing));
  if (b.kind === "car") values.push(b.h);
  return values;
}
__name(row, "row");
var Encoder = class {
  static {
    __name(this, "Encoder");
  }
  cache = /* @__PURE__ */ new Map();
  terrain = "";
  cloudKey = "";
  wasFalling = false;
  snapshot(sim, full) {
    const packet = {
      create: [],
      now: sim.now,
      eliminations: sim.eliminations.splice(0),
      marshalNuke: sim.marshalNuke && { ...sim.marshalNuke },
      nuke: sim.nuke && { ...sim.nuke },
      update: [],
      gone: [],
      effects: sim.effects.splice(0, 128),
      derailed: !!sim.derailed
    };
    const cloudKey = sim.clouds.map((c) => c.building + "/" + c.start).join(",");
    if (full || cloudKey !== this.cloudKey) packet.clouds = sim.clouds.slice();
    this.cloudKey = cloudKey;
    if (sim.falling.size || this.wasFalling || full)
      packet.falling = Array.from(sim.falling, ([id, d]) => [id, round(d)]);
    this.wasFalling = sim.falling.size > 0;
    for (const b of sim.bodies.values()) {
      const r = row(b), key = r.join("/");
      if (full || !this.cache.has(b.id))
        packet.create.push([b.id, b.kind, b.w, b.h, b.d, b.style, b.source, b.name]);
      if (full || this.cache.get(b.id) !== key) packet.update.push(r);
      this.cache.set(b.id, key);
    }
    for (const id of this.cache.keys())
      if (!sim.bodies.has(id)) {
        packet.gone.push(id);
        this.cache.delete(id);
      }
    const terrain = [...sim.removed.keys()].join(",") + "|" + sim.craters.map((c) => c.until).join(",");
    if (full || terrain !== this.terrain) {
      packet.removed = [...sim.removed.keys()];
      packet.craters = sim.craters;
      this.terrain = terrain;
    }
    return packet;
  }
};

// server/session.ts
function roomURL(url) {
  const match = url.pathname.match(/^\/room\/([a-z0-9-]{1,32})$/);
  return match?.[1];
}
__name(roomURL, "roomURL");
var Session = class {
  static {
    __name(this, "Session");
  }
  sim;
  peers = /* @__PURE__ */ new Map();
  encoder = new Encoder();
  timer;
  tick = 0;
  checkpoint = Date.now();
  persist;
  constructor(persist = () => {
  }, save) {
    this.persist = persist;
    this.sim = new Simulation(Date.now(), save);
  }
  join(socket, url) {
    if (this.peers.size >= MAX_PLAYERS) {
      socket.close(4001, "Room full");
      return;
    }
    const name = displayName(url.searchParams.get("name") ?? "");
    const id = this.sim.join(name, Number(url.searchParams.get("tone") ?? -1));
    this.peers.set(socket, { id, last: Date.now(), count: 0 });
    this.sim.now = Date.now();
    this.sim.restore();
    this.broadcast(true, socket);
    this.timer ??= setInterval(() => this.advance(), STEP * 1e3);
  }
  advance() {
    const now = Date.now();
    this.sim.step(STEP, now);
    this.tick++;
    if (this.tick % 2 === 0) this.broadcast(false);
    if (this.tick % 30 === 0)
      for (const [socket, peer] of this.peers) {
        peer.count = 0;
        if (now - peer.last > 45e3) {
          this.leave(socket);
          socket.close(4e3, "Inactive");
        }
      }
    if (now - this.checkpoint >= 6e4) {
      this.persist(this.sim.save());
      this.checkpoint = now;
    }
  }
  broadcast(full, joiner) {
    const packet = this.encoder.snapshot(this.sim, full);
    const data = JSON.stringify(packet);
    for (const [socket, { id }] of this.peers) {
      try {
        socket.send(socket === joiner ? JSON.stringify({ ...packet, you: id }) : data);
      } catch {
        this.leave(socket);
      }
    }
  }
  receive(socket, text) {
    const p = this.peers.get(socket);
    if (!p || ++p.count > 55 || text.length > 512) return;
    try {
      const input = parseInput(JSON.parse(text));
      if (input) {
        p.last = Date.now();
        this.sim.input(p.id, input);
      }
    } catch {
    }
  }
  leave(socket) {
    const p = this.peers.get(socket);
    if (!p) return;
    this.sim.leave(p.id);
    this.peers.delete(socket);
    if (this.peers.size === 0) {
      clearInterval(this.timer);
      this.timer = void 0;
      this.persist(this.sim.save());
    }
  }
};

// server/worker.ts
var CityRoom = class extends DurableObject {
  static {
    __name(this, "CityRoom");
  }
  session;
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const save = await ctx.storage.get("city");
      this.session = new Session((data) => ctx.waitUntil(ctx.storage.put("city", data)), save);
    });
  }
  async fetch(request) {
    const pair = new WebSocketPair(), socket = pair[1];
    socket.accept();
    socket.addEventListener("message", (e) => {
      if (typeof e.data === "string") this.session.receive(socket, e.data);
    });
    socket.addEventListener("close", () => {
      this.session.leave(socket);
      socket.close();
    });
    socket.addEventListener("error", () => this.session.leave(socket));
    this.session.join(socket, new URL(request.url));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
};
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url), key = roomURL(url);
    if (!key || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Expected a room WebSocket", { status: 400 });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return new Response("Origin mismatch", { status: 403 });
    return env.ROOMS.getByName(key).fetch(request);
  }
};
export {
  CityRoom,
  worker_default as default
};
//# sourceMappingURL=worker.js.map
