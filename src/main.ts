import './ui/styles.css'
import { World } from './render/world.ts'
import { Controls, touch } from './client/input.ts'
import { Connection, nickname } from './client/connection.ts'
import { Audio } from './client/audio.ts'
import { Hud } from './ui/hud.ts'
import { NUKE_BLAST, type Effect } from './shared/state.ts'
import { dist } from './shared/math.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
// Safari's visible viewport can be smaller than the layout viewport after
// rotation, toolbar changes or page zoom. Keep the canvas and HUD together.
const viewport = window.visualViewport
if (viewport) {
  const fit = () => {
    const style = document.body.style
    // A restored mobile tab can already be zoomed. Fit the whole control
    // layout inside the visible area, including the fixed-size buttons.
    const scale = touch ? Math.max(1, viewport.scale) : 1
    style.width = viewport.width * scale + 'px'
    style.height = viewport.height * scale + 'px'
    style.transform = scale === 1 ? '' : 'scale(' + 1 / scale + ')'
    style.left = viewport.offsetLeft + 'px'
    style.top = viewport.offsetTop + 'px'
  }
  fit()
  viewport.addEventListener('resize', fit)
  viewport.addEventListener('scroll', fit)
  window.addEventListener('pageshow', fit)
}
// iOS also emits proprietary gesture events during two-thumb play.
for (const event of ['gesturestart', 'gesturechange']) {
  document.addEventListener(
    event,
    (e) => {
      if (e.target instanceof Element && e.target.closest('#game, #hud')) e.preventDefault()
    },
    { passive: false },
  )
}
const sound = new Audio()
document.addEventListener('pointerdown', () => sound.unlock(), { once: true })
const controls = new Controls(
  canvas,
  (tab) => hud.menu(tab),
  () => sound.unlock(),
)
const world = new World(canvas, touch)
const server = new Connection()
const hud = new Hud(controls, server, () => sound.toggle(), sound.muted)
// Build the map texture before starting the multiplayer connection timeout.
server.watchVersion()
if (nickname) server.start()
else hud.menu('join')
let last = performance.now()
window.addEventListener('blur', () => server.send(controls.state))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    controls.reset()
    server.send(controls.state)
  }
})
function run(now: number) {
  if (server.outdated) {
    sound.muted = true
    void sound.ctx?.suspend()
    hud.requireUpdate()
    return
  }
  const dt = Math.min(0.08, Math.max(0.001, (now - last) * 0.001))
  last = now
  const before = server.scene.bodies.get(server.id)
  const i = controls.frame(dt, before ? server.scene.bodies.get(before.ride) : undefined, before)
  if (controls.firstFire) {
    server.send({ ...i, fire: true })
    i.use = i.jump = i.drop = i.respawn = i.detonate = false
    controls.firstFire = false
  } else if (i.use || i.jump || i.drop || i.respawn || i.detonate) server.send(i)
  const p = server.frame(dt, i)
  if (!p) hud.waiting()
  else {
    let nearestCollapse: Effect | undefined
    for (const e of server.effects.splice(0)) {
      world.effect(e, p)
      if (e.type === 'blast' && e.scale === NUKE_BLAST) {
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
        document.querySelector('#flash')!.animate([{ opacity: reduced ? 0.3 : 1 }, { opacity: 0 }], {
          duration: 1100,
          easing: 'ease-out',
        })
      }
      // A distant impact shouldn't use up the audio cooldown for a nearby one.
      if (e.sound === 'collapse') {
        if (!nearestCollapse || dist(e, p) < dist(nearestCollapse, p)) nearestCollapse = e
      } else sound.effect(e, p, i.yaw)
      if (e.type === 'horn' && dist(e, p) < 2) hud.notify('Incoming attack drone')
      if (e.type === 'derail') hud.notify('Train derailed!')
    }
    if (nearestCollapse) sound.effect(nearestCollapse, p, i.yaw)
    const roomTime = Date.now() + server.clockOffset
    sound.update(server.scene, p, i.yaw, controls.paused, roomTime)
    world.draw(dt, server.scene, p, i, roomTime)
    hud.draw(p, world.view)
  }
  requestAnimationFrame(run)
}
requestAnimationFrame(run)
