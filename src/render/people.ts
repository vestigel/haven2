import { playerSkin } from '../shared/skins.ts'
import * as T from 'three'
import { underwater } from '../shared/earth.ts'
import { GRAPPLE, NET_MISSILE, skinTones, type Body } from '../shared/state.ts'
import { Model } from './shapes.ts'
import { surface, type Earth } from '../shared/map.ts'

export const shirts = ['#f7b12b', '#32bbac', '#fff7e2', '#eb4273', '#4477d9', '#9466c0', '#25c4ea']
const ink = '#172136',
  white = '#fff5db'
function gun(parent: T.Object3D, i: number) {
  const m = new Model()
  if (i === GRAPPLE) {
    m.box(ink, 0, -0.04, 0, 0.12, 0.28, 0.14, -0.25)
    m.box('#ffad1a', 0, 0.05, -0.12, 0.21, 0.2, 0.45)
    m.cyl(ink, 0, 0, -0.35, 0.115, 0.26, Math.PI / 2)
    m.cyl('#afff52', 0, 0, -0.43, 0.12, 0.045, Math.PI / 2)
    m.cyl(ink, 0, 0.045, 0.015, 0.155, 0.29, 0, Math.PI / 2)
    m.cyl('#afff52', 0, 0.045, 0.015, 0.104, 0.31, 0, Math.PI / 2)
    m.cyl('#394961', 0, 0.045, 0.015, 0.055, 0.33, 0, Math.PI / 2)
  } else if (i === 5) {
    m.box(ink, 0, 0, 0, 0.44, 0.13, 0.31)
    m.box('#4feaba', 0, 0.073, -0.03, 0.29, 0.02, 0.19)
    for (const k of [-1, 1]) m.cyl(ink, k * 0.18, 0.15, -0.12, 0.014, 0.27)
  } else if (i === 3) {
    m.cyl('#485761', 0, 0, 0, 0.065, 0.38)
    m.cyl('#ea5634', 0, 0.1, 0, 0.069, 0.06)
    m.cyl('#ffc62f', 0, 0.24, 0, 0.013, 0.11)
  } else if (i === NET_MISSILE) {
    m.box(ink, 0, -0.05, 0, 0.11, 0.32, 0.14, -0.22)
    m.cyl(ink, 0, 0.09, 0.05, 0.13, 1.08, Math.PI / 2)
    m.box(ink, 0, 0.25, -0.1, 0.11, 0.16, 0.21)
    m.box('#53fff2', 0, 0.26, 0.01, 0.085, 0.09, 0.02)
    m.cyl('#ffc23d', 0, 0.09, 0.5, 0.16, 0.09, Math.PI / 2)
    m.cyl('#227385', 0, 0.09, -0.55, 0.19, 0.34, Math.PI / 2)
    for (const z of [-0.4, -0.53, -0.66]) m.cyl('#53fff2', 0, 0.09, z, 0.2, 0.04, Math.PI / 2)
    m.cyl('#ffc23d', 0, 0.09, -0.79, 0.18, 0.16, -Math.PI / 2, 0, 10, 0.35)
  } else if (i === 2) {
    m.cyl('#556146', 0, 0.08, 0, 0.13, 1.02, Math.PI / 2)
    m.cyl(ink, 0, 0.08, 0.45, 0.17, 0.2, Math.PI / 2)
    m.cyl('#ec692d', 0, 0.08, -0.61, 0.15, 0.28, -Math.PI / 2, 0, 8, 0)
  } else if (i === 4) {
    m.box(ink, 0, 0.04, -0.13, 0.23, 0.25, 0.45)
    m.cyl('#20ffff', 0, 0.05, -0.31, 0.14, 0.18, Math.PI / 2)
    for (const x of [-0.15, 0.15]) m.box('#ff9f23', x, 0.05, -0.42, 0.062, 0.15, 0.36)
  } else {
    m.box('#172030', 0, 0, 0, 0.099, 0.19, 0.121, -0.2)
    m.box('#374053', 0, 0.115, -0.12, 0.123, 0.13, 0.57)
    m.box('#181d27', 0, 0.086, -0.41, 0.116, 0.145, 0.39)
    m.box('#161c25', 0, 0.055, 0.28, 0.137, 0.19, 0.31)
    m.box('#242733', 0, -0.02, -0.17, 0.078, 0.31, 0.108, -0.25)
    m.cyl('#151a23', 0, 0.11, -0.72, 0.039, 0.31, Math.PI / 2)
    m.box('#111827', 0, 0.207, -0.048, 0.084, 0.075, 0.109)
  }
  m.mesh(parent)
}
const ziplineCable = new T.MeshLambertMaterial({ color: '#23eaff' })
// The right shoulder is the pivot for the whole assembly. Keep the hook
// head full size as the line spools out, even when looking away mid-swing.
function grappleLine(weapon: T.Group, arm: T.Group, parent: T.Group) {
  const cable = new Model()
  cable.cyl('#cbff51', 0, 0, -0.5, 0.034, 1, -Math.PI / 2)
  const line = cable.mesh(weapon)
  const grappleCable = line.material
  line.position.z = -0.47
  const claw = new Model()
  claw.cyl(ink, 0, 0, 0.08, 0.07, 0.22, Math.PI / 2)
  claw.cyl('#ffb423', 0, 0, 0, 0.135, 0.18, -Math.PI / 2, 0, 6, 0)
  for (const side of [-1, 1]) {
    claw.box(ink, side * 0.12, 0, 0.06, 0.06, 0.09, 0.26, 0, side * 1.09)
    claw.box('#ffc434', side * 0.21, 0, 0.13, 0.055, 0.08, 0.14, 0, -side * 0.38)
  }
  const head = claw.mesh(weapon)
  const delta = new T.Vector3(),
    inverse = new T.Quaternion()
  let reach = 0
  return (dt: number, hook: Body['hook']) => {
    if (hook) {
      line.material = hook.kind === 'zipline' ? ziplineCable : grappleCable
      delta
        .copy(hook)
        .sub(parent.position)
        .applyQuaternion(inverse.copy(parent.quaternion).invert())
        .sub(arm.position)
      const yaw = Math.atan2(-delta.x, -delta.z)
      const pitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z))
      reach = Math.min(reach + dt * 360, Math.max(0, delta.length() - 1.04))
      arm.rotation.set(Math.PI / 2 + pitch, yaw, 0, 'YXZ')
      weapon.rotation.set(pitch, yaw, 0, 'YXZ')
      weapon.position.copy(arm.position).add(delta.setLength(0.57))
    } else reach = 0
    line.visible = reach > 0
    line.scale.z = reach
    head.position.z = -0.47 - reach
  }
}
const shine = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
const frost = new T.MeshBasicMaterial({
  color: '#70dfff',
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
})
// Two sets of winding cords cross at each ring and cinch above the head.
function captureNet(parent: T.Group) {
  const mesh = new Model()
  const radii = [0.39, 0.45, 0.52, 0.61, 0.69, 0.7, 0.7, 0.68, 0.54, 0.42, 0.36, 0.08]
  const point = (row: number, index: number, offset: number): [number, number, number] => {
    const angle = ((index + offset) * Math.PI) / 10
    return [radii[row] * Math.cos(angle), row * 0.19 - 0.91, radii[row] * 0.8 * Math.sin(angle)]
  }
  for (let row = 0; row < radii.length - 1; row++) {
    for (let i = row % 2; i < 20; i += 2) {
      for (const side of [-1, 1]) {
        const j = i + side
        mesh.face(
          side === 1 ? '#ffcf42' : '#fff3a0',
          point(row, i, -0.12),
          point(row, i, 0.12),
          point(row + 1, j, 0.12),
          point(row + 1, j, -0.12),
        )
      }
    }
  }
  mesh.cyl('#15e5da', 0, 1.18, 0, 0.115, 0.13)
  for (let i = 0; i < 10; i++) mesh.box('#15e5da', ...point(0, 2 * i, 0), 0.087, 0.09, 0.087)
  const net = new T.Mesh(mesh.geometry(), shine)
  parent.add(net)
  return net
}

