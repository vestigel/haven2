import { weapons } from '../shared/state.ts'

export const minSensitivity = 25
export const maxSensitivity = 300
export const defaultSettings = () => ({
  mouse: 100,
  touch: 100,
  weaponKeys: weapons.map((_, i) => 'Digit' + (i + 1)),
})
export type Settings = ReturnType<typeof defaultSettings>

const reserved = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'KeyR', 'KeyF', 'KeyM'])
export function weaponKey(code: string) {
  return /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code) && !reserved.has(code)
}
export const keyLabel = (code: string) => code.replace(/^(Key|Digit)/, '').replace('Numpad', 'N')

export function bindWeapon(keys: string[], index: number, code: string) {
  if (!weaponKey(code)) return false
  const previous = keys.indexOf(code)
  if (previous !== -1) keys[previous] = keys[index]
  keys[index] = code
  return true
}

export function parseSettings(cookie: string): Settings {
  const settings = defaultSettings()
  const value = cookie.match(/(?:^|;\s*)haven_settings=([^;]+)/)?.[1]
  if (!value) return settings
  try {
    const data = JSON.parse(decodeURIComponent(value))
    for (const device of ['mouse', 'touch'] as const) {
      const level = data[device]
      if (Number.isInteger(level) && level >= minSensitivity && level <= maxSensitivity)
        settings[device] = level
    }
    const keys = data.weaponKeys
    if (
      Array.isArray(keys) &&
      keys.length === weapons.length &&
      new Set(keys).size === keys.length &&
      keys.every((key) => typeof key === 'string' && weaponKey(key))
    )
      settings.weaponKeys = keys
  } catch {
    // A malformed cookie shouldn't prevent the game from starting.
  }
  return settings
}

export function saveSettings(settings: Settings) {
  const pair = 'haven_settings=' + encodeURIComponent(JSON.stringify(settings))
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = pair + '; Path=/; Max-Age=31536000; SameSite=Strict' + secure
    return document.cookie.split(';').some((entry) => entry.trim() === pair)
  } catch {
    return false
  }
}
