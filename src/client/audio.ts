import {
  isVehicle,
  NUKE_BLAST,
  powerOn,
  TANK_BLAST,
  type Body,
  type Effect,
  type SceneState,
} from '../shared/state.ts'
import { clamp, dist, type Point } from '../shared/math.ts'

const voices = [
  'voice/bruh_1',
  'voice/omg_1',
  'voice/noice',
  'voice/six_seven',
  'voice/hello_there',
  'voice/oh_no',
  'voice/sup_bro',
  'voice/wow_1',
  'voice/woohoo',
  'voice/come_at_me_bro',
  'voice/whaaat',
  'voice/uh_oh',
] as const
const steps = ['footstep_concrete_000', 'footstep_concrete_001'] as const
const samples = {
  blast: 'explosion',
  shot: 'rifle',
  hit: 'ricochet',
  debris: 'rubble',
  horn: 'alarm',
  grab: 'pickup',
  bounce: 'boing',
  launch: 'rocket',
  derail: 'crash_heavy',
  crash: 'crash_light',
  throw: 'swish',
} as const satisfies Record<Effect['type'], string>
const files = [
  ...voices,
  ...steps,
  ...Object.values(samples),
  'zombie',
  'explosion-big',
  'engine.wav',
  'door',
  'screech.wav',
  'horn.wav',
  'flesh_hit',
  'collapse',
] as const
type Clip = (typeof files)[number]

// Use the listener's camera direction for stereo placement, including while driving.
function pan(p: Body, source: Point, yaw: number) {
  return clamp(
    ((source.x - p.x) * Math.cos(yaw) + (source.z - p.z) * Math.sin(yaw)) / Math.max(3, dist(p, source)),
    -0.84,
    0.84,
  )
}
// Overlapping, irregular stone impacts. Wrap their tails for a seamless loop.
function stoneBuffer(ctx: AudioContext) {
  const rate = 16000
  const buffer = ctx.createBuffer(1, rate * 4, rate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < 1200; i++) {
    const start = Math.floor(Math.random() * data.length)
    const heavy = i % 6 === 0
    const hz = heavy ? 48 + Math.random() * 64 : 180 + Math.random() * 550
    const strength = (heavy ? 0.22 : 0.055) * Math.random()
    const decay = heavy ? 32 : 120
    for (let j = 0; j < (6 * rate) / decay; j++) {
      const t = j / rate
      const grit = (Math.random() - 0.5) * (heavy ? 0.08 : 0.55)
      data[(start + j) % data.length] +=
        strength * Math.exp(-decay * t) * (Math.sin(2 * Math.PI * hz * t) + grit)
    }
  }
  return buffer
}

// Filtered wind and a wavering howl. Integer cycles over eight seconds
// let the howl loop without a click, even after a second pickup.
function nightBuffer(ctx: AudioContext) {
  const rate = 16000
  const buffer = ctx.createBuffer(1, rate * 8, rate)
  const data = buffer.getChannelData(0)
  let wind = 0
  for (let i = 0; i < data.length; i++) {
    const t = (2 * Math.PI * i) / data.length
    wind += (Math.random() - 0.5 - wind) * 0.055
    const gust = 0.6 + 0.24 * Math.sin(3 * t) + 0.16 * Math.sin(7 * t)
    const howl = Math.sin(1712 * t + 103 * Math.sin(2 * t) + 1.2 * Math.sin(39 * t))
    data[i] = wind * gust + 0.065 * howl * gust ** 3 + 0.042 * Math.sin(497 * t + 12 * Math.sin(t))
  }
  return buffer
}

