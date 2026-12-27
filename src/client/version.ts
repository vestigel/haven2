// Production bundles use the same entry filename as the deployed manifest.
export const clientVersion = new URL(import.meta.url).pathname.slice(1)

export async function checkForUpdate() {
  try {
    const response = await fetch('/version.json', { cache: 'no-store', signal: AbortSignal.timeout(2500) })
    if (!response.ok) return false
    const { version } = (await response.json()) as { version?: unknown }
    return (
      typeof version === 'string' && /^assets\/index-[\w-]+\.js$/.test(version) && version !== clientVersion
    )
  } catch {
    // A temporary outage or HTML fallback isn't evidence of a new release.
    return false
  }
}
