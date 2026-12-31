import { desktop, touch } from '../client/input.ts'
import {
  bindWeapon,
  defaultSettings,
  keyLabel,
  maxSensitivity,
  minSensitivity,
  type Settings,
} from '../client/settings.ts'
import { weapons } from '../shared/state.ts'

export function updateWeaponLegend(keys: string[]) {
  document.querySelectorAll<HTMLButtonElement>('#slots button').forEach((button, i) => {
    const key = keyLabel(keys[i])
    button.querySelector('span')!.textContent = key
    button.title = desktop ? weapons[i] + ' (' + key + ')' : weapons[i]
  })
}

export function showSettings(body: HTMLElement, current: Settings, save: (settings: Settings) => void) {
  const draft = structuredClone(current)
  body.innerHTML = '<div id="settings"></div>'
  const panel = body.querySelector<HTMLElement>('#settings')!
  function sensitivity(device: 'mouse' | 'touch', name: string) {
    const label = document.createElement('label')
    label.htmlFor = device + '-sensitivity'
    label.textContent = name + ' sensitivity'
    const value = document.createElement('span')
    value.setAttribute('aria-hidden', 'true')
    label.appendChild(value)
    const slider = document.createElement('input')
    slider.type = 'range'
    slider.id = label.htmlFor
    slider.min = String(minSensitivity)
    slider.max = String(maxSensitivity)
    slider.step = '5'
    slider.value = String(draft[device])
    const update = () => {
      draft[device] = slider.valueAsNumber
      value.textContent = slider.value + '%'
      slider.setAttribute('aria-valuetext', value.textContent)
    }
    slider.oninput = update
    update()
    panel.appendChild(label)
    panel.appendChild(slider)
  }
  if (desktop) sensitivity('mouse', 'Mouse')
  if (touch) sensitivity('touch', 'Touch')

  if (desktop) {
    updateWeaponLegend(draft.weaponKeys)
    const hint = 'Select a weapon, then press a letter or number. An assigned key swaps the two weapons.'
    panel.insertAdjacentHTML(
      'beforeend',
      '<h2>Weapon keys</h2><div id="bindings"></div><p role="status"></p>',
    )
    const bindings = panel.querySelector<HTMLElement>('#bindings')!
    const status = panel.querySelector<HTMLElement>('p')!
    status.textContent = hint
    weapons.forEach((weapon, index) => {
      const button = document.createElement('button')
      button.innerHTML = weapon + '<kbd></kbd>'
      const key = button.querySelector('kbd')!
      const finish = () => {
        button.removeAttribute('aria-pressed')
        key.textContent = keyLabel(draft.weaponKeys[index])
        button.onkeydown = null
        status.textContent = hint
      }
      finish()
      button.onblur = finish
      button.onclick = () => {
        button.focus()
        button.setAttribute('aria-pressed', 'true')
        key.textContent = '…'
        status.textContent = 'Press a letter or number for ' + weapon + '. Esc cancels.'
        button.onkeydown = (event) => {
          if (event.code === 'Tab') return
          event.stopPropagation()
          event.preventDefault()
          if (event.repeat) return
          if (event.code === 'Escape') return finish()
          if (
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            !bindWeapon(draft.weaponKeys, index, event.code)
          ) {
            status.textContent = 'Use a letter or number that isn’t reserved for another action.'
            return
          }
          finish()
          updateWeaponLegend(draft.weaponKeys)
          bindings
            .querySelectorAll('kbd')
            .forEach((key, i) => (key.textContent = keyLabel(draft.weaponKeys[i])))
        }
      }
      bindings.appendChild(button)
    })
  }
  panel.insertAdjacentHTML(
    'beforeend',
    '<div class="actions"><button id="reset">Reset defaults</button><button id="save" class="primary">Save &amp; resume</button></div>',
  )
  panel.querySelector<HTMLButtonElement>('#reset')!.onclick = () => {
    const defaults = defaultSettings()
    if (!desktop) {
      defaults.mouse = current.mouse
      defaults.weaponKeys = current.weaponKeys
    }
    if (!touch) defaults.touch = current.touch
    showSettings(body, defaults, save)
  }
  panel.querySelector<HTMLButtonElement>('#save')!.onclick = () => save(draft)
}
