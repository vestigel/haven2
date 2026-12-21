import './ui/styles.css'
import { World } from './render/world.ts'
import { Controls, touch } from './client/input.ts'
import { Connection } from './client/connection.ts'
import { Audio } from './client/audio.ts'
import { Hud } from './ui/hud.ts'
import { dist } from './shared/math.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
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
server.start()
let last = performance.now()
window.addEventListener('blur', () => server.send(controls.state))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    controls.reset()
    server.send(controls.state)
  }
})
function run(now: number) {
  const dt = Math.min(0.08, Math.max(0.001, (now - last) * 0.001))
  last = now
  const before = server.scene.bodies.get(server.id)
  const i = controls.frame(dt, before ? server.scene.bodies.get(before.ride) : undefined)
  if (controls.firstFire) {
    server.send({ ...i, fire: true })
    i.use = i.jump = i.drop = i.respawn = false
    controls.firstFire = false
  } else if (i.use || i.jump || i.drop || i.respawn) server.send(i)
  const p = server.frame(dt, i)
  if (p) {
    for (const e of server.effects.splice(0)) {
      world.effect(e)
      sound.effect(e, p, i.yaw)
      if (e.type === 'horn' && dist(e, p) < 2) hud.notify('Incoming attack drone')
      if (e.type === 'derail') hud.notify('Train derailed!')
    }
    sound.update(server.scene, p, i.yaw, controls.paused)
    world.draw(dt, server.scene, p, i)
    hud.draw(p, world.view)
  }
  requestAnimationFrame(run)
}
requestAnimationFrame(run)