export class Audio {
  private wind?: AudioBuffer
  private nightmare?: { until: number; source: AudioBufferSourceNode; gain: GainNode }
  private stone?: AudioBuffer
  private rolls = new Map<number, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>()
  ctx?: AudioContext
  private output?: GainNode
  private clips = new Map<Clip, Promise<AudioBuffer | undefined>>()
  private lastPlayed = new Map<Clip, number>()
  private growlAfter = 0
  private voiceAfter = 0
  private voiceIndex = 0
  private heard = new Map<number, number>()
  private stepAfter = 0
  private nextFoot = 0
  private engine?: AudioBufferSourceNode
  private driving = 0
  private engineStarting = false
  private hornAfter = 0
  private sirens: OscillatorNode[] = []
  muted = localStorage.getItem('mute') === '1'
  unlock() {
    if (this.muted) return
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext())
      this.output = ctx.createGain()
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -8
      this.output.connect(limiter).connect(ctx.destination)
      for (const file of new Set(files)) {
        this.clips.set(
          file,
          fetch('/audio/' + file + (file.endsWith('.wav') ? '' : '.mp3'))
            .then((r) => {
              if (!r.ok) throw Error(r.statusText)
              return r.arrayBuffer()
            })
            .then((data) => ctx.decodeAudioData(data))
            .catch((err) => {
              console.warn(file, err)
              return undefined
            }),
        )
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  toggle() {
    this.muted = !this.muted
    localStorage.setItem('mute', this.muted ? '1' : '0')
    this.unlock()
    if (this.output) this.output.gain.value = this.muted ? 0 : 1
    if (!this.muted) this.play('pickup', 0.5)
    return this.muted
  }
  private play(file: Clip, volume: number, stereo = 0, rate = 1) {
    const ctx = this.ctx
    if (!ctx || this.muted || volume < 0.02 || document.hidden) return
    // A multi-panel collapse should not create hundreds of simultaneous samples.
    const last = this.lastPlayed.get(file) ?? -Infinity
    if (ctx.currentTime - last < (file === 'collapse' ? 1.5 : file === 'rubble' ? 0.22 : 0.045)) return
    this.lastPlayed.set(file, ctx.currentTime)
    void this.clips.get(file)?.then((buffer) => {
      if (!buffer || this.muted || document.hidden || !this.output) return
      const node = ctx.createBufferSource(),
        gain = ctx.createGain(),
        panner = ctx.createStereoPanner()
      node.buffer = buffer
      node.playbackRate.value = rate
      gain.gain.value = volume
      panner.pan.value = stereo
      node.connect(gain).connect(panner).connect(this.output)
      node.start()
    })
  }
  // A pair of rising and falling rotary sirens, heard across the whole room.
  private warning(remaining: number) {
    const ctx = this.ctx
    if (!ctx || !this.output) return
    if (remaining <= 0 || this.muted || document.hidden) {
      for (const tone of this.sirens) tone.stop()
      this.sirens.length = 0
      return
    }
    if (this.sirens.length) return
    const now = ctx.currentTime,
      duration = remaining / 1000
    const gain = ctx.createGain()
    gain.connect(this.output)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.12, now + duration * 0.08)
    gain.gain.setValueAtTime(0.12, now + duration * 0.92)
    gain.gain.linearRampToValueAtTime(0, now + duration)
    for (const frequency of [395, 513]) {
      const tone = ctx.createOscillator()
      tone.type = 'triangle'
      tone.frequency.setValueAtTime(frequency, now)
      for (let i = 1; i <= 5; i++)
        tone.frequency.exponentialRampToValueAtTime(frequency * (i % 2 ? 1.85 : 1), now + (duration * i) / 5)
      tone.connect(gain)
      tone.start()
      tone.stop(now + duration)
      this.sirens.push(tone)
    }
  }
  effect(e: Effect, p: Body, yaw: number) {
    const at = e.from ?? e,
      d = dist(at, p)
    const range = e.sound === 'collapse' ? 110 : e.type === 'blast' ? 100 : 58
    const volume = clamp(1 - d / range, 0, 1)
    const stereo = pan(p, at, yaw)
    if (e.type === 'blast' && e.scale >= TANK_BLAST)
      this.play('explosion-big', e.scale === NUKE_BLAST ? Math.max(0.44, volume) : volume, stereo, 0.78)
    this.play(
      e.sound ?? samples[e.type],
      volume * (e.sound === 'collapse' ? 0.7 + e.scale * 0.15 : e.type === 'debris' ? 0.48 : 0.88),
      stereo,
      0.95 + Math.random() * 0.1,
    )
    if (e.type === 'derail') this.play('collapse', volume, stereo)
  }
  private rolling(scene: SceneState, p: Body, yaw: number, silent: boolean) {
    const ctx = this.ctx!
    const now = ctx.currentTime
    for (const [id, loop] of this.rolls) {
      const b = scene.bodies.get(id)
      if (!silent && b?.kind === 'ball' && !b.holder && dist(b, p) - b.w / 2 < 100) continue
      loop.gain.gain.setTargetAtTime(0, now, 0.015)
      loop.source.stop(now + 0.08)
      this.rolls.delete(id)
    }
    if (silent) return
    for (const b of scene.bodies.values()) {
      if (b.kind !== 'ball' || b.holder) continue
      const distance = Math.max(0, dist(b, p) - b.w / 2)
      if (distance >= 100) continue
      let loop = this.rolls.get(b.id)
      if (!loop) {
        const source = ctx.createBufferSource(),
          gain = ctx.createGain(),
          stereo = ctx.createStereoPanner()
        source.buffer = this.stone ??= stoneBuffer(ctx)
        source.loop = true
        gain.gain.value = 0
        source.connect(gain).connect(stereo).connect(this.output!)
        source.start(0, Math.random() * source.buffer.duration)
        loop = { source, gain, pan: stereo }
        this.rolls.set(b.id, loop)
      }
      const volume = (1 - distance / 100) ** 2 * (b.grounded ? 1 : 0.15)
      loop.gain.gain.setTargetAtTime(volume, now, 0.045)
      loop.pan.pan.setTargetAtTime(pan(p, b, yaw), now, 0.04)
      loop.source.playbackRate.setTargetAtTime(clamp(1.2 - b.w * 0.035, 0.65, 1.1), now, 0.1)
    }
  }
  private night(until: number, roomTime: number) {
    const ctx = this.ctx!
    if (until === (this.nightmare?.until ?? 0)) return
    const now = ctx.currentTime
    if (this.nightmare) {
      this.nightmare.gain.gain.setTargetAtTime(0, now, 0.03)
      this.nightmare.source.stop(now + 0.15)
      this.nightmare = undefined
    }
    if (!until || until <= roomTime) return
    const source = ctx.createBufferSource(),
      gain = ctx.createGain()
    source.buffer = this.wind ??= nightBuffer(ctx)
    source.loop = true
    source.connect(gain).connect(this.output!)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(1, now + 0.35)
    source.start()
    // A background tab can stop receiving animation frames before sunrise.
    source.stop(now + (until - roomTime) / 1000)
    this.nightmare = { until, source, gain }
  }
  private motor(car?: Body) {
    const ctx = this.ctx
    if (!ctx) return
    if (!car) {
      this.engine?.stop()
      this.engine = undefined
      this.driving = 0
      return
    }
    const speed = Math.hypot(car.vx, car.vz)
    if (car.id !== this.driving) {
      this.play('door', 0.52)
      this.driving = car.id
    }
    if (!this.engine && !this.engineStarting) {
      this.engineStarting = true
      void this.clips
        .get('engine.wav')
        ?.then((buffer) => {
          if (!buffer || !this.output || !this.driving) return
          const source = (this.engine = ctx.createBufferSource()),
            gain = ctx.createGain()
          source.loop = true
          source.buffer = buffer
          gain.gain.value = 0.36
          source.connect(gain).connect(this.output)
          source.start()
        })
        .finally(() => {
          this.engineStarting = false
        })
    }
    this.engine?.playbackRate.setTargetAtTime(0.87 + speed * 0.029, ctx.currentTime, 0.12)
    const slip = Math.abs(car.vx * Math.cos(car.yaw) + car.vz * Math.sin(car.yaw))
    if (car.grounded && slip > 4 && ctx.currentTime - (this.lastPlayed.get('screech.wav') ?? -1) > 0.66)
      this.play('screech.wav', 0.37)
  }
  update(scene: SceneState, p: Body, yaw: number, paused: boolean, roomTime: number) {
    if (!this.ctx) return
    this.warning(scene.nuke?.remaining || scene.marshalNuke?.remaining || 0)
    const ride = scene.bodies.get(p.ride)
    const silent = paused || this.muted || document.hidden || p.hp <= 0
    const night = powerOn(scene, p.id, 'night')
    this.night(silent ? 0 : (night?.until ?? 0), roomTime)
    this.rolling(scene, p, yaw, silent)
    this.motor(!silent && isVehicle(ride) ? ride : undefined)
    if (silent) return
    const now = this.ctx.currentTime
    const speed = Math.hypot(p.vx, p.vz)
    if (!ride && p.grounded && speed > 1 && now >= this.stepAfter) {
      this.play(steps[this.nextFoot++ % 2], 0.42, 0, 0.95 + Math.random() * 0.1)
      this.stepAfter = now + clamp(1.85 / speed, 0.22, 0.49)
    }
    const voiceAfter = night ? this.growlAfter : this.voiceAfter
    if (now < voiceAfter && now < this.hornAfter) return
    let nearest: Body | undefined,
      range = night ? 28 : 8
    for (const b of scene.bodies.values()) {
      if (b.kind === 'train' && !b.style && now >= this.hornAfter && dist(b, p) < 29) {
        this.play('horn.wav', 0.6, pan(p, b, yaw), 0.57)
        this.hornAfter = now + 10
      }
      if (
        b.kind !== 'npc' ||
        !b.hp ||
        b.stun ||
        b.holder ||
        now < voiceAfter ||
        (!night && now < (this.heard.get(b.id) ?? 0))
      )
        continue
      const d = dist(p, b)
      if (d < range) {
        nearest = b
        range = d
      }
    }
    if (nearest && night) {
      this.play('zombie', 0.95 - 0.026 * range, pan(p, nearest, yaw), 0.76 + Math.random() * 0.42)
      this.growlAfter = now + 2.8 + Math.random() * 1.2
    } else if (nearest) {
      this.play(voices[this.voiceIndex++ % voices.length], 1 - 0.052 * range, pan(p, nearest, yaw))
      this.heard.set(nearest.id, now + 23)
      this.voiceAfter = now + 4.5
    }
  }
}
