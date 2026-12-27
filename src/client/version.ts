// A rollout can briefly serve different releases for the page and the manifest.
// Never block a room reconnect on a missing, malformed or slow version response.
export async function checkForUpdate() {
  try {
    const response = await fetch('/version.json', { cache: 'no-store', signal: AbortSignal.timeout(2500) })
    if (!response.ok) return false
    const { version } = (await response.json()) as { version?: unknown }
    if (typeof version !== 'string' || !/^assets\/index-[\w-]+\.js$/.test(version)) return false
    if (new URL(import.meta.url).pathname === '/' + version) return false

    const key = 'haven-update-reload'
    const last = Number(sessionStorage.getItem(key))
    if (Date.now() - last < 60_000) return false
    sessionStorage.setItem(key, String(Date.now()))
    location.reload()
    return true
  } catch {
    return false
  }
}
