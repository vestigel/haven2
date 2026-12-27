// Server-side counters only. Never put browser identity or lifetime values on a replicated body.
export function emptyTotals() {
  return {
    playMs: 0,
    kills: 0,
    deaths: 0,
    drones: 0,
    rifleShots: 0,
    launcherShots: 0,
    pipeBombs: 0,
    gravityShots: 0,
    grappleShots: 0,
    tankShots: 0,
    meters: 0,
    buildings: 0,
    trains: 0,
    depth: 0,
    npcKills: 0,
  }
}

export type Totals = ReturnType<typeof emptyTotals>
