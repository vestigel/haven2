import * as T from 'three'
import { random, type Point } from '../shared/math.ts'

// Wrap a world-aligned flurry around the camera in one draw call.
function flurry() {
  const rng = random(932)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      Float32Array.from({ length: 1800 * 3 }, () => rng() * 32),
      3,
    ),
  )
  const material = new T.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float time;
      varying float alpha;
      void main(){
        vec3 drift=vec3(time*.8+sin(time+position.z), -time*(2.+fract(position.x)), time*.37);
        vec3 local=mod(position+drift-cameraPosition+16.,32.)-16.;
        vec4 point=viewMatrix*vec4(cameraPosition+local,1.);
        alpha=(1.-smoothstep(9.,16.,length(local)))*smoothstep(.3,1.8,-point.z);
        gl_PointSize=clamp(18./max(1.,-point.z),1.5,6.);
        gl_Position=projectionMatrix*point;
      }`,
    fragmentShader: `varying float alpha;
      void main(){gl_FragColor=vec4(.89,.98,1.,alpha*(1.-smoothstep(.22,.5,length(gl_PointCoord-.5))));}`,
  })
  const snow = new T.Points(geometry, material)
  snow.frustumCulled = false
  return snow
}

export class Weather {
  sky = new T.Mesh(
    new T.SphereGeometry(1, 32, 18),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { night: { value: false }, winter: { value: false } },
      vertexShader:
        'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 dir;
      uniform bool night, winter;
      void main(){
        vec3 n=normalize(dir);
        float a=smoothstep(-.08,.56,n.y);
        vec3 col=mix(vec3(.63,.87,.94),vec3(.052,.445,.94),pow(a,.55));
        col+=vec3(1.,.83,.42)*pow(max(0.,dot(n,normalize(vec3(.55,.42,-1.)))),24.)*.56;
        if(night){
          col=mix(vec3(.04,.052,.14),vec3(.002,.003,.022),a);
          vec3 cell=floor(n*340.);
          float star=fract(sin(dot(cell,vec3(17.,53.,29.)))*3748.17);
          col+=a*step(.9986,star)*vec3(.6,.78,1.);
          float moon=distance(n,normalize(vec3(.38,.45,-1.)));
          col+=vec3(.77,.9,1.)*((1.-smoothstep(.051,.054,moon))+.5*exp(-14.*moon));
        }else if(winter) col=mix(vec3(.78,.91,1.),vec3(.24,.45,.67),a);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  ambient = new T.HemisphereLight('#fff9f5', '#f5d3d6', 1.84)
  fog = new T.FogExp2('#bae2ef', 0.0048)
  snow?: ReturnType<typeof flurry>
  constructor(scene: T.Scene, far: number) {
    this.sky.scale.setScalar(far - 20)
    this.sky.renderOrder = 10
    this.ambient.layers.enable(1)
    scene.fog = this.fog
    scene.add(this.sky, this.ambient)
  }
  draw(scene: T.Scene, sun: T.DirectionalLight, eye: Point, night: boolean, winter: boolean, dt: number) {
    this.sky.position.copy(eye)
    if (winter && !this.snow) scene.add((this.snow = flurry()))
    if (this.snow) {
      this.snow.visible = winter
      this.snow.material.uniforms.time.value += dt
    }
    const sky = this.sky.material.uniforms
    if (sky.night.value === night && sky.winter.value === winter) return
    sky.night.value = night
    sky.winter.value = winter
    this.fog.color.set(night ? '#222649' : winter ? '#d7ebff' : '#bae2ef')
    this.fog.density = night ? 0.014 : winter ? 0.012 : 0.0048
    sun.color.set(night ? '#94b5ff' : winter ? '#e6f4ff' : '#fff0d9')
    sun.intensity = night ? 0.55 : winter ? 1.75 : 2.34
    this.ambient.color.set(night ? '#889cff' : winter ? '#e4f7ff' : '#fff9f5')
    this.ambient.groundColor.set(night ? '#825094' : winter ? '#b2d9ff' : '#f5d3d6')
    this.ambient.intensity = night ? 0.48 : 1.84
  }
}
