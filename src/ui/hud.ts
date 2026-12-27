import { entrance } from '../shared/subway.ts'
import { LAUNCH_PIECES } from '../shared/gravity.ts'
import { droneTarget } from '../shared/drones.ts'
import { grappleTarget } from '../shared/grapple.ts'
import * as T from 'three'
import { dist, clamp } from '../shared/math.ts'
import { bounds, district, mapWidth, mapDepth, ramps } from '../shared/map.ts'
import { ladderNear } from '../shared/structures.ts'
import { usable } from '../shared/simulation.ts'
import {
  ballHolding,
  isVehicle,
  colors,
  isSpeedCar,
  isRocketCar,
  BOSS_HP,
  GRAPPLE,
  isTank,
  weapons,
  MAX_BOMBS,
  skinTones,
  type Body,
  type SceneState,
} from '../shared/state.ts'
import { armedBombs, opponentVisible } from '../shared/weapons.ts'
import { obscured } from '../render/clouds.ts'
import { streetTexture } from '../render/landscape.ts'
import { touch, type Controls } from '../client/input.ts'
import { nickname, saveNickname, room, type Connection } from '../client/connection.ts'
import { icon, weaponIcon } from './icons.ts'

const $ = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector<E>(s)!
function label(selector: string, text: string) {
  const element = $(selector)
  if (element.textContent !== text) element.textContent = text
}
const score = (kills: number) => kills + (kills === 1 ? ' kill' : ' kills')
const buttons = (labels: string[]) =>
  labels.map((l, i) => '<button id="option' + i + '">' + l + '</button>').join('')
