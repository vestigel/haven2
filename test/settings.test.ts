import test from 'node:test'
import assert from 'node:assert/strict'
import { actionFor, bindKey, defaultSettings, parseSettings } from '../src/client/settings.ts'

const cookie = (value: unknown) => 'other=1; haven_settings=' + encodeURIComponent(JSON.stringify(value))

test('every action can be rebound, including letters already used by gameplay', () => {
  const { keys } = defaultSettings()
  for (const action of Object.keys(keys)) {
    const original = keys[action]
    assert.equal(bindKey(keys, action, 'KeyX'), '')
    assert.equal(actionFor(keys, 'KeyX'), action)
    assert.equal(actionFor(keys, original), undefined)
    assert.equal(bindKey(keys, action, original), '')
  }
  for (const code of ['KeyW', 'KeyR', 'KeyE', 'KeyM', 'Space', 'ArrowUp', 'Digit6']) {
    const previous = actionFor(keys, code)!
    const old = keys.weapon1
    assert.equal(bindKey(keys, 'weapon1', code), '')
    assert.equal(actionFor(keys, old), previous)
    assert.equal(actionFor(keys, code), 'weapon1')
  }
  assert.equal(actionFor(keys, 'ShiftRight'), 'sprint')
  assert.equal(bindKey(keys, 'weapon2', 'ShiftLeft'), '')
  assert.equal(actionFor(keys, 'ShiftRight'), 'weapon2')
  assert.equal(actionFor(keys, 'Digit2'), 'sprint')
})

test('retiring Drop and Fire frees Q and F and preserves other custom bindings from older cookies', () => {
  const { keys } = defaultSettings()
  assert.equal(actionFor(keys, 'KeyQ'), undefined)
  assert.equal(bindKey(keys, 'weapon1', 'KeyQ'), '')
  assert.equal(actionFor(keys, 'KeyF'), undefined)
  assert.equal(bindKey(keys, 'weapon2', 'KeyF'), '')
  const saved = parseSettings(cookie({ keys: { ...keys, drop: 'Digit1', fire: 'Digit2' } }))
  assert.equal(actionFor(saved.keys, 'KeyF'), 'weapon2')
  assert.equal(actionFor(saved.keys, 'Digit2'), undefined)
  assert.equal('fire' in saved.keys, false)
  assert.equal(actionFor(saved.keys, 'KeyQ'), 'weapon1')
  assert.equal(actionFor(saved.keys, 'Digit1'), undefined)
  assert.equal('drop' in saved.keys, false)
  assert.equal(saved.keys.use, 'KeyE')
})

test('invalid bindings and Escape conflicts leave controls intact', () => {
  const { keys } = defaultSettings()
  for (const code of ['Escape', 'Tab', 'MetaLeft', 'ControlRight', 'Unidentified', '<script>'])
    assert.ok(bindKey(keys, 'weapon1', code))
  assert.ok(bindKey(keys, 'menu', 'KeyW'))
  assert.deepEqual(keys, defaultSettings().keys)
})

test('settings restore complete mappings and migrate weapon-only cookies', () => {
  const settings = { ...defaultSettings(), mouse: 60, touch: 150 }
  settings.keys.weapon4 = 'Numpad8'
  const weaponKeys = ['Digit1', 'Digit2', 'Digit3', 'Numpad8', 'Digit5', 'Digit6']
  assert.deepEqual(parseSettings(cookie({ mouse: 60, touch: 150, weaponKeys })), settings)
  bindKey(settings.keys, 'weapon1', 'KeyW')
  bindKey(settings.keys, 'lookLeft', 'KeyF')
  assert.deepEqual(parseSettings(cookie(settings) + '; other2=1'), settings)
  for (const bad of ['', 'haven_settings=%xx', cookie(null), cookie({ mouse: 0, touch: 500 })])
    assert.deepEqual(parseSettings(bad), defaultSettings())
  for (const bad of ['KeyA', 'Digit2', '<script>']) {
    settings.keys.weapon1 = bad
    assert.deepEqual(parseSettings(cookie(settings)), { ...defaultSettings(), mouse: 60, touch: 150 })
  }
})

test('adding slot seven keeps earlier controls even when 7 is already bound', () => {
  const { keys } = defaultSettings()
  delete keys.weapon7
  keys.weapon2 = 'Digit7'
  keys.jump = 'KeyJ'
  const saved = parseSettings(cookie({ keys }))
  assert.equal(saved.keys.weapon2, 'Digit7')
  assert.equal(saved.keys.jump, 'KeyJ')
  assert.equal(actionFor(saved.keys, saved.keys.weapon7), 'weapon7')
})
