import { digest } from './identity.ts'
import { PAGE_SIZE, type PlayerRow } from './players.ts'

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
}

async function authorized(auth: string, password: string) {
  const token = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(auth)?.[1]
  if (!token) return false
  const expected = btoa(String.fromCharCode(...new TextEncoder().encode('admin:' + password)))
  const [a, b] = await Promise.all([digest(token), digest(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

type ReadPage = (search: string, page: number) => PlayerRow[] | Promise<PlayerRow[]>

export async function adminPage(url: URL, auth: string, password: string | undefined, read: ReadPage) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!password?.trim() || (url.protocol !== 'https:' && !local))
    return new Response('Not found', { status: 404, headers })
  if (!(await authorized(auth, password)))
    return new Response('Administrator sign-in required', {
      status: 401,
      headers: { ...headers, 'WWW-Authenticate': 'Basic realm="Haven 2 admin", charset="UTF-8"' },
    })

  const search = Array.from((url.searchParams.get('q') ?? '').trim())
    .slice(0, 64)
    .join('')
  const page = Math.min(1_000_000, Math.max(1, Math.floor(Number(url.searchParams.get('page'))) || 1))
  const rows = await read(search, page)
  return new Response(render(rows, search, page), {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const pad = (n: number) => String(n % 60).padStart(2, '0')
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60))}:${pad(seconds)}`
}

const labels = [
  'Player',
  'Last played (UTC)',
  'Play time',
  'Player kills',
  'Deaths',
  'NPC kills',
  'Drones launched',
  'Travelled (m)',
  'Depth dug (m)',
  'Buildings destroyed',
  'Trains derailed',
  'Rifle shots',
  'Launcher shots',
  'Pipe bombs',
  'Gravity shots',
  'Grapple shots',
  'Tank shots',
  'Country',
  'IP address',
  'Device / browser',
]

function row(p: PlayerRow) {
  const values = [
    new Date(p.lastPlayed).toISOString().slice(0, 19).replace('T', ' '),
    duration(p.playMs),
    p.kills,
    p.deaths,
    p.npcKills,
    p.drones,
    p.meters.toFixed(2),
    p.depth.toFixed(2),
    p.buildings,
    p.trains,
    p.rifleShots,
    p.launcherShots,
    p.pipeBombs,
    p.gravityShots,
    p.grappleShots,
    p.tankShots,
    p.country || '—',
    p.ip || '—',
    p.device || '—',
  ]
  return `<tr><th scope="row"><bdi>${escape(p.name)}</bdi> <small>#${p.id}</small></th>
    ${values.map((value) => `<td>${escape(String(value))}</td>`).join('')}</tr>`
}

function render(rows: PlayerRow[], search: string, page: number) {
  const link = (to: number) => '?page=' + to + '&amp;q=' + encodeURIComponent(search)
  const empty = search ? 'No players found for this name.' : 'No player records on this page.'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Player records · Haven 2</title><link rel="icon" href="/icon.svg">
<style>
  * { box-sizing:border-box }
  :root { color-scheme:dark; --ink:#101722; --lime:#cdff48; --muted:#adbed2; --line:#2e4054 }
  body { margin:0; background:var(--ink); color:#f6f9ff; font:15px/1.45 system-ui,sans-serif }
  main { margin:auto; max-width:2200px; padding:clamp(16px,3vw,52px) }
  header, section, form, footer, nav { display:flex; align-items:center; flex-wrap:wrap; gap:12px }
  header { padding-bottom:18px; border-bottom:1px solid var(--line); color:var(--muted) }
  strong { font:italic 900 24px/1 system-ui; letter-spacing:-1.5px; color:white }
  em, a { color:var(--lime) }
  section, footer { justify-content:space-between; margin:24px 0 }
  h1 { margin:0; font-size:clamp(26px,3vw,38px); letter-spacing:-.04em }
  footer, small, p { color:var(--muted); font-size:13px; margin-top:4px }
  form { gap:8px }
  input, button { border-radius:8px; padding:10px 14px; border:1px solid var(--line); font:inherit }
  input { width:min(225px,55vw); background:#192534 }
  button { background:var(--lime); color:var(--ink); font-weight:700; cursor:pointer }
  a { text-underline-offset:4px }
  .grid { border:1px solid var(--line); border-radius:12px; overflow:auto; max-height:68vh }
  table { border-spacing:0; width:100%; font-variant-numeric:tabular-nums; text-align:right; font-size:14px }
  th, td { padding:13px 16px; border-bottom:1px solid var(--line); white-space:nowrap }
  thead th { position:sticky; top:0; z-index:2; background:#27384b; font-size:13px; color:#dce6f3 }
  tr { background:#172230 }
  tr:nth-child(even) { background:#1b293a }
  tbody tr:hover { background:#25374b }
  th:first-child { position:sticky; left:0; text-align:left; border-right:1px solid var(--line) }
  thead th:first-child { z-index:3 }
  tbody th { background:inherit; padding-right:28px }
  small { margin-left:6px; font-weight:400 }
  td:last-child { min-width:320px; max-width:450px; text-align:left; white-space:normal; overflow-wrap:anywhere; font-size:12px; color:var(--muted) }
  td.empty { padding:44px; font-size:15px; text-align:center }
  footer { margin-top:16px }
  @media (max-width:600px) { tbody th { max-width:38vw; white-space:normal; overflow-wrap:anywhere } }
</style>
</head>
<body><main>
<header><strong>HAVEN<em>2</em></strong> Administration</header>
<section><div><h1>Player records</h1><p>Lifetime totals per browser · Most recent first</p></div>
<form action="/admin/" method="get" role="search">
<input type="search" name="q" aria-label="Search by player name" maxlength="64" placeholder="Search by name" value="${escape(search)}">
<button>Search</button>${search ? '<a href="/admin/">Clear</a>' : ''}
</form></section>
<div class="grid" tabindex="0" role="region" aria-label="Player records">
<table><thead><tr>${labels.map((label) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
<tbody>${rows.slice(0, PAGE_SIZE).map(row).join('') || `<tr><td colspan="${labels.length}" class="empty">${empty}</td></tr>`}</tbody>
</table></div>
<footer>Active players update every minute and on disconnect.
<nav aria-label="Pages">${page > 1 ? `<a href="${link(page - 1)}">Previous</a>` : ''}
Page ${page} ${rows.length > PAGE_SIZE ? `<a href="${link(page + 1)}">Next</a>` : ''}
<a href="${link(page)}">Refresh</a></nav></footer>
</main></body></html>`
}
