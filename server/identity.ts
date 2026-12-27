import type { Browser } from './players.ts'

function cookieName(url: URL) {
  return url.protocol === 'https:' ? '__Host-haven_player' : 'haven_player'
}

function readCookie(url: URL, cookie: string) {
  const prefix = cookieName(url) + '='
  const value = cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length)
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
    ? value
    : undefined
}

export function playerCookie(url: URL, method: string, cookie: string, origin?: string | null) {
  if (method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  if (origin && origin !== url.origin) return new Response(null, { status: 403 })
  const id = readCookie(url, cookie) ?? crypto.randomUUID()
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  return new Response(null, {
    status: 204,
    headers: {
      'Cache-Control': 'private, no-store',
      'Set-Cookie': `${cookieName(url)}=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict${secure}`,
    },
  })
}

export async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

export async function identify(
  url: URL,
  cookie: string,
  ip: string,
  country: string,
  device: string,
): Promise<Browser | undefined> {
  const id = readCookie(url, cookie)
  if (!id) return
  // A database export should not contain replayable cookies.
  const key = btoa(String.fromCharCode(...(await digest(id))))
  return { key, ip: ip.slice(0, 45), country: country.slice(0, 2), device: device.slice(0, 512) }
}
