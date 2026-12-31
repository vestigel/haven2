import test from 'node:test'
import assert from 'node:assert/strict'
import { bindWeapon, defaultSettings, parseSettings } from '../src/client/settings.ts'

const cookie = (value: unknown) => 'other=1; haven_settings=' + encodeURIComponent(JSON.stringify(value))

test('weapon shortcuts swap occupied keys and preserve fixed game actions', () => {
  const { weaponKeys } = defaultSettings()
  assert.ok(bindWeapon(weaponKeys, 0, 'Digit6'))
  assert.equal(weaponKeys[5], 'Digit1')
  assert.ok(bindWeapon(weaponKeys, 1, 'KeyX'))
  for (const code of ['KeyW', 'KeyF', 'KeyR', 'KeyE', 'KeyQ', 'KeyM', 'Space', 'Escape', 'ArrowUp'])
    assert.equal(bindWeapon(weaponKeys, 0, code), false)
  assert.deepEqual(weaponKeys, ['Digit6', 'KeyX', 'Digit3', 'Digit4', 'Digit5', 'Digit1'])
})

test('settings restore independent sensitivities and shortcuts from a browser cookie', () => {
  const settings = { ...defaultSettings(), mouse: 60, touch: 150 }
  settings.weaponKeys[3] = 'Numpad8'
  assert.deepEqual(parseSettings(cookie(settings) + '; other2=1'), settings)
  for (const bad of ['', 'haven_settings=%xx', cookie(null), cookie({ mouse: 0, touch: 500 })])
    assert.deepEqual(parseSettings(bad), defaultSettings())
  for (const bad of ['KeyA', 'Digit2', '<script>']) {
    settings.weaponKeys[0] = bad
    assert.deepEqual(parseSettings(cookie(settings)), { ...defaultSettings(), mouse: 60, touch: 150 })
  }
})
