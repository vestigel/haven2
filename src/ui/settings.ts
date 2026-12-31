import { desktop, touch } from '../client/input.ts'
import {
  bindKey,
  groups,
  defaultSettings,
  keyLabel,
  maxSensitivity,
  minSensitivity,
  type Settings,
} from '../client/settings.ts'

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
    const hint = 'Select an action and press a key. Choosing a key already in use swaps the two actions.'
    const bindings = document.createElement('div')
    bindings.id = 'bindings'
    const status = document.createElement('p')
    status.setAttribute('role', 'status')
    status.textContent = hint
    panel.appendChild(bindings)
    const keycaps = new Map<string, HTMLElement>()
    for (const [title, entries] of Object.entries(groups)) {
      const group = document.createElement('div')
      group.innerHTML = '<h2>' + title + '</h2>'
      bindings.appendChild(group)
      for (const [action, name] of entries) {
        const button = document.createElement('button')
        button.dataset.binding = action
        button.innerHTML = name + '<kbd></kbd>'
        const key = button.querySelector('kbd')!
        keycaps.set(action, key)
        const finish = () => {
          button.removeAttribute('aria-pressed')
          key.textContent = keyLabel(draft.keys[action])
          button.onkeydown = null
          status.textContent = hint
        }
        finish()
        button.onblur = finish
        button.onclick = () => {
          button.focus()
          button.setAttribute('aria-pressed', 'true')
          key.textContent = '…'
          status.textContent =
            'Press a key for ' + name + (action === 'menu' ? '. Esc restores the default.' : '. Esc cancels.')
          button.onkeydown = (event) => {
            if (event.code === 'Tab') return
            event.stopPropagation()
            event.preventDefault()
            if (event.repeat) return
            if (event.code === 'Escape' && action !== 'menu') return finish()
            const error =
              event.ctrlKey || event.altKey || event.metaKey
                ? 'Press a single key without Ctrl, Alt or Command.'
                : bindKey(draft.keys, action, event.code)
            if (error) {
              status.textContent = error
              return
            }
            finish()
            keycaps.forEach((cap, id) => (cap.textContent = keyLabel(draft.keys[id])))
          }
        }
        group.appendChild(button)
      }
    }
    panel.appendChild(status)
  }
  panel.insertAdjacentHTML(
    'beforeend',
    '<div class="actions"><button id="reset">Reset defaults</button><button id="save" class="primary">Save &amp; resume</button></div>',
  )
  panel.querySelector<HTMLButtonElement>('#reset')!.onclick = () => {
    const defaults = defaultSettings()
    if (!desktop) {
      defaults.mouse = current.mouse
      defaults.keys = current.keys
    }
    if (!touch) defaults.touch = current.touch
    showSettings(body, defaults, save)
  }
  panel.querySelector<HTMLButtonElement>('#save')!.onclick = () => save(draft)
}
