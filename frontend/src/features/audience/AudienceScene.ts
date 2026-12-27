import * as THREE from 'three'
import { clock } from '../../lib/format'
import { AUDIENCE_SEATS } from './ruleEngine'
import { loadOptionalGltfSeats, type LoadedGltfSeat } from './gltfLoader'
import type { AudienceAssetStatus, AudioFeatureSnapshot, CameraViewMode, ReactionType, SeatReaction } from './types'

interface ProceduralRig {
  seatId: string
  row: 0 | 1
  col: 0 | 1 | 2 | 3
  partnerDir: -1 | 1
  phaseOffset: number
  root: THREE.Group
  upperBody: THREE.Group
  headGroup: THREE.Group
  leftArm: THREE.Group
  rightArm: THREE.Group
  phoneScreen: THREE.Mesh
  phoneMat: THREE.MeshStandardMaterial
  mouthSmile: THREE.Mesh
  reaction: ReactionType
  intensity: number
  gltf?: LoadedGltfSeat
  activeGltfAction?: THREE.AnimationAction
}

const SHIRT_PALETTE = [
  0x3b5578, // academic steel blue
  0x2c4a6e, // deep navy
  0x356153, // eucalyptus green
  0x786557, // warm taupe
  0x4b5f7a, // slate cobalt
  0x7c4a58, // muted burgundy
  0x47665c, // sage pine
  0x57667a, // denim slate
]

const SKIN_PALETTE = [0xf0ccb0, 0xe7be9e, 0xf4d2b8, 0xe0b594]
const HAIR_PALETTE = [0x26211e, 0x352c26, 0x45352a, 0x202024]

const CAMERA_PRESETS: Record<CameraViewMode, { pos: THREE.Vector3; look: THREE.Vector3 }> = {
  podium: {
    pos: new THREE.Vector3(0, 2.02, 4.05),
    look: new THREE.Vector3(0, 1.02, -1.95),
  },
  front_row: {
    pos: new THREE.Vector3(0, 1.72, 2.08),
    look: new THREE.Vector3(0, 1.04, -1.25),
  },
  wide: {
    pos: new THREE.Vector3(0, 2.75, 4.95),
    look: new THREE.Vector3(0, 1.08, -2.05),
  },
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt))
}

export class AudienceScene {
  private container: HTMLElement
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private rigs: ProceduralRig[] = []
  private rafId = 0
  private clock = new THREE.Clock()
  private resizeObserver: ResizeObserver
  private cameraMode: CameraViewMode = 'podium'
  private currentLook = CAMERA_PRESETS.podium.look.clone()
  private pointerX = 0
  private pointerY = 0
  private reducedMotion = false
  private podiumCueMat: THREE.MeshStandardMaterial
  private display = new THREE.CanvasTexture(document.createElement('canvas'))
  private displayText = ''
  private dominantReaction: ReactionType = 'idle'
  private isSpeaking = false
  private disposed = false

  constructor(
    container: HTMLElement,
    onAssetStatus?: (status: AudienceAssetStatus) => void,
  ) {
    this.container = container
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x162033)
    this.scene.fog = new THREE.FogExp2(0x162033, 0.032)

