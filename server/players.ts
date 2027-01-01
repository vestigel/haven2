import { emptyTotals, type Totals } from '../src/shared/stats.ts'

export type Browser = { key: string; country: string; ip: string; device: string }
export type Profile = Browser & { name: string }
export type PlayerRow = Omit<Profile, 'key'> & Totals & { id: number; lastPlayed: number }
export const PAGE_SIZE = 50

// Only these fixed counter names enter the SQL. All request data is bound separately.
const counters = Object.keys(emptyTotals()) as (keyof Totals)[]
const columns = counters.join(', ')
const upsert = `INSERT INTO players (browser, name, country, ip, device, lastPlayed, ${columns})
  VALUES (?, ?, ?, ?, ?, ?, ${counters.map(() => '?').join(', ')})
  ON CONFLICT(browser) DO UPDATE SET
    name = excluded.name, country = excluded.country, ip = excluded.ip,
    device = excluded.device, lastPlayed = excluded.lastPlayed,
    ${counters.map((c) => `${c} = players.${c} + excluded.${c}`).join(', ')}`

type Query = (sql: string, ...args: (string | number)[]) => unknown[]

export class PlayerStore {
  private query: Query
  constructor(query: Query) {
    this.query = query
    query(`CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY, browser TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL, country TEXT NOT NULL, ip TEXT NOT NULL,
      device TEXT NOT NULL, lastPlayed INTEGER NOT NULL, skin INTEGER NOT NULL DEFAULT 0,
      ${counters.map((c) => `${c} ${c === 'meters' || c === 'depth' ? 'REAL' : 'INTEGER'} NOT NULL DEFAULT 0`).join(', ')}
    )`)
    // Upgrade existing browser profiles in place. Counter checkpoints never
    // rewrite the skin, even if another tab saved it during play.
    const fields = query('PRAGMA table_info(players)') as { name: string }[]
    if (!fields.some((field) => field.name === 'skin'))
      query('ALTER TABLE players ADD COLUMN skin INTEGER NOT NULL DEFAULT 0')
    query('CREATE INDEX IF NOT EXISTS recent_players ON players(lastPlayed DESC, id DESC)')
  }
  skin(key: string) {
    const [row] = this.query('SELECT skin FROM players WHERE browser = ?', key) as { skin: number }[]
    return row?.skin ?? 0
  }
  setSkin(key: string, style: number) {
    this.query('UPDATE players SET skin = ? WHERE browser = ?', style, key)
  }
  save(profile: Profile, totals: Totals, now: number) {
    const { key, name, country, ip, device } = profile
    this.query(upsert, key, name, country, ip, device, now, ...counters.map((c) => totals[c]))
  }
  page(search: string, page: number) {
    // Never include the cookie lookup key in the admin view.
    return this.query(
      `SELECT id, name, country, ip, device, lastPlayed, ${columns} FROM players
       ${search ? 'WHERE instr(lower(name), lower(?)) > 0' : ''}
       ORDER BY lastPlayed DESC, id DESC LIMIT ? OFFSET ?`,
      ...(search ? [search] : []),
      PAGE_SIZE + 1,
      (page - 1) * PAGE_SIZE,
    ) as PlayerRow[]
  }
}
