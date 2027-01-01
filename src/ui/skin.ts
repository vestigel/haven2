import type { WebGLRenderer } from 'three'
import { playerSkin, randomSkin } from '../shared/skins.ts'
import { skinPreview } from '../render/skinPreview.ts'
import type { Connection } from '../client/connection.ts'

export function showSkin(body: HTMLElement, renderer: WebGLRenderer, server: Connection, done: () => void) {
  body.innerHTML = `
    <div id="outfit">
      <canvas width="640" height="400" aria-label="Front and back of your player"></canvas>
      <b></b>
    </div>
    <p role="status"></p>
    <div id="roll"><button id="classic">Classic</button><button id="random">Random skin</button></div>
    <button id="equip" class="primary">Save and wear</button>`
  const canvas = body.querySelector('canvas')!
  const name = body.querySelector('b')!
  const status = body.querySelector('p')!
  const classic = body.querySelector<HTMLButtonElement>('#classic')!
  const random = body.querySelector<HTMLButtonElement>('#random')!
  const equip = body.querySelector<HTMLButtonElement>('#equip')!
  const current = () => server.target.bodies.get(server.id)?.style
  let style = current() ?? 0
  function preview(next: number) {
    style = next
    skinPreview(renderer, canvas, style)
    name.textContent = playerSkin(style).name + ' · ' + String(style).padStart(4, '0')
    classic.disabled = !style
    equip.disabled = style === current()
    status.textContent = equip.disabled
      ? 'Currently wearing'
      : 'Save to wear this skin now and on your next visit.'
  }
  classic.onclick = () => preview(0)
  random.onclick = () => preview(randomSkin(style))
  equip.onclick = async () => {
    classic.disabled = random.disabled = equip.disabled = true
    status.textContent = 'Saving…'
    const saved = await server.saveSkin(style)
    if (!canvas.isConnected) return
    if (saved) return done()
    classic.disabled = !style
    random.disabled = equip.disabled = false
    status.textContent = 'Could not confirm the save. Try again when connected.'
  }
  preview(style)
}