    const width = Math.max(320, container.clientWidth)
    const height = Math.max(240, container.clientHeight)
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 40)
    this.camera.position.copy(CAMERA_PRESETS.podium.pos)
    this.camera.lookAt(CAMERA_PRESETS.podium.look)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(width, height)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.28

    container.innerHTML = ''
    container.appendChild(this.renderer.domElement)

    this.podiumCueMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.75,
      roughness: 0.3,
    })

    this.buildLights()
    this.buildAuditorium()
    this.buildAudience()

    this.container.addEventListener('pointermove', this.handlePointerMove)
    this.container.addEventListener('pointerleave', this.handlePointerLeave)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

    void loadOptionalGltfSeats(AUDIENCE_SEATS.length).then(({ seats, status }) => {
      if (this.disposed) return
      this.mountOptionalGltf(seats)
      onAssetStatus?.(status)
    })

    this.clock.start()
    this.animate()
  }

  private handlePointerMove = (event: PointerEvent) => {
    if (this.reducedMotion) return
    const rect = this.container.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    this.pointerX = ((event.clientX - rect.left) / rect.width - 0.5) * 2
    this.pointerY = ((event.clientY - rect.top) / rect.height - 0.5) * 2
  }

  private handlePointerLeave = () => {
    this.pointerX = 0
    this.pointerY = 0
  }

  private buildLights() {
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x334155, 1.15)
    this.scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xfff7e6, 1.75)
    keyLight.position.set(2.4, 6.8, 3.6)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    keyLight.shadow.camera.near = 1
    keyLight.shadow.camera.far = 18
    keyLight.shadow.camera.left = -6
    keyLight.shadow.camera.right = 6
    keyLight.shadow.camera.top = 5
    keyLight.shadow.camera.bottom = -5
    keyLight.shadow.bias = -0.0005
    this.scene.add(keyLight)

    // 柔和轮廓光，让深发人物轮廓与后墙清晰分离
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.05)
    rimLight.position.set(-4.2, 4.6, -5.2)
    this.scene.add(rimLight)

    const stageWarm = new THREE.PointLight(0xfef3c7, 1.25, 12, 1.4)
    stageWarm.position.set(0, 3.6, 2.2)
    this.scene.add(stageWarm)

    // 后墙暖色洗墙灯，营造真实大学阶梯报告厅质感
    for (const x of [-3.2, 0, 3.2]) {
      const wash = new THREE.PointLight(0xfde68a, 1.05, 8.5, 1.5)
      wash.position.set(x, 3.4, -4.5)
      this.scene.add(wash)
    }
  }

  private buildAuditorium() {
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x263147, roughness: 0.85 })
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f513b, roughness: 0.68 })
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x473427, roughness: 0.72 })
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1d293f, roughness: 0.9 })
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x664b37, roughness: 0.74 })
    const sconceMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.05,
    })

    // 主地面
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)

    // 前排台阶与后排阶梯抬高
    const tier1 = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.16, 2.4), floorMat)
    tier1.position.set(0, 0.08, -1.2)
    tier1.receiveShadow = true
    this.scene.add(tier1)

    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.46, 2.7), floorMat)
    tier2.position.set(0, 0.23, -3.5)
    tier2.receiveShadow = true
    this.scene.add(tier2)

    // 阶梯边缘暖色导向条
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      emissive: 0x334155,
      emissiveIntensity: 0.4,
    })
    const stepEdge = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.025, 0.04), stripMat)
    stepEdge.position.set(0, 0.46, -2.15)
    this.scene.add(stepEdge)

    // 阶梯教室后墙与竖向声学木格栅
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 7), wallMat)
    backWall.position.set(0, 3.2, -5.8)
    this.scene.add(backWall)

    for (let x = -5.4; x <= 5.4; x += 0.45) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.11, 5.4, 0.08), slatMat)
      slat.position.set(x, 2.9, -5.72)
      this.scene.add(slat)
    }

    // 后墙 3 盏克制暖光壁灯
    for (const x of [-3.4, 0, 3.4]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.08), sconceMat)
      lamp.position.set(x, 4.15, -5.62)
      this.scene.add(lamp)
    }

    // 左右侧墙（轻微封闭剧场感）
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), wallMat)
    leftWall.position.set(-6.4, 3.2, -0.5)
    leftWall.rotation.y = Math.PI / 2
    this.scene.add(leftWall)

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), wallMat)
    rightWall.position.set(6.4, 3.2, -0.5)
    rightWall.rotation.y = -Math.PI / 2
    this.scene.add(rightWall)

    // 两排弧形课桌桌面
    for (const [rowIdx, zBase, yDesk, width] of [
      [0, -0.45, 0.92, 6.8],
      [1, -2.62, 1.24, 7.6],
    ] as const) {
      const deskTop = new THREE.Mesh(new THREE.BoxGeometry(width, 0.07, 0.56), woodMat)
      deskTop.position.set(0, yDesk, zBase)
      deskTop.castShadow = true
      deskTop.receiveShadow = true
      this.scene.add(deskTop)

      const deskApron = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.52, 0.05), darkWoodMat)
      deskApron.position.set(0, yDesk - 0.28, zBase + 0.23)
      deskApron.castShadow = true
      this.scene.add(deskApron)

      // 桌上微简笔记本
      const xs = rowIdx === 0 ? [-2.28, -0.78, 0.78, 2.28] : [-2.58, -0.88, 0.88, 2.58]
      const notebookMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 })
      for (const x of xs) {
        const nb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.22), notebookMat)
        nb.position.set(x - 0.14, yDesk + 0.045, zBase - 0.02)
        nb.rotation.y = (x * 0.05) % 0.15
        this.scene.add(nb)
      }
    }

    // 前景第一人称木质讲台（位于镜头正下方边缘，增强临场感）
    const podiumGroup = new THREE.Group()
    podiumGroup.position.set(0, 1.24, 2.75)
    const podiumTop = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 0.72), darkWoodMat)
    podiumTop.rotation.x = 0.1
    podiumGroup.add(podiumTop)

    const cueBar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.028, 0.036), this.podiumCueMat)
    cueBar.position.set(0, 0.06, -0.3)
    podiumGroup.add(cueBar)
    this.display.image.width = 1024
    this.display.image.height = 144
    this.display.colorSpace = THREE.SRGBColorSpace
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.102),
      new THREE.MeshBasicMaterial({ map: this.display, toneMapped: false }),
    )
    screen.position.set(0, 0.13, -0.31)
    screen.rotation.x = -0.42
    podiumGroup.add(screen)
    this.scene.add(podiumGroup)
  }

  private buildAudience() {
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x9f4a3c, roughness: 0.6 })
    const phoneBodyMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4 })

    const rowCoords = [
      { z: -1.18, yFloor: 0.16, xs: [-2.28, -0.78, 0.78, 2.28] },
      { z: -3.38, yFloor: 0.46, xs: [-2.58, -0.88, 0.88, 2.58] },
    ]

    AUDIENCE_SEATS.forEach((spec, idx) => {
      const rc = rowCoords[spec.row]
      const x = rc.xs[spec.col]
      const z = rc.z
      const y = rc.yFloor

      const root = new THREE.Group()
      root.position.set(x, y, z)
      // 轻微朝向讲台中心
      root.rotation.y = Math.atan2(-x, 3.35 - z) * 0.55

      // 椅子靠背与座面
      const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.48), chairMat)
      seatMesh.position.set(0, 0.46, -0.02)
      root.add(seatMesh)

      const backMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.58, 0.07), chairMat)
      backMesh.position.set(0, 0.78, -0.24)
      backMesh.rotation.x = -0.08
      root.add(backMesh)

      // 人物上身层级（用于呼吸、前倾、侧身交头接耳）
      const upperBody = new THREE.Group()
      upperBody.position.set(0, 0.52, 0.02)
      root.add(upperBody)

      const shirtMat = new THREE.MeshStandardMaterial({
        color: SHIRT_PALETTE[idx % SHIRT_PALETTE.length],
        roughness: 0.78,
      })
      const skinMat = new THREE.MeshStandardMaterial({
        color: SKIN_PALETTE[idx % SKIN_PALETTE.length],
        roughness: 0.65,
      })
      const hairMat = new THREE.MeshStandardMaterial({
        color: HAIR_PALETTE[idx % HAIR_PALETTE.length],
        roughness: 0.82,
      })

      // 躯干与圆肩 + 学院风浅色衣领点缀
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.34, 6, 12), shirtMat)
      torso.position.set(0, 0.29, 0)
      torso.scale.set(1.18, 1.0, 0.78)
      torso.castShadow = true
      upperBody.add(torso)

      const collarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.018, 6, 14), collarMat)
      collar.position.set(0, 0.505, 0.015)
      collar.rotation.x = Math.PI / 2 + 0.18
      upperBody.add(collar)

      // 颈部
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 10), skinMat)
      neck.position.set(0, 0.55, 0.01)
      upperBody.add(neck)

      // 头部层级（用于点头、低头看手机、侧头张望、耳语转头）
      const headGroup = new THREE.Group()
      headGroup.position.set(0, 0.62, 0.02)
      upperBody.add(headGroup)

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), skinMat)
      head.position.set(0, 0.11, 0)
      head.scale.set(0.95, 1.05, 0.96)
      head.castShadow = true
      headGroup.add(head)

      // 发型帽子轮廓（按索引微调短发/中长发）
      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.152, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        hairMat,
      )
      hairCap.position.set(0, 0.125, -0.015)
      hairCap.rotation.x = -0.18
      headGroup.add(hairCap)

      if (idx % 2 === 1) {
        const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.1), hairMat)
        backHair.position.set(0, 0.05, -0.1)
        headGroup.add(backHair)
      }

      // 眼睛（传达注视方向，清晰自然）
      for (const ex of [-0.048, 0.048]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), eyeMat)
        eye.position.set(ex, 0.115, 0.132)
        headGroup.add(eye)
      }

      // 微笑表情弧线（仅在 smile 时凸显）
      const mouthSmile = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 10, Math.PI), mouthMat)
      mouthSmile.position.set(0, 0.068, 0.132)
      mouthSmile.rotation.z = Math.PI
      mouthSmile.scale.set(0.6, 0.25, 1)
      headGroup.add(mouthSmile)

      // 左/右臂层级
      const makeArm = (side: -1 | 1) => {
        const armGroup = new THREE.Group()
        armGroup.position.set(side * 0.23, 0.45, 0.01)
        const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.2, 4, 8), shirtMat)
        upper.position.set(0, -0.12, 0.04)
        upper.rotation.x = -0.35
        armGroup.add(upper)

        const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.2, 4, 8), skinMat)
        forearm.position.set(side * -0.02, -0.22, 0.2)
        forearm.rotation.x = -1.28
        armGroup.add(forearm)
        return armGroup
      }

      const leftArm = makeArm(-1)
      const rightArm = makeArm(1)
      upperBody.add(leftArm, rightArm)

      // 桌面小手机（走神时亮起微冷蓝屏幕光）
      const phoneGroup = new THREE.Group()
      phoneGroup.position.set(0.18, 0.44, 0.64)
      const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.16), phoneBodyMat)
      phoneGroup.add(phoneBody)
      const phoneMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x38bdf8,
        emissiveIntensity: 0,
        roughness: 0.2,
      })
      const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.135), phoneMat)
      phoneScreen.rotation.x = -Math.PI / 2
      phoneScreen.position.y = 0.007
      phoneGroup.add(phoneScreen)
      root.add(phoneGroup)

      this.scene.add(root)
      this.rigs.push({
        seatId: spec.seatId,
        row: spec.row,
        col: spec.col,
        partnerDir: spec.partnerDir,
        phaseOffset: spec.phaseBias * Math.PI * 2,
        root,
        upperBody,
        headGroup,
        leftArm,
        rightArm,
        phoneScreen,
        phoneMat,
        mouthSmile,
        reaction: 'idle',
        intensity: 0.35,
      })
    })
  }

  private mountOptionalGltf(loaded: Map<string, LoadedGltfSeat>) {
    if (!loaded.size) return
    for (const rig of this.rigs) {
      const entry = loaded.get(rig.seatId)
      if (!entry) continue
      rig.upperBody.visible = false
      entry.scene.position.set(0, 0.1, 0)
      rig.root.add(entry.scene)
      rig.gltf = entry
      const idleAction = entry.actions.idle
      if (idleAction) {
        idleAction.play()
        rig.activeGltfAction = idleAction
      }
    }
  }

  setCameraMode(mode: CameraViewMode) {
    this.cameraMode = mode
  }

  private updateDisplay(snap: AudioFeatureSnapshot) {
    const status = snap.isSpeaking ? `正在倾听 · ${snap.speechRateCpm} 字/分` :
      `停顿 ${(snap.pauseMs / 1000).toFixed(1)} 秒`
    const text = `${clock(this.clock.elapsedTime)}   ${status}`
    if (text === this.displayText) return
    this.displayText = text
    const ctx = this.display.image.getContext('2d')!
    ctx.fillStyle = '#081727'
    ctx.fillRect(0, 0, 1024, 144)
    ctx.fillStyle = snap.isSpeaking ? '#a7f3d0' : '#fde68a'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '600 76px "Microsoft YaHei", sans-serif'
    ctx.fillText(text, 512, 74, 970)
    this.display.needsUpdate = true
  }

  applyReactions(reactions: SeatReaction[], dominant: ReactionType, snap: AudioFeatureSnapshot) {
    this.dominantReaction = dominant
    this.isSpeaking = snap.isSpeaking
    this.updateDisplay(snap)
    const byId = new Map(reactions.map((r) => [r.seatId, r]))
    for (const rig of this.rigs) {
      const next = byId.get(rig.seatId)
      if (!next) continue
      const changed = rig.reaction !== next.reaction
      rig.reaction = next.reaction
      rig.intensity = next.intensity

      if (changed && rig.gltf) {
        const nextAction = rig.gltf.actions[next.reaction] ?? rig.gltf.actions.idle
        if (nextAction && nextAction !== rig.activeGltfAction) {
          rig.activeGltfAction?.fadeOut(0.25)
          nextAction.reset().fadeIn(0.25).play()
          rig.activeGltfAction = nextAction
        }
      }
    }
  }

  private resize() {
    if (this.disposed) return
    const width = Math.max(320, this.container.clientWidth)
    const height = Math.max(240, this.container.clientHeight)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
  }

  private animate = () => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.animate)

    const dt = Math.min(0.05, this.clock.getDelta())
    const t = this.clock.elapsedTime

    // 平滑更新第一人称讲台视角与轻微鼠标视差
    const preset = CAMERA_PRESETS[this.cameraMode]
    const targetCamPos = preset.pos.clone()
    if (!this.reducedMotion) {
      targetCamPos.x += this.pointerX * 0.24
      targetCamPos.y += -this.pointerY * 0.08
    }
    this.camera.position.x = damp(this.camera.position.x, targetCamPos.x, 4.5, dt)
    this.camera.position.y = damp(this.camera.position.y, targetCamPos.y, 4.5, dt)
    this.camera.position.z = damp(this.camera.position.z, targetCamPos.z, 4.5, dt)
    this.currentLook.lerp(preset.look, 1 - Math.exp(-5 * dt))
    this.camera.lookAt(this.currentLook)

    // 讲台提示灯条颜色微变（映射当前主导观众反馈，不含分数）
    const cueHex =
      this.dominantReaction === 'distracted'
        ? 0xf59e0b
        : this.dominantReaction === 'whisper'
          ? 0xf97316
          : this.dominantReaction === 'smile'
            ? 0x10b981
            : this.isSpeaking
              ? 0x3b82f6
              : 0x64748b
    this.podiumCueMat.emissive.lerp(new THREE.Color(cueHex), 1 - Math.exp(-6 * dt))
    this.podiumCueMat.emissiveIntensity = 0.55 + Math.sin(t * 3) * 0.15

    // 更新 8 位观众骨骼动作
    for (const rig of this.rigs) {
      if (rig.gltf) {
        rig.gltf.mixer.update(dt)
        continue
      }

      const ph = t + rig.phaseOffset
      const amp = this.reducedMotion ? 0.35 : 1.0
      let headPitch = 0
      let headYaw = 0
      let headRoll = 0
      let bodyPitch = 0
      let bodyRoll = 0
      let bodyY = 0.52 + Math.sin(ph * 1.6) * 0.008 * amp
      let leftArmLift = 0
      let rightArmLift = 0
      let phoneGlow = 0
      let smileScaleY = 0.22

      switch (rig.reaction) {
        case 'idle': {
          headPitch = Math.sin(ph * 0.9) * 0.03 * amp
          headYaw = Math.sin(ph * 0.55) * 0.06 * amp
          break
        }
        case 'nod': {
          // 节奏鲜明、温柔自然的连续点头 + 微前倾
          const nodWave = Math.sin(ph * 5.2)
          headPitch = (0.11 + nodWave * 0.17 * rig.intensity) * amp
          headYaw = Math.sin(ph * 0.8) * 0.04 * amp
          bodyPitch = 0.09 * amp
          break
        }
        case 'distracted': {
          // 偶数座低头看亮屏手机，奇数座明显偏头望向侧窗 + 后靠
          if (rig.col % 2 === 0) {
            headPitch = 0.54 * rig.intensity
            headYaw = 0.18
            bodyPitch = 0.14
            rightArmLift = 0.22
            phoneGlow = 0.95 + Math.sin(ph * 4) * 0.12
          } else {
            headPitch = -0.06
            headYaw = (rig.col < 2 ? -0.62 : 0.62) * rig.intensity
            headRoll = (rig.col < 2 ? 0.1 : -0.1) * amp
            bodyPitch = -0.1
          }
          break
        }
        case 'whisper': {
          // 邻座成对向彼此倾身转头低语 + 抬手示意
          const dir = rig.partnerDir
          bodyRoll = -dir * 0.24 * rig.intensity
          bodyPitch = 0.12
          headYaw = dir * 0.72 * rig.intensity + Math.sin(ph * 4.5) * 0.07 * amp
          headPitch = 0.08
          if (dir > 0) rightArmLift = 0.45
          else leftArmLift = 0.45
          break
        }
        case 'smile': {
          // 挺身前倾 + 欢快微弹 + 轻微赞许挥/拍手 + 清晰微笑弧
          const bounce = Math.abs(Math.sin(ph * 4.4))
          bodyPitch = 0.15 * amp
          bodyY = 0.52 + bounce * 0.032 * rig.intensity * amp
          headPitch = -0.04 + Math.sin(ph * 4.4) * 0.09 * amp
          headRoll = Math.sin(ph * 2.2) * 0.07 * amp
          leftArmLift = (0.28 + bounce * 0.18) * amp
          rightArmLift = (0.28 + bounce * 0.18) * amp
          smileScaleY = 1.05
          break
        }
      }

      const speed = 7.5
      rig.headGroup.rotation.x = damp(rig.headGroup.rotation.x, headPitch, speed, dt)
      rig.headGroup.rotation.y = damp(rig.headGroup.rotation.y, headYaw, speed, dt)
      rig.headGroup.rotation.z = damp(rig.headGroup.rotation.z, headRoll, speed, dt)
      rig.upperBody.rotation.x = damp(rig.upperBody.rotation.x, bodyPitch, speed, dt)
      rig.upperBody.rotation.z = damp(rig.upperBody.rotation.z, bodyRoll, speed, dt)
      rig.upperBody.position.y = damp(rig.upperBody.position.y, bodyY, speed, dt)
      rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, -leftArmLift, speed, dt)
      rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, -rightArmLift, speed, dt)
      rig.phoneMat.emissiveIntensity = damp(rig.phoneMat.emissiveIntensity, phoneGlow, 8, dt)
      rig.mouthSmile.scale.y = damp(rig.mouthSmile.scale.y, smileScaleY, 8, dt)
    }

    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.resizeObserver.disconnect()
    this.container.removeEventListener('pointermove', this.handlePointerMove)
    this.container.removeEventListener('pointerleave', this.handlePointerLeave)
    this.display.dispose()
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
        else obj.material.dispose()
      }
    })
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}