function iceBlock(parent: T.Group) {
  const block = new T.Group()
  const glass = new T.Mesh(new T.BoxGeometry(1.48, 2.14, 1.48), frost)
  glass.position.y = 0.13
  block.add(glass)
  const edges = new Model()
  for (const side of [-1, 1]) {
    const u = 0.74 * side
    for (const sign of [-1, 1]) {
      const v = 0.74 * sign
      const y = 0.13 + sign * 1.07
      edges.box('#d8ffff', u, 0.13, v, 0.04, 2.14, 0.04)
      edges.box('#92eaff', u, y, 0, 0.055, 0.055, 1.5)
      edges.box('#cfffff', 0, y, u, 1.5, 0.055, 0.055)
      edges.cyl('#9eefff', u * 0.8, -0.72, v, 0.18, 0.48, 0, -side * 0.48, 5, 0)
    }
    for (const x of [0.26, 0.42])
      edges.box('#daffff', x, 0.74, u, x === 0.26 ? 0.05 : 0.022, 0.54, 0.025, 0, 0, -0.61)
  }
  block.add(new T.Mesh(edges.geometry(), shine))
  parent.add(block)
  return block
}

const glow = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  vertexShader: `varying vec2 v;
    void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec2 v;
    void main(){
      vec2 d=vec2(abs(v.x-.5)-.18, (v.y-.5)*.55);
      float r=length(d);
      gl_FragColor=vec4(mix(vec3(1.,.04,.005),vec3(1.,.92,.41),1.-smoothstep(.025,.06,r)),
        .72*exp(-r*r*76.)+1.-smoothstep(.065,.085,r));
    }`,
})
function glowingEyes(head: T.Group) {
  const eyes = new T.Mesh(new T.PlaneGeometry(0.48, 0.264), glow)
  eyes.position.set(0, 0.185, -0.217)
  eyes.rotation.y = Math.PI
  head.add(eyes)
  return eyes
}

