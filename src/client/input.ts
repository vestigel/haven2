import { angle, clamp } from '../shared/math.ts'
import { isVehicle, isRocketCar, isTank, idle, weapons, type Body } from '../shared/state.ts'
import { parseSettings } from './settings.ts'

export const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
export const desktop = !touch || matchMedia('(pointer:fine)').matches
const motionKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
export class Controls {
  canvas: HTMLCanvasElement
  settings = parseSettings(document.cookie)
  state = idle()
  keys = new Set<string>()
  look = 0
  paused = false
  firstFire = false
  weaponsLocked = false
  stick = { x: 0, y: 0 }
  constructor(canvas: HTMLCanvasElement, menu: (tab: string) => void, sound: () => void) {
    this.canvas = canvas
    const i = this.state
    const key = (code: string) => {
      if (code === 'Space') i.jump = true
      if (code === 'KeyE') i.use = true
      if (code === 'KeyQ') i.drop = true
      if (code === 'KeyR') i.detonate = true
      if (code === 'KeyF') {
        i.fire = true
        this.firstFire = true
      }
      const slot = this.settings.weaponKeys.indexOf(code)
      if (!this.weaponsLocked && slot >= 0) i.weapon = slot + 1
    }
    const aim = (dx: number, dy: number, scale: number) => {
      i.yaw += dx * 0.0021 * scale
      i.pitch = clamp(i.pitch - dy * 0.0018 * scale, -1.31, 1.2)
      this.look = performance.now()
    }
    const touchScale = () => Math.max(1, window.visualViewport?.scale ?? 1)
    const swipe = (e: PointerEvent, p: { x: number; y: number }) => {
      // A thumb covers a much shorter distance than a mouse for the same turn.
      aim(e.clientX - p.x, e.clientY - p.y, (4 * touchScale() * this.settings.touch) / 100)
      p.x = e.clientX
      p.y = e.clientY
    }
    const cycle = (n: number) => (i.weapon = 1 + ((i.weapon - 1 + n + weapons.length) % weapons.length))
    document.addEventListener('keydown', (e) => {
      if (e.repeat) return
      if (e.code === 'Escape') {
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock()
          return
        }
        e.preventDefault()
        menu(this.paused ? '' : 'pause')
        return
      }
      if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) {
        menu('map')
        return
      }
      if (this.paused || e.ctrlKey || e.metaKey) return
      sound()
      this.keys.add(e.code)
      if (motionKeys.includes(e.code)) {
        canvas.classList.remove('released')
        canvas.classList.add('moving')
      }
      key(e.code)
      if (e.code === 'Space') e.preventDefault()
    })
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (!motionKeys.some((code) => this.keys.has(code))) canvas.classList.remove('moving')
      if (e.code === 'KeyF') i.fire = false
    })
    window.addEventListener('blur', () => this.reset())
    document.addEventListener('wheel', (e) => {
      if (!this.paused && !this.weaponsLocked) cycle(Math.sign(e.deltaY))
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    const pointers = new Map<number, { x: number; y: number }>()
    let lockAvailable = typeof canvas.requestPointerLock === 'function'
    document.addEventListener('pointerlockerror', () => {
      lockAvailable = false
    })
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== canvas) this.reset()
      else canvas.classList.remove('released')
    })
    // A locked mouse has fixed client coordinates. Relative events keep working
    // across the entire screen, even when the cursor would have hit the edge.
    document.addEventListener('mousemove', (e) => {
      if (this.paused || canvas.classList.contains('released')) return
      if (
        document.pointerLockElement !== canvas &&
        e.target !== canvas &&
        !canvas.classList.contains('moving')
      )
        return
      if (
        (e as MouseEvent & { sourceCapabilities?: { firesTouchEvents: boolean } }).sourceCapabilities
          ?.firesTouchEvents
      )
        return
      if (e.movementX || e.movementY) aim(e.movementX, e.movementY, this.settings.mouse / 100)
    })
    canvas.addEventListener('pointerdown', (e) => {
      if (this.paused) return
      sound()
      if (e.pointerType === 'mouse') {
        canvas.classList.remove('released')
        if (!document.pointerLockElement && lockAvailable) {
          try {
            canvas.requestPointerLock()?.catch(() => {
              lockAvailable = false
            })
          } catch {
            lockAvailable = false
          }
          if (lockAvailable) return
        }
        if (e.button === 0) {
          i.fire = true
          this.firstFire = true
        }
        return
      }
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    })
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId)
      if (!p || this.paused || e.pointerType === 'mouse') return
      swipe(e, p)
    })
    const end = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      if (e.pointerType === 'mouse' && e.button === 0) i.fire = false
    }
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    document.querySelectorAll<HTMLElement>('[data-key]').forEach((button) => {
      const code = button.dataset.key!
      button.onpointerdown = (e) => {
        sound()
        button.setPointerCapture(e.pointerId)
        key(code)
        this.keys.add(code)
        if (code === 'KeyF') pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      }
      button.onpointermove = (e) => {
        const p = pointers.get(e.pointerId)
        if (!p) return
        swipe(e, p)
      }
      button.onlostpointercapture = (e) => {
        this.keys.delete(code)
        pointers.delete(e.pointerId)
        if (code === 'KeyF') i.fire = false
      }
    })
    const stick = document.querySelector<HTMLElement>('#stick')!
    const set = (x: number, y: number) => {
      this.stick = { x, y }
      stick.firstElementChild!.setAttribute('style', 'transform:translate(' + x * 35 + 'px,' + y * 35 + 'px)')
    }
    stick.onpointerdown = (e) => {
      sound()
      stick.setPointerCapture(e.pointerId)
      move(e)
    }
    const move = (e: PointerEvent) => {
      if (!stick.hasPointerCapture(e.pointerId)) return
      const rect = stick.getBoundingClientRect(),
        x = e.clientX - rect.x - rect.width / 2,
        y = e.clientY - rect.y - rect.height / 2,
        len = Math.max(33 / touchScale(), Math.hypot(x, y))
      set(x / len, y / len)
    }
    stick.onpointermove = move
    stick.onlostpointercapture = () => set(0, 0)
  }
  reset() {
    this.canvas.classList.remove('moving')
    this.canvas.classList.add('released')
    const { yaw, pitch, weapon } = this.state
    Object.assign(this.state, idle(), { yaw, pitch, weapon })
    this.keys.clear()
    this.firstFire = false
    this.stick = { x: 0, y: 0 }
  }
  frame(dt: number, ride?: Body, player?: Body) {
    this.weaponsLocked = isTank(ride) || isRocketCar(ride)
    if (isRocketCar(ride)) this.state.fire = this.state.detonate = this.firstFire = false
    const i = this.state,
      down = (s: string) => Number(this.keys.has(s))
    i.move = clamp(down('KeyW') - down('KeyS') - this.stick.y, -1, 1)
    i.strafe = clamp(down('KeyD') - down('KeyA') + this.stick.x, -1, 1)
    i.brake = !!down('Space')
    i.sprint = !!(down('ShiftLeft') || down('ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.94)
    const dx = down('ArrowRight') - down('ArrowLeft'),
      dy = down('ArrowUp') - down('ArrowDown')
    if (dx || dy) {
      i.yaw += dx * dt * 2.4
      i.pitch = clamp(i.pitch + dy * dt * 1.7, -1.31, 1.2)
      this.look = performance.now()
    }
    if (player?.grind && performance.now() - this.look > 650 && !i.fire) {
      i.yaw = angle(i.yaw, Math.atan2(player.vx, -player.vz), Math.min(1, dt * 10))
      const slope = Math.atan2(player.vy, Math.hypot(player.vx, player.vz))
      i.pitch += (slope * 0.75 - 0.2 - i.pitch) * dt * 6
    } else if (isVehicle(ride) && performance.now() - this.look > 1550 && !i.fire) {
      i.yaw = angle(i.yaw, ride.yaw, Math.min(1, dt * 6))
      const flight = isRocketCar(ride) && !ride.grounded
      const tilt = flight ? Math.atan2(ride.vy, Math.hypot(ride.vx, ride.vz) + 8) * 0.65 : 0
      i.pitch += ((isTank(ride) ? -0.11 : -0.31 + tilt) - i.pitch) * dt * 3
    }
    return i
  }
}