const tips = (list: string[][]) => list.map(([k, t]) => '<span><kbd>' + k + '</kbd>' + t + '</span>').join('')
const hints = [
  tips([
    ['WASD', 'Move'],
    [icon('mouse'), 'Mouse look'],
    ['F', 'Fire'],
    ['Space', 'Jump'],
  ]),
  tips([
    ['WASD', 'Drive'],
    ['Space', 'Brake'],
    ['F', 'Fire'],
    ['E', 'Exit'],
  ]),
  tips([
    ['E', 'Place'],
    ['F', 'Launch'],
  ]),
  tips([
    ['E', 'Leave train'],
    ['Space', 'Jump'],
    ['F', 'Fire'],
  ]),
  tips([
    ['Space', 'Hold to boost'],
    ['W/S', 'Pitch'],
    ['A/D', 'Turn'],
    ['E', 'Exit'],
  ]),
  tips([
    ['Tap F', 'Grab'],
    ['Hold F', 'Gather'],
  ]),
  tips([
    ['Hold F', 'Gather'],
    ['E', 'Destroy'],
  ]),
  tips([
    ['Release F', 'Roll'],
    ['E', 'Destroy'],
  ]),
  tips([
    ['Hold F', 'Swing'],
    ['WASD', 'Steer'],
    ['Release F', 'Let go'],
  ]),
]
export class Hud {
  city = streetTexture(1024, true)
  tab = ''
  controls: Controls
  server: Connection
  noticeUntil = 0
  nextMap = 0
  lastHeading = NaN
  hint = -1
  lastHealth = 100
  lastWeapon = -1
  constructor(controls: Controls, server: Connection, toggleSound: () => boolean, muted: boolean) {
    this.controls = controls
    this.server = server
    document.body.classList.toggle('touch', touch)
    document
      .querySelectorAll<HTMLElement>('[data-icon]')
      .forEach((e) => (e.innerHTML = icon(e.dataset.icon!)))
    $('#slots').innerHTML = weapons
      .map(
        (w, i) =>
          '<button aria-label="' +
          w +
          '" title="' +
          w +
          '"><span>' +
          (i + 1) +
          '</span>' +
          weaponIcon(i) +
          '</button>',
      )
      .join('')
    document.querySelectorAll<HTMLButtonElement>('#slots button').forEach((b, i) => {
      const select = () => {
        if (!controls.inTank && !controls.paused) controls.state.weapon = i + 1
      }
      // A second touch on a slot won't generate a click while the stick is captured.
      b.onpointerdown = (e) => {
        if (e.button === 0) select()
      }
      b.onclick = (e) => {
        if (!e.detail) select()
      }
    })
    $('#menu').onclick = () => this.menu('pause')
    $('#online').onclick = () => this.menu('room')
    $('#map').onclick = () => this.menu('map')
    if (muted) $('#audio i').innerHTML = icon('mute')
    $('#audio').onclick = () => ($('#audio i').innerHTML = icon(toggleSound() ? 'mute' : 'volume'))
    $('#full').onclick = async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }
    if (!document.fullscreenEnabled) $('#full').hidden = true
    $('#close').onclick = () => this.menu('')
    $('#panel').oncancel = (e) => {
      e.preventDefault()
      this.menu('')
    }
    $('#panel').onclick = (e) => {
      if (e.target === $('#panel')) this.menu('')
    }
  }
  waiting() {
    const retry = this.server.status !== 'Connecting'
    label('#loading small', this.server.status + ' · ' + room + (retry ? ' · Retrying…' : ''))
    $('#loading a').hidden = !retry
  }
  requireUpdate() {
    if (document.pointerLockElement) document.exitPointerLock()
    this.controls.paused = true
    this.controls.reset()
    const dialog = $<HTMLDialogElement>('#panel')
    $('#close').hidden = true
    $('h1').textContent = 'Haven 2 updated'
    $('#content').innerHTML =
      '<p>Refresh the page to play the latest version.</p><button class="primary" id="refresh">Refresh to play</button>'
    if (!dialog.open) dialog.showModal()
    $('#refresh').onclick = () => location.reload()
    $('#refresh').focus()
  }
  menu(tab: string) {
    if (this.server.outdated) return
    const dialog = $<HTMLDialogElement>('#panel'),
      body = $('#content')
    if (this.tab === 'join') {
      saveNickname($<HTMLInputElement>('#name').value)
      this.server.start()
      tab = ''
    }
    if (this.tab === tab || !tab || (tab === 'pause' && this.tab)) {
      this.tab = ''
      this.controls.paused = false
      dialog.close()
      return
    }
    if (document.pointerLockElement) document.exitPointerLock()
    this.controls.paused = true
    this.controls.reset()
    this.tab = tab
    if (!dialog.open) dialog.showModal()
    $('h1').textContent = (
      { join: 'Haven 2', room: 'Multiplayer', map: 'City map', help: 'Controls', pause: 'Haven 2' } as Record<
        string,
        string
      >
    )[tab]
    const option = (i: number, cb: () => void) => ($('#option' + i).onclick = cb)
    if (tab === 'join') {
      body.innerHTML =
        '<label for="name">Display name</label><input id="name" maxlength="16" autocomplete="nickname" placeholder="Guest"><button id="play" class="primary">Play</button>'
      if (!touch) $('#name').focus()
      $('#play').onclick = () => this.menu('')
      $('#name').onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) this.menu('')
      }
    } else if (tab === 'pause') {
      body.innerHTML = buttons(['Resume', 'Controls', 'Multiplayer', 'City map', 'Respawn somewhere new'])
      option(0, () => this.menu(''))
      option(1, () => this.menu('help'))
      option(2, () => this.menu('room'))
      option(3, () => this.menu('map'))
      option(4, () => {
        this.controls.state.respawn = true
        this.menu('')
      })
    } else if (tab === 'help') {
      const rows = touch
        ? [
            ['Move / drive', 'Left stick'],
            ['Look / aim', 'Swipe the world'],
            ['Switch weapons', 'Tap a slot'],
            ['Shoot / grab / launch', 'Crosshair'],
            ['Trigger pipe bombs', 'Detonate'],
            ['Enter / exit / place / ladder', 'Hand'],
            ['Jump / brake / jet boost', 'Up arrow'],
          ]
        : [
            ['Move / drive', 'W A S D'],
            ['Free look', 'Click, then move mouse'],
            ['Release mouse', 'Esc'],
            ['Shoot / grab / launch', 'Left click or F'],
            ['Trigger pipe bombs', 'R'],
            ['Enter / exit / place / ladder', 'E'],
            ['Jump / brake / jet boost', 'Space'],
            ['Sprint', 'Shift'],
            ['Weapons', '1–6 or scroll'],
            ['Map', 'M'],
          ]
      body.innerHTML =
        rows.map(([a, b]) => '<article>' + a + '<kbd>' + b + '</kbd></article>').join('') +
        '<p>Look for diamonds on the map. The lime Comet is built for speed. In the cyan Jetstream, hold the jump control to fly. Steer normally and push forward to climb or back to dive. Release boost to land.</p><p>Gold squares on the map mark tanks. Aim the turret and fire heavy rockets while driving. Exit to use your weapons and remote.</p><p>Throw up to eight sticky pipe bombs with slot 3. The remote triggers all your bombs, even after you change weapons.</p><p>Use the hand button or E at an outside ladder, then move forward or back to climb. Open the player list to change skin tone.</p>' +
        `<p>Slot 4 grabs one object with a tap. Hold fire to gather a ball. At ${LAUNCH_PIECES} pieces, release fire to roll it or use the hand action to destroy it. After one minute the ball and its contents turn to dust. Rolling balls kill on contact and derail trains.</p>` +
        '<p>Slot 5 launches a drone at another player. Face your target and fire. All weapons have infinite ammo. You keep them when you respawn.</p>' +
        '<p>In slot 6, aim near a roof edge or corner. The green diamond shows where the hook will catch. Hold fire to swing and steer with movement. Release on the upswing to fly. Hook another building or switch weapons and shoot in midair. Landing starts a five-second grapple cooldown.</p>' +
        buttons(['Resume'])
      option(0, () => this.menu(''))
    } else if (tab === 'room') {
      body.innerHTML =
        '<article>Room <b>' +
        room +
        '</b></article><div id="roster"></div><input id="link" readonly aria-label="Room link">' +
        buttons(['Copy invite link', 'New room', room === 'solo' ? 'Join Ocean Drive' : 'Play solo']) +
        '<p>Display name</p><input id="name" maxlength="16" aria-label="Display name"><p>Skin tone</p><div id="tones" role="group" aria-label="Skin tone"></div><button id="rename">Save and rejoin</button>'
      const link = $<HTMLInputElement>('#link'),
        name = $<HTMLInputElement>('#name')
      name.value = nickname
      let selected = this.server.scene.bodies.get(this.server.id)?.style ?? 0
      const choices = skinTones.map((color, index) => {
        const button = document.createElement('button')
        button.setAttribute('aria-label', 'Skin tone ' + (index + 1))
        button.style.backgroundColor = color
        button.setAttribute('aria-pressed', String(selected === index))
        button.onclick = () => {
          selected = index
          choices.forEach((el, i) => el.setAttribute('aria-pressed', String(i === index)))
        }
        $('#tones').appendChild(button)
        return button
      })
      link.value = location.origin + '/?room=' + room
      if (this.server.local) {
        link.hidden = true
        $('#option0').hidden = true
      }
      option(0, async () => {
        try {
          await navigator.clipboard.writeText(link.value)
          $('#option0').textContent = 'Copied!'
        } catch {
          link.select()
          $('#option0').textContent = 'Select and copy the link'
        }
      })
      option(1, () => (location.search = '?room=' + crypto.getRandomValues(new Uint32Array(2)).join('-')))
      option(2, () => (location.search = room === 'solo' ? '' : '?room=solo'))
      name.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) $('#rename').click()
      }
      $('#rename').onclick = () => {
        saveNickname(name.value)
        localStorage.setItem('tone', String(selected))
        location.reload()
      }
    } else {
      body.innerHTML =
        '<canvas width="740" height="740"></canvas><p>M · Central Station &nbsp; Dashed rail · Subway<br>Pink · Trampolines &nbsp; Orange · Ramps &nbsp; Gold · Tanks<br>Lime diamond · Comet &nbsp; Cyan diamond · Jetstream</p>'
      this.nextMap = 0
    }
  }
  notify(text: string, duration = 2200) {
    this.noticeUntil = performance.now() + duration
    $('#notice').textContent = text
  }
  radar(ctx: CanvasRenderingContext2D, s: SceneState, p: Body, yaw: number, full = false) {
    const n = ctx.canvas.width / 2,
      zoom = full ? (2 * n - 72) / Math.max(mapWidth, mapDepth) : 3.05
    ctx.save()
    ctx.translate(n, n)
    ctx.rotate(-yaw)
    ctx.scale(zoom, zoom)
    ctx.translate(
      full ? -(bounds.west + bounds.east) / 2 : -p.x,
      full ? -(bounds.north + bounds.south) / 2 : -p.z,
    )
    ctx.fillStyle = '#275160'
    ctx.fillRect(bounds.west - mapDepth, bounds.north - mapDepth, mapWidth + 2 * mapDepth, 3 * mapDepth)
    ctx.drawImage(this.city, bounds.west, bounds.north, mapWidth, mapDepth)
    ctx.lineWidth = 1.4
    ctx.strokeStyle = '#131f31'
    for (const b of s.bodies.values()) {
      if (b === p || (!full && b.kind === 'player') || ballHolding(s, b)) continue
      if (b.pieces) {
        ctx.fillStyle = b.holder ? '#56faff' : '#ff952e'
        ctx.beginPath()
        const radius = Math.max(b.w / 2, full ? 4 : 2)
        ctx.arc(b.x, b.z, radius, 0, Math.PI * 2)
        if (!b.holder) {
          const angle = Math.atan2(b.vz, b.vx)
          ctx.moveTo(b.x + radius * Math.cos(angle - 0.75), b.z + radius * Math.sin(angle - 0.75))
          const tip = radius + 9 / zoom
          ctx.lineTo(b.x + tip * Math.cos(angle), b.z + tip * Math.sin(angle))
          ctx.lineTo(b.x + radius * Math.cos(angle + 0.75), b.z + radius * Math.sin(angle + 0.75))
        }
        ctx.fill()
        ctx.stroke()
        continue
      }
      if (b.hp && (isSpeedCar(b) || isRocketCar(b))) {
        ctx.save()
        ctx.translate(b.x, b.z)
        ctx.rotate(yaw + Math.PI / 4)
        ctx.scale(1 / zoom, 1 / zoom)
        ctx.fillStyle = colors[b.style]
        ctx.lineWidth = 2
        ctx.fillRect(-6, -6, 12, 12)
        ctx.strokeRect(-6, -6, 12, 12)
        ctx.restore()
        continue
      }
      const c = (
        {
          player: '#a4ff40',
          pad: '#ff65af',
          car: '#ececea',
          tank: '#ffd345',
          boss: '#ff3b43',
          train: '#ff6223',
          drone: '#ff2f27',
        } as Record<string, string>
      )[b.kind]
      if (!c || !b.hp || (full && b.kind === 'car')) continue
      if (isTank(b)) {
        ctx.fillStyle = c
        ctx.fillRect(b.x - 3, b.z - 3, 6, 6)
        ctx.strokeRect(b.x - 3, b.z - 3, 6, 6)
        continue
      }
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.arc(b.x, b.z, b.kind === 'car' ? 1.3 : full ? 3.2 : 2.4, 0, 7)
      ctx.fill()
      ctx.stroke()
    }
    for (const r of ramps) {
      ctx.fillStyle = '#ffa12f'
      ctx.beginPath()
      ctx.moveTo(r.x, r.z - 3)
      ctx.lineTo(r.x + 3, r.z + 2)
      ctx.lineTo(r.x - 3, r.z + 2)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(entrance.east, entrance.z)
    ctx.rotate(yaw)
    ctx.scale(1 / zoom, 1 / zoom)
    ctx.fillStyle = '#00676e'
    ctx.strokeStyle = '#fff9df'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, full ? 12 : 15, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fff9df'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = full ? 'bold 16px sans-serif' : 'bold 20px sans-serif'
    ctx.fillText('M', 0, 1)
    ctx.restore()
    ctx.translate(p.x, p.z)
    ctx.rotate(this.controls.state.yaw)
    const arrow = (full ? 1.9 : 3) / zoom
    ctx.scale(arrow, arrow)
    ctx.beginPath()
    ctx.moveTo(0, -10)
    ctx.lineTo(6, 6)
    ctx.lineTo(0, 3)
    ctx.lineTo(-6, 6)
    ctx.closePath()
    ctx.fillStyle = '#ceff44'
    ctx.fill()
    ctx.strokeStyle = '#0e1725'
    ctx.lineWidth = 1.6
    ctx.stroke()
    ctx.restore()
    if (!full) {
      ctx.save()
      ctx.translate(n, n)
      ctx.rotate(-yaw)
      ctx.translate(0, -n + 25)
      ctx.rotate(yaw)
      ctx.fillStyle = '#0d1722'
      ctx.beginPath()
      ctx.arc(0, 0, 20, 0, 7)
      ctx.fill()
      ctx.fillStyle = 'white'
      ctx.font = 'bold 24px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('N', 0, 8)
      ctx.restore()
    }
  }
  compass(yaw: number) {
    const ctx = $<HTMLCanvasElement>('#compass').getContext('2d')!
    ctx.clearRect(0, 0, 680, 110)
    const base = (yaw * 180) / Math.PI
    ctx.textAlign = 'center'
    ctx.font = 'bold 30px Barlow'
    for (let i = Math.floor(base / 5) - 14; i <= Math.floor(base / 5) + 14; i++) {
      const x = 340 + (i * 5 - base) * 5
      ctx.globalAlpha = clamp((340 - Math.abs(x - 340)) / 120, 0, 1)
      ctx.fillStyle = '#fff'
      if (i % 9 === 0)
        ctx.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(((i / 9) % 8) + 8) % 8], x, 57)
      else ctx.fillRect(x - 1.5, 39, 3, i % 3 === 0 ? 20 : 10)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#caff42'
    ctx.beginPath()
    ctx.moveTo(340, 23)
    ctx.lineTo(329, 7)
    ctx.lineTo(351, 7)
    ctx.fill()
  }
  draw(p: Body, view: T.PerspectiveCamera) {
    const now = performance.now(),
      s = this.server.scene,
      i = this.controls.state,
      ride = s.bodies.get(p.ride)
    $('#loading').hidden = true
    const players = [...s.bodies.values()].filter((b) => b.kind === 'player')
    label('#online span', this.server.status === 'Online' ? players.length + ' Online' : this.server.status)
    label('#district span', district(p))
    const tank = isTank(ride)
    label('#kills', score(p.kills))
    if (this.tab === 'room') label('#roster', players.map((b) => b.name + ' · ' + score(b.kills)).join('\n'))
    for (const event of this.server.eliminations.splice(0)) {
      if (p.id !== event.killer && p.id !== event.victim) continue
      const notice = document.createElement('div')
      notice.textContent =
        p.id === event.killer ? 'You killed ' + event.victimName : 'Killed by ' + event.killerName
      $('#eliminations').appendChild(notice)
      setTimeout(() => notice.remove(), 3600)
    }
    const nuke = s.marshalNuke?.target ? s.marshalNuke : s.nuke
    const raid = !!nuke?.target
    $('#raid').hidden = !raid
    if (raid) {
      const name = s.bodies.get(nuke.target)?.name ?? 'Opponent'
      label('#raid small', nuke.target === p.id ? 'Incoming strike · You are the target' : 'Target · ' + name)
      label('#raid strong', 'Nuke launch in ' + Math.ceil(nuke.remaining / 1000) + '...')
    }
    $('#notice').hidden = raid || this.noticeUntil < now
    if (!raid && players.length === 1 && [s.nuke, s.marshalNuke].some((n) => n && dist(p, n) < 3))
      this.notify('Nuke · Needs another player', 400)
    if (now >= this.nextMap) {
      this.nextMap = now + 85
      this.radar($<HTMLCanvasElement>('#map canvas').getContext('2d')!, s, p, i.yaw)
      if (this.tab === 'map')
        this.radar($<HTMLCanvasElement>('#content canvas').getContext('2d')!, s, p, 0, true)
    }
    if (!touch && innerWidth > 930 && i.yaw !== this.lastHeading) {
      this.compass(i.yaw)
      this.lastHeading = i.yaw
    }
    const jet = isRocketCar(ride)
    const pieces = s.bodies.get(p.held)?.pieces?.length ?? 0
    const ready = pieces >= LAUNCH_PIECES
    let hint = i.weapon === GRAPPLE ? 8 : i.weapon === 4 ? 5 : 0
    if (ride) hint = jet ? 4 : isVehicle(ride) ? 1 : 3
    if (p.held) hint = pieces ? (ready ? 7 : 6) : 2
    if (this.hint !== hint) {
      this.hint = hint
      $('#tips').innerHTML = hints[hint]
      $('#jump').setAttribute('aria-label', jet ? 'Hold to boost' : 'Jump')
      $('#jump').innerHTML = jet ? 'Boost' : '<i>' + icon('jump') + '</i>'
    }
    const weapon = tank ? -2 : i.weapon
    if (this.lastWeapon !== weapon) {
      this.lastWeapon = weapon
      if (weapon === 4 && touch) this.notify('Hold fire to gather a ball')
      $('#slots').hidden = tank
      Array.from($('#slots').children).forEach((b, j) => b.classList.toggle('active', j + 1 === i.weapon))
      $('#weapon span').textContent = tank ? 'Tank rocket' : weapons[i.weapon - 1]
    }
    const count = armedBombs(s, p.id).length
    $('#remote').hidden = tank || !count || !p.hp
    if (count) label('#remote b', String(count))
    if (weapon === 3) label('#weapon span', count >= MAX_BOMBS ? 'Remote full' : 'Pipe bomb')
    if (weapon === 4) {
      const charge = ready ? pieces + ' · Release to roll' : pieces + '/' + LAUNCH_PIECES + ' · Hold fire'
      label('#weapon span', pieces ? charge : 'Gravity gun')
    }
    const lock = weapon === 5 ? droneTarget(s, p, i.yaw, i.pitch) : undefined
    if (weapon === 5) {
      const active = [...s.bodies.values()].some((b) => b.kind === 'drone' && b.owner === p.id)
      label(
        '#weapon span',
        active ? 'Drone in flight' : lock ? 'Target · ' + lock.name : 'Needs another player',
      )
    }
    const cooldown = Math.ceil((p.grappleReadyAt - Date.now() - this.server.clockOffset) / 1000)
    const slot = $('#slots').children[GRAPPLE - 1] as HTMLButtonElement
    if (cooldown > 0) {
      if (slot.dataset.cooldown !== String(cooldown)) slot.dataset.cooldown = String(cooldown)
    } else if (slot.dataset.cooldown) delete slot.dataset.cooldown
    const marker = $('#hook-target')
    const target =
      weapon === GRAPPLE && !p.hook && cooldown <= 0 && !this.tab
        ? grappleTarget(s, p, i.yaw, i.pitch)
        : undefined
    marker.hidden = !target
    if (target) {
      const v = new T.Vector3().copy(target).project(view)
      marker.style.left = clamp((1 + v.x) * 50, 3, 97) + '%'
      marker.style.top = clamp((1 - v.y) * 50, 3, 97) + '%'
    }
    if (weapon === GRAPPLE) {
      let status = target ? 'Hold fire to swing' : 'Grapple · Aim at an edge'
      if (p.held) status = 'Launch object'
      else if (ride || p.ladder) status = 'Grapple · Use on foot'
      else if (cooldown > 0) status = 'Grapple · ' + cooldown + 's'
      else if (p.hook) status = 'Release to fly'
      label('#weapon span', status)
    }
    const model = jet ? 'Jetstream' : isSpeedCar(ride) ? 'Comet' : ''
    label('#vehicle-status', ride?.tires ? 'Steering lost' : model)
    if (this.lastHealth !== p.hp) {
      if (this.lastHealth > p.hp) {
        $('#hurt').style.opacity = '1'
        setTimeout(() => ($('#hurt').style.opacity = '0'), 180)
      }
      this.lastHealth = p.hp
      $('#health b').style.width = p.hp + '%'
      $('#health span').textContent = '' + Math.ceil(p.hp)
    }
    const ladder = ladderNear(s, p)
    const near = ladder || p.ladder || ride || p.held ? undefined : usable(s, p)
    const prompt = !p.hp
      ? 'Respawning…'
      : p.ladder
        ? touch
          ? 'Stick up / down'
          : 'W / S to climb'
        : ladder
          ? 'Climb ladder'
          : pieces
            ? 'Destroy ball'
            : p.held && !ride
              ? 'Place'
              : near?.kind === 'train'
                ? 'Ride train'
                : near?.kind === 'pad'
                  ? 'Pick up trampoline'
                  : ''
    const ctx = $('#context')
    ctx.hidden = !prompt
    if (near && prompt && p.hp) {
      const v = new T.Vector3(near.x, near.y + near.h * 0.5 + 0.31, near.z).project(view)
      const visible = v.z < 1 && Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.5
      ctx.style.left = visible ? (1 + v.x) * 50 + '%' : ''
      ctx.style.bottom = visible ? (1 - v.y) * 50 + '%' : ''
    } else {
      ctx.style.left = ctx.style.bottom = ''
    }
    if (prompt && ctx.dataset.prompt !== prompt) {
      ctx.dataset.prompt = prompt
      ctx.innerHTML = (p.hp ? '<kbd>' + (touch ? icon('hand') : 'E') + '</kbd>' : '') + prompt
    }
    const roomTime = Date.now() + this.server.clockOffset
    const labels = $('#labels'),
      used = new Set<string>()
    for (const b of s.bodies.values()) {
      if (!b.hp || (b.kind !== 'player' && b.kind !== 'drone' && b.kind !== 'boss')) continue
      if (b === p && (isVehicle(ride) || dist(view.position, p) < 2.35)) continue
      if (dist(p, b) >= (b.kind === 'drone' ? 50 : 95) || obscured(s.clouds, view.position, b, roomTime))
        continue
      const v = new T.Vector3(b.x, b.y + b.h / 2 + 0.42, b.z).project(view)
      if (v.z > 1 || v.z < 0 || Math.abs(v.x) > 1) continue
      if (b.kind === 'player' && b !== p && !opponentVisible(s, p, view.position, b)) continue
      const id = 'tag' + b.id
      used.add(id)
      let tag = document.getElementById(id)
      if (!tag) {
        tag = document.createElement('div')
        tag.id = id
        tag.appendChild(document.createTextNode(''))
        tag.appendChild(document.createElement('b'))
        labels.appendChild(tag)
      }
      tag.style.left = (1 + v.x) * 50 + '%'
      tag.style.top = (1 - v.y) * 50 + '%'
      tag.classList.toggle('target', b === lock)
      tag.classList.toggle('self', b === p)
      const text =
        b.kind === 'drone'
          ? b.target === p.id
            ? '⚠ INCOMING'
            : 'DRONE'
          : b.kind === 'player' && b !== p
            ? b.name + ' · ' + score(b.kills)
            : b.name
      if (tag.firstChild!.nodeValue !== text) tag.firstChild!.nodeValue = text
      const bar = tag.lastElementChild as HTMLElement
      const width = (b.kind === 'boss' ? (b.hp * 100) / BOSS_HP : b.hp) + '%'
      if (bar.style.width !== width) bar.style.width = width
    }
    for (const tag of Array.from(labels.children)) if (!used.has(tag.id)) tag.remove()
  }
}
