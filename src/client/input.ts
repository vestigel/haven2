import { angle, clamp } from '../shared/math.ts'
import { isVehicle, isRocketCar, isTank, idle, weapons, type Body } from '../shared/state.ts'
import { actionFor, parseSettings, weaponBindings } from './settings.ts'

export const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
export const desktop = !touch || matchMedia('(pointer:fine)').matches
const motionKeys = ['forward', 'left', 'back', 'right', 'lookLeft', 'lookRight', 'lookUp', 'lookDown']
export class Controls {
  canvas: HTMLCanvasElement
  settings = parseSettings(document.cookie)
  state = idle()
  keys = new Set<string>()
  look = 0
  panel = ''
  get paused() {
    return !!this.panel
  }
  firstFire = false
  weaponsLocked = false
  stick = { x: 0, y: 0 }
  private manualTarget = false
  resolveTarget: (cycle: boolean) => number = () => 0
  updateTarget(cycle = false) {
    // Send the displayed ID even in automatic mode, so movement between
    // snapshots cannot change a valid lock at launch.
    const i = this.state
    if (!cycle && !this.manualTarget) i.targetId = 0
    const id = this.resolveTarget(cycle)
    this.manualTarget = id !== 0 && (cycle || (this.manualTarget && id === i.targetId))
    i.targetId = id
  }
  selectWeapon(slot: number) {
    if (this.weaponsLocked || this.paused) return
    const i = this.state
    const cycle = i.weapon === slot
    if (!cycle) this.manualTarget = false
    i.weapon = slot
    this.updateTarget(cycle)
  }
  constructor(canvas: HTMLCanvasElement, menu: (tab: string) => void, sound: () => void) {
    this.canvas = canvas
    const i = this.state
    const startFire = () => {
      i.fire = true
      this.firstFire = true
    }
    const press = (action: string) => {
      this.keys.add(action)
      if (action === 'jump') i.jump = true
      if (action === 'use') i.use = true
      if (action === 'detonate') i.detonate = true
      const slot = weaponBindings.findIndex(([id]) => id === action)
      if (slot >= 0) this.selectWeapon(slot + 1)
    }
    const aim = (dx: number, dy: number, scale: number) => {
      i.yaw += dx * 0.0021 * scale
      i.pitch = clamp(i.pitch - dy * 0.0018 * scale, -Math.PI / 2, Math.PI / 2)
      this.look = performance.now()
    }
    const touchScale = () => Math.max(1, window.visualViewport?.scale ?? 1)
    const swipe = (e: PointerEvent, p: { x: number; y: number }) => {
      // A thumb covers a much shorter distance than a mouse for the same turn.
      aim(e.clientX - p.x, e.clientY - p.y, (4 * touchScale() * this.settings.touch) / 100)
      p.x = e.clientX
      p.y = e.clientY
    }
    const cycle = (n: number) => this.selectWeapon(1 + ((i.weapon - 1 + n + weapons.length) % weapons.length))
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && document.pointerLockElement === canvas) {
        document.exitPointerLock()
        return
      }
      if (this.paused && e.code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) menu('')
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return
      const action = actionFor(this.settings.keys, e.code)
      if (!action) return
      if (
        this.paused &&
        !((this.panel === 'pause' && action === 'menu') || (this.panel === 'map' && action === 'map'))
      )
        return
      e.preventDefault()
      if (e.repeat) return
      if (action === 'menu' || action === 'map') {
        menu(action === 'menu' ? 'pause' : 'map')
        return
      }
      sound()
      if (motionKeys.includes(action)) {
        canvas.classList.remove('released')
        canvas.classList.add('moving')
      }
      press(action)
    })
    document.addEventListener('keyup', (e) => {
      const action = actionFor(this.settings.keys, e.code)
      if (!action || !this.keys.delete(action)) return
      if (!motionKeys.some((key) => this.keys.has(key))) canvas.classList.remove('moving')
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
        if (e.button === 0) startFire()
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
    document.querySelectorAll<HTMLElement>('[data-action]').forEach((button) => {
      const action = button.dataset.action!
      button.onpointerdown = (e) => {
        sound()
        button.setPointerCapture(e.pointerId)
        if (action === 'fire') {
          startFire()
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        } else press(action)
      }
      button.onpointermove = (e) => {
        const p = pointers.get(e.pointerId)
        if (!p) return
        swipe(e, p)
      }
      button.onlostpointercapture = (e) => {
        this.keys.delete(action)
        pointers.delete(e.pointerId)
        if (action === 'fire') i.fire = false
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
    const { yaw, pitch, weapon, targetId } = this.state
    Object.assign(this.state, idle(), { yaw, pitch, weapon, targetId })
    this.keys.clear()
    this.firstFire = false
    this.stick = { x: 0, y: 0 }
  }
  frame(dt: number, ride?: Body, player?: Body) {
    this.weaponsLocked = isTank(ride) || isRocketCar(ride) || player?.netUntil !== undefined
    if (isRocketCar(ride) || player?.netUntil !== undefined)
      this.state.fire = this.state.detonate = this.firstFire = false
    const i = this.state,
      down = (s: string) => Number(this.keys.has(s))
    i.move = clamp(down('forward') - down('back') - this.stick.y, -1, 1)
    i.strafe = clamp(down('right') - down('left') + this.stick.x, -1, 1)
    i.brake = !!down('jump')
    i.sprint = !!(down('sprint') || Math.hypot(this.stick.x, this.stick.y) > 0.94)
    const dx = down('lookRight') - down('lookLeft'),
      dy = down('lookUp') - down('lookDown')
    if (dx || dy) {
      i.yaw += dx * dt * 2.4
      i.pitch = clamp(i.pitch + dy * dt * 1.7, -Math.PI / 2, Math.PI / 2)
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
