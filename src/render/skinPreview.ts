import * as T from 'three'
import { body } from '../shared/state.ts'
import { person } from './people.ts'

// Draw both sides of the actual character once per roll. Reuse the game
// context so phones never have to keep a second WebGL renderer alive.
export function skinPreview(renderer: T.WebGLRenderer, canvas: HTMLCanvasElement, style: number) {
  const { width, height } = canvas
  const half = (1.19 * width) / height
  const camera = new T.OrthographicCamera(-half, half, 1.19, -1.19, 0.1, 15)
  camera.position.set(0, 0.72, 6)
  camera.lookAt(0, 0.02, 0)
  const scene = new T.Scene()
  scene.background = new T.Color('#202e40')
  const light = new T.DirectionalLight('#fff1de', 2.1)
  light.position.set(-3, 5, 4)
  scene.add(light, new T.HemisphereLight('#f2faff', '#b5bdde', 2))
  const avatar = body(0, 'player', 0, 0, 0, 0.72, 1.88, 0.72, style)
  avatar.weapon = 0
  const model = new T.Group()
  person(model, avatar)
  const back = model.clone()
  model.position.x = -0.8
  model.rotation.y = Math.PI - 0.43
  back.position.x = 0.8
  back.rotation.y = -0.43
  scene.add(model, back)
  const target = new T.WebGLRenderTarget(width, height, { colorSpace: T.SRGBColorSpace })
  const previous = renderer.getRenderTarget()
  try {
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(width, height)
    for (let row = 0; row < height; row++) {
      const start = (height - row - 1) * width * 4
      image.data.set(pixels.subarray(start, start + width * 4), row * width * 4)
    }
    ctx.putImageData(image, 0, 0)
  } finally {
    renderer.setRenderTarget(previous)
    target.dispose()
    model.traverse((m) => {
      if (m instanceof T.Mesh) m.geometry.dispose()
    })
  }
}