export function person(parent: T.Group, b: Body, zombie = false) {
  const boss = b.kind === 'boss'
  const player = b.kind === 'player' || boss
  if (boss) parent.scale.setScalar(b.h / 1.88)
  const look = b.kind === 'player' ? playerSkin(b.style) : undefined
  const stripe = look?.stripe ?? white
  const skin = zombie
    ? ['#9ecb77', '#81bda2', '#b6c877'][b.id % 3]
    : (look?.skin ?? skinTones[(boss ? b.style : b.id * 5) % skinTones.length])
  const hair = look?.hair ?? ['#332636', '#824831', '#d89e56', '#472d26', '#c0b1a1'][b.id % 5]
  const shirt = zombie
    ? ['#64516c', '#69544c', '#45556a', '#546348'][b.id % 4]
    : boss
      ? '#213652'
      : (look?.jacket ?? shirts[b.style])
  const segments: T.Group[] = []
  const joints = (x: number, y: number, z: number) => {
    const group = new T.Group()
    group.position.set(x, y, z)
    parent.add(group)
    segments.push(group)
    return group
  }
  const torso = joints(0, -0.13, 0),
    head = joints(0, 0.47, 0)
  let m = new Model()
  m.box(ink, 0, 0.03, 0, 0.49, 0.22, 0.36)
  m.box(shirt, 0, 0.33, 0, 0.55, 0.553, 0.395)
  m.box(shirt, 0, 0.545, 0, 0.61, 0.17, 0.38)
  if (player) {
    m.box(look?.cuff ?? '#ad271c', 0, 0.095, 0, 0.56, 0.082, 0.409)
    m.box(stripe, 0, 0.129, 0, 0.57, 0.026, 0.417)
    m.box(look?.cuff ?? '#d8361b', 0, 0.565, 0.144, 0.452, 0.182, 0.257, -0.36)
    m.box(look?.jacket ?? '#ff6830', 0, 0.6, 0.146, 0.48, 0.137, 0.286, -0.22)
    m.box(ink, 0, 0.334, -0.201, 0.043, 0.55, 0.03)
    // Lightning patch on the back of the jacket.
    m.face(
      stripe,
      [-0.036, 0.48, 0.205],
      [0.105, 0.48, 0.205],
      [-0.018, 0.324, 0.205],
      [-0.136, 0.324, 0.205],
    )
    m.face(stripe, [0.13, 0.373, 0.206], [-0.026, 0.367, 0.206], [-0.112, 0.16, 0.206])
    m.box(ink, -0.068, 0.345, 0.217, 0.057, 0.655, 0.038, 0, 0, -0.64)
    m.box('#343447', -0.18, 0.133, 0.24, 0.213, 0.15, 0.078, 0, 0, -0.23)
  }
  if (zombie) {
    for (const k of [-1, 1]) {
      m.box(skin, k * 0.085, 0.33 + k * 0.07, -0.197, 0.22, 0.045, 0.018, 0, 0, -0.42)
      m.box(shirt, k * 0.18, 0.055, -0.192, 0.12, 0.14, 0.025, 0, 0, k * 0.3)
    }
  }
  m.box(skin, 0, 0.658, 0, 0.199, 0.18, 0.217)
  m.mesh(torso)
  m = new Model()
  m.box(skin, 0, 0.183, 0, 0.347, 0.356, 0.345)
  m.box(skin, 0, 0.106, -0.052, 0.291, 0.205, 0.299)
  for (const k of [-1, 1]) {
    m.box(skin, k * 0.177, 0.152, 0, 0.055, 0.087, 0.077)
    m.box('#322631', k * 0.086, 0.185, -0.176, 0.042, 0.05, 0.027)
    m.box('#241d25', k * 0.089, 0.231, -0.182, 0.079, 0.024, 0.026)
  }
  if (zombie) {
    m.box('#231a31', 0, 0.069, -0.205, 0.213, 0.097, 0.026, 0, 0, -0.1)
    for (const k of [-1, 1]) {
      m.box('#302637', k * 0.086, 0.186, -0.196, 0.134, 0.09, 0.03)
      m.box(white, k * 0.062, 0.094, -0.222, 0.037, 0.043, 0.018)
      m.box(white, k * 0.027, 0.035, -0.222, 0.034, 0.029, 0.018)
    }
  }
  m.box(hair, 0, 0.326, 0.024, 0.373, 0.187, 0.365)
  m.box(hair, 0, 0.204, 0.132, 0.37, 0.18, 0.126)
  if (boss) {
    m.cyl(ink, 0, 0.37, 0, 0.37, 0.05, 0, 0, 12)
    m.cyl('#213652', 0, 0.46, 0, 0.225, 0.2, 0, 0, 12, 0.86)
    m.cyl('#ffbd37', 0, 0.423, 0, 0.224, 0.04, 0, 0, 12)
  } else if (look?.cut === 'cap' || (!player && b.style % 3 === 0)) {
    m.cyl(ink, 0, 0.371, 0.011, 0.247, 0.175, 0, 0, 10, 0.86)
    m.cyl('#252a39', 0, 0.46, 0, 0.214, 0.078, 0, 0, 10, 0.64)
    m.box('#141b29', 0, 0.306, player ? 0.22 : -0.217, 0.388, 0.048, 0.275, -0.083)
    m.box(look?.stripe ?? '#f15a25', 0, 0.387, 0.24, 0.11, 0.047, 0.028)
  } else if (look?.cut === 'crest') {
    for (let i = -2; i <= 2; i++)
      m.box(stripe, 0, 0.43 - i * i * 0.014, i * 0.075, 0.1, 0.16, 0.088, -0.2 * i)
  } else if (look?.cut === 'long' || (!player && b.style % 2 === 1))
    m.box(hair, 0, 0.18, 0.175, 0.396, 0.433, 0.194)
  m.mesh(head)
  for (const k of [-1, 1]) {
    const arm = joints(k * 0.342, 0.364, 0)
    m = new Model()
    m.box(shirt, 0, -0.122, 0, 0.192, 0.337, 0.28)
    m.box(player ? shirt : skin, 0, -0.376, 0, 0.162, 0.26, 0.201)
    if (player) {
      m.box(stripe, 0, -0.14, 0, 0.197, 0.055, 0.285)
      m.box(stripe, 0, -0.212, 0, 0.197, 0.027, 0.285)
      m.box(look?.cuff ?? '#a82720', 0, -0.5, 0, 0.17, 0.071, 0.209)
    }
    m.box(skin, 0, -0.57, 0, 0.153, 0.158, 0.172)
    m.mesh(arm)
    const leg = joints(k * 0.157, -0.117, 0)
    m = new Model()
    m.box(look?.pants ?? '#27304a', 0, -0.216, 0, 0.245, 0.44, 0.331)
    m.box('#1c2336', 0, -0.545, 0, 0.223, 0.34, 0.276)
    if (player) m.box('#323950', k * 0.088, -0.3, 0, 0.117, 0.178, 0.27)
    m.box(white, 0, -0.726, -0.049, 0.231, 0.155, 0.394)
    m.box('#a8aab4', 0, -0.794, -0.05, 0.237, 0.04, 0.406)
    m.box(shirt, 0, -0.718, 0.131, 0.23, 0.05, 0.044)
    m.mesh(leg)
  }
  const weapon = new T.Group()
  parent.add(weapon)
  if (player) {
    if (b.weapon) gun(weapon, b.weapon)
  } else if (!zombie) {
    // Pivot the bat at the right hand, with a wrapped grip and a flared barrel.
    segments[4].add(weapon)
    weapon.position.set(0, -0.57, 0)
    const bat = new Model()
    bat.cyl('#432c27', 0, 0.05, 0, 0.038, 0.3)
    bat.cyl('#d9893b', 0, 0.36, 0, 0.04, 0.33, 0, 0, 8, 1.85)
    bat.cyl('#f7bd69', 0, 0.72, 0, 0.074, 0.41)
    bat.cyl('#ab432e', 0, 0.83, 0, 0.076, 0.055)
    bat.mesh(weapon)
  }
  const grapple = player && b.weapon === GRAPPLE ? grappleLine(weapon, segments[4], parent) : undefined
  let phase = 0,
    rag: Ragdoll | undefined
  const base = segments.map((s) => s.position.clone())
  let ice: T.Group | undefined, eyes: T.Mesh | undefined, net: T.Mesh | undefined
  return (dt: number, p: Body, earth: Earth, night = false, frozen = false, lasers = false) => {
    const glow = lasers || (night && p.kind !== 'player')
    if (glow) eyes ??= glowingEyes(head)
    if (eyes) eyes.visible = glow && !!p.hp && !p.stun
    if (frozen) ice ??= iceBlock(parent)
    if (ice) ice.visible = frozen && !!p.hp
    const bound = p.netUntil !== undefined
    if (bound) net ??= captureNet(parent)
    if (net) net.visible = bound && !!p.hp
    if (!p.hp || p.stun > 0) {
      weapon.visible = false
      rag ??= new Ragdoll(p)
      rag.move(parent, segments, dt, p, earth)
      return
    }
    if (rag) {
      rag = undefined
      segments.forEach((s, i) => {
        s.position.copy(base[i])
        s.rotation.set(0, 0, 0)
      })
    }
    const restrained = frozen || bound
    weapon.visible = player ? !p.ladder && !restrained && !lasers : !!p.aggressor
    const speed = bound ? 0 : p.ladder ? Math.abs(p.vy) : Math.hypot(p.vx, p.vz)
    const swimming = p.kind === 'player' && !p.ride && !p.hook && !restrained && underwater(earth, p)
    phase += dt * (swimming ? 4 + Math.min(4, speed) : Math.min(14, speed * 3.3))
    const swing = Math.min(0.75, speed * 0.14) * Math.sin(phase)
    const lift = swimming
      ? 0.04 * Math.sin(phase)
      : p.grind
        ? -0.06
        : p.grappleFlight
          ? 0
          : Math.abs(swing) * 0.072
    torso.position.y = -0.13 + lift
    head.position.y = 0.545 + lift
    head.rotation.x = restrained ? 0 : p.pitch * 0.61
    for (let i = 0; i < 2; i++) {
      const k = i ? 1 : -1,
        arm = segments[2 + i * 2],
        leg = segments[3 + i * 2]
      leg.rotation.x = p.ladder ? 0.55 + swing * k * 0.55 : p.grounded ? swing * k + 0.149 * k : k * 0.48
      leg.rotation.z = k * 0.086
      if (p.grind) {
        // Stagger both feet along the rail and draw them under the hips.
        leg.rotation.x = k * 0.31
        leg.rotation.z = -k * 0.19
      }
      arm.rotation.x = p.ladder
        ? 2.3 - swing * k * 0.65
        : player && !lasers
          ? i
            ? 1.54 + p.pitch
            : 1.34 + p.pitch
          : swing * -k
      arm.rotation.order = 'YXZ'
      arm.rotation.y = player && !p.ladder && !lasers ? (i ? 0.05 : -0.87) : 0
      arm.rotation.z = restrained ? k * 0.22 : 0
      if (swimming) {
        // Flutter kick and scull with the free arm while keeping the gun aimed.
        leg.rotation.x = -Math.min(1.1, speed * 0.19) + k * Math.sin(phase * 2) * 0.34
        if (!i || lasers) {
          arm.rotation.x = 0.65 + k * Math.cos(phase) * 0.65
          arm.rotation.y = 0
          arm.rotation.z = k * 1.18 + Math.sin(phase) * 0.38
        }
      }
      if (restrained) {
        arm.rotation.x = 0.29
        arm.rotation.y = leg.rotation.x = 0
      }
      if (p.hook) {
        leg.rotation.x = k * 0.44 - 0.35
        if (!i) {
          arm.rotation.x = -0.5
          arm.rotation.y = 0
        }
      }
    }
    if (zombie) {
      const lunge = Math.sin((p.swing / 0.38) * Math.PI)
      torso.rotation.x = -0.23 - lunge * 0.16
      head.position.z = -0.18 - lunge * 0.12
      head.rotation.z = 0.21 * Math.sin(phase * 0.5 + b.id)
      head.rotation.x = 0.18 + lunge * 0.24
      for (const i of [2, 4]) {
        const arm = segments[i]
        arm.position.z = -0.11
        arm.rotation.x = 1.38 + (i === 2 ? 1 : -1) * (0.17 + swing * 0.26) + lunge * 0.42
      }
      return
    }
    if (!player) {
      if (p.aggressor) {
        const swing = Math.sin((p.swing / 0.38) * Math.PI)
        segments[4].rotation.x = 1.2 + 0.45 * swing
        segments[4].rotation.y = -0.65 + 1.65 * swing
        weapon.rotation.x = -1.65 - 1.45 * swing
      }
      return
    }
    weapon.position.set(0.43, 0.37 + 0.57 * Math.sin(p.pitch), -0.49 * Math.cos(p.pitch))
    weapon.rotation.x = p.pitch - 0.15
    weapon.rotation.y = -0.12
    grapple?.(dt, p.hook)
  }
}
// Verlet joints. The server owns the center of mass and collisions while the
// client solves articulated limbs against the terrain without networking bones.
class Ragdoll {
  rest = 0
  delta = new T.Vector3()
  points: T.Vector3[] = []
  previous: T.Vector3[] = []
  links: [number, number, number][] = []
  constructor(b: Body) {
    for (const [x, y] of [
      [0, -0.11],
      [0, 0.52],
      [0, 0.95],
      [-0.37, 0.4],
      [-0.49, -0.19],
      [-0.15, -0.88],
      [0.37, 0.4],
      [0.49, -0.19],
      [0.15, -0.88],
    ]) {
      const v = new T.Vector3(b.x + x, b.y + y, b.z)
      this.points.push(v)
      this.previous.push(v.clone().add(new T.Vector3(-b.vx / 50, y * -0.035, (x + y) * 0.081 - b.vz / 50)))
    }
    for (const [a, c] of [
      [0, 1],
      [1, 2],
      [1, 3],
      [1, 6],
      [3, 4],
      [6, 7],
      [0, 5],
      [0, 8],
      [3, 6],
      [0, 3],
      [0, 6],
      [2, 0],
    ])
      this.links.push([a, c, this.points[a].distanceTo(this.points[c])])
  }
  move(parent: T.Group, segments: T.Group[], dt: number, p: Body, earth: Earth) {
    parent.rotation.set(0, 0, 0)
    this.rest = p.grounded && Math.hypot(p.vx, p.vz) < 0.01 ? this.rest + dt : 0
    if (this.rest > 2) return
    const a = this.points
    for (let i = 0; i < a.length; i++) {
      const point = a[i],
        last = this.previous[i],
        v = this.delta.copy(point).sub(last).multiplyScalar(0.96)
      last.copy(point)
      point.add(v)
      point.y -= 18 * dt * dt
      point.x += (p.x - a[0].x) * 0.18
      point.z += (p.z - a[0].z) * 0.18
    }
    for (let pass = 0; pass < 6; pass++) {
      for (const [u, v, len] of this.links) {
        const delta = this.delta.copy(a[v]).sub(a[u])
        delta.multiplyScalar(0.5 * (1 - len / Math.max(delta.length(), 0.001)))
        a[u].add(delta)
        a[v].sub(delta)
      }
      for (const v of a) v.y = Math.max(v.y, surface(v.x, v.z, earth, p.y) + 0.17, p.y - p.h / 2 + 0.15)
    }
    ;[
      [0, 1],
      [1, 2],
      [3, 4],
      [0, 5],
      [6, 7],
      [0, 8],
    ].forEach(([u, v], i) => {
      const g = segments[i]
      g.position.copy(a[u]).sub(parent.position)
      g.quaternion.setFromUnitVectors(
        new T.Vector3(0, i < 2 ? 1 : -1, 0),
        this.delta.copy(a[v]).sub(a[u]).normalize(),
      )
    })
  }
}
