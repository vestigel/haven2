import { weapons } from '../shared/state.ts'

export const minSensitivity = 25
export const maxSensitivity = 300
export const weaponBindings = weapons.map((name, i) => ['weapon' + (i + 1), name, 'Digit' + (i + 1)] as const)
export const groups = {
  Movement: [
    ['forward', 'Forward', 'KeyW'],
    ['back', 'Backward', 'KeyS'],
    ['left', 'Move left', 'KeyA'],
    ['right', 'Move right', 'KeyD'],
    ['sprint', 'Sprint', 'Shift'],
    ['jump', 'Jump / brake / boost', 'Space'],
  ],
  Camera: [
    ['lookLeft', 'Look left', 'ArrowLeft'],
    ['lookRight', 'Look right', 'ArrowRight'],
    ['lookUp', 'Look up', 'ArrowUp'],
    ['lookDown', 'Look down', 'ArrowDown'],
  ],
  Actions: [
    ['use', 'Interact', 'KeyE'],
    ['detonate', 'Detonate', 'KeyR'],
    ['map', 'City map', 'KeyM'],
    ['menu', 'Game menu', 'Escape'],
  ],
  Weapons: weaponBindings,
} as const
const bindings = Object.values(groups).flat()
const defaults: Record<string, string> = Object.fromEntries(
  bindings.map(([action, , code]) => [action, code]),
)
export const defaultSettings = () => ({
  mouse: 100,
  touch: 100,
  keys: { ...defaults },
})
export type Settings = ReturnType<typeof defaultSettings>

const labels: Record<string, string> = {
  Escape: 'Esc',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  NumpadEnter: 'Num ↵',
}
export const keyLabel = (code: string) =>
  labels[code] ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num ')
export const keyCode = (code: string) => (code === 'ShiftLeft' || code === 'ShiftRight' ? 'Shift' : code)

function allowed(action: string, code: string) {
  if (code === 'Escape') return action === 'menu'
  return (
    typeof code === 'string' &&
    (Object.hasOwn(labels, code) ||
      /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Space|Shift|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown)$/.test(
        code,
      ))
  )
}

export function actionFor(keys: Settings['keys'], code: string) {
  const key = keyCode(code)
  return bindings.find(([action]) => keys[action] === key)?.[0]
}

export function bindKey(keys: Settings['keys'], action: string, code: string) {
  const key = keyCode(code)
  if (!allowed(action, key)) return 'Choose a letter, number, arrow or another game key.'
  const other = actionFor(keys, key)
  if (other && !allowed(other, keys[action])) return 'Choose a free key for the menu. Esc closes dialogs.'
  if (other) keys[other] = keys[action]
  keys[action] = key
  return ''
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
    const keys = { ...defaults }
    if (data.keys) {
      for (const [action] of bindings) keys[action] = data.keys[action]
    } else if (Array.isArray(data.weaponKeys) && data.weaponKeys.length === 6) {
      // Preserve the original weapon-only cookie when upgrading.
      for (let i = 0; i < 6; i++) keys[weaponBindings[i][0]] = data.weaponKeys[i]
    }
    if (!data.keys?.weapon7) {
      // A returning player may already use 7 for another action.
      delete keys.weapon7
      const taken = new Set(Object.values(keys))
      keys.weapon7 =
        [defaults.weapon7, ...Object.values(defaults), 'Digit8', 'Digit9'].find(
          (code) => code !== 'Escape' && !taken.has(code),
        ) ?? defaults.weapon7
    }
    if (
      bindings.every(([action]) => allowed(action, keys[action])) &&
      new Set(Object.values(keys)).size === bindings.length
    )
      settings.keys = keys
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
