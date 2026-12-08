import * as THREE from 'three'
import { SpectrumScene } from './scene'
import { FluidSolver } from './fluid/FluidSolver'
import { AudioInjector } from './AudioInjector'
import { PostProcessStack } from './post/PostProcessStack'
import { ParticleSystem } from './particles/ParticleSystem'
import { ElectricScene } from './electric/ElectricScene'
import { NeonScene } from './neon/NeonScene'
import { NovaScene } from './nova/NovaScene'
import { FormulaScene } from './formula/FormulaScene'
import { AircraftScene, type AircraftPreloadProgress, type AircraftVariantStatus } from './aircraft/AircraftScene'
import { AudioEngine, type AudioInput } from '../audio/audioEngine'
import { DemoEngine } from '../audio/DemoEngine'
import { makeAudioFeatures, type AudioFeatures } from '../audio/audioFeatures'
import { useStore, AIRCRAFT_VARIANTS, type DevParams } from '../state/store'
import {
  stepVisualMode,
  formulaVariantFor,
  isFormulaMode,
  nextFormulaMode,
  type FormulaMode,
} from '../visualModes'
import { TrackDNAController } from './trackDNA'
import { COMPACT_QUERY, TAP_CONTROLS_BAND_PX } from '../ui/useCompact'

// A tap is a short touch that barely moves; anything longer or further is a
// drag, which the fluid modes use to stir.
const TAP_MAX_MS = 280
const TAP_MAX_PX = 12

function hueToRgb(h: number): [number, number, number] {
  const h6 = (h % 1) * 6
  const x = 1 - Math.abs((h6 % 2) - 1)
  if (h6 < 1) return [1, x, 0]
  if (h6 < 2) return [x, 1, 0]
  if (h6 < 3) return [0, 1, x]
  if (h6 < 4) return [0, x, 1]
  if (h6 < 5) return [x, 0, 1]
  return [1, 0, x]
}

// beatGate is deliberately 0 or 1 rather than a scale. Steady takes the beat out
// of the motion completely: the time step stops flexing with level and beat, and
// the beat-driven kicks in geometry and colour are switched off, leaving only the
// smooth level-following that `visual` governs. Every other preset passes 1, so
// they render exactly as before.
const REACTIVITY_PRESETS: Record<DevParams['reactivity'], { visual: number; tempo: number; beatGate: number }> = {
  steady: { visual: 0.28, tempo: 0.0, beatGate: 0 },
  subtle: { visual: 0.45, tempo: 0.45, beatGate: 1 },
  balanced: { visual: 1.0, tempo: 1.0, beatGate: 1 },
  intense: { visual: 1.55, tempo: 1.55, beatGate: 1 },
  frenetic: { visual: 2.25, tempo: 2.25, beatGate: 1 },
}

export class Renderer {
  private renderer: THREE.WebGLRenderer
  private camera: THREE.OrthographicCamera
  private spectrumScene: SpectrumScene
  private fluid: FluidSolver
  private post: PostProcessStack
  private particles: ParticleSystem
  private electric: ElectricScene
  private neon:    NeonScene
  private nova:    NovaScene
  private formula: FormulaScene
  private aircraft: AircraftScene
  private audioInjector: AudioInjector
  private trackDNA = new TrackDNAController()
  private engine: AudioEngine
  private demo: DemoEngine | null = null
  private renderScale = 1
  readonly features: AudioFeatures

  private rafId = 0
  private running = false
  private lastTime = performance.now()
  private time = 0

  // mouse state for splats
  private mouse = { x: 0.5, y: 0.5, dx: 0, dy: 0, down: false }
  private mouseHue = Math.random()

  // fps tracking
  private fpsFrames = 0
  private fpsLastTime = performance.now()
  fps = 0
  private lastMathMode: FormulaMode = 'formula'
  private destroyed = false

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    this.camera.position.z = 1

    this.spectrumScene = new SpectrumScene()
    this.engine = new AudioEngine()
    this.features = makeAudioFeatures()

    this.fluid     = new FluidSolver(this.renderer)
    this.post      = new PostProcessStack(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.particles = new ParticleSystem(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.electric  = new ElectricScene(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.neon      = new NeonScene(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.nova      = new NovaScene(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.formula   = new FormulaScene(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.aircraft  = new AircraftScene(this.renderer, canvas.clientWidth, canvas.clientHeight)
    this.audioInjector = new AudioInjector()

    this.bindMouse(canvas)
    window.addEventListener('resize', this.onResize)
    window.addEventListener('keydown', this.onKeyDown)
    void this.preloadAircraftVariants()
  }

  async startAudio(input: AudioInput = 'tab'): Promise<void> {
    await this.engine.start(input)
  }

  stopAudio(): void {
    this.engine.stop()
  }

  setCaptureEndedHandler(cb: (() => void) | null): void {
    this.engine.setOnEnded(cb)
  }

  startDemo(): void {
    this.demo = new DemoEngine()
  }

  stopDemo(): void {
    this.demo = null
  }

  get isDemoMode(): boolean { return this.demo !== null }

  getAircraftVariantStatus(variant?: number): AircraftVariantStatus {
    return this.aircraft.getVariantStatus(variant)
  }

  getAircraftPreloadProgress(): AircraftPreloadProgress {
    return this.aircraft.getPreloadProgress(AIRCRAFT_VARIANTS.length)
  }

  startLoop(): void {
    if (this.running) return
    this.running = true
    this.lastTime = performance.now()
    this.rafId = requestAnimationFrame(this.loop)
  }

  stopLoop(): void {
    this.running = false
    cancelAnimationFrame(this.rafId)
  }

  destroy(): void {
    this.destroyed = true
    this.stopLoop()
    this.engine.setOnEnded(null)
    this.engine.stop()
    this.spectrumScene.dispose()
    this.fluid.dispose()
    this.post.dispose()
    this.particles.dispose()
    this.electric.dispose()
    this.neon.dispose()
    this.nova.dispose()
    this.formula.dispose()
    this.aircraft.dispose()
    this.renderer.dispose()
    this.unbindMouse(this.renderer.domElement)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('keydown', this.onKeyDown)
  }

  private loop = (): void => {
    if (!this.running) return

    const now = performance.now()
    const dt = Math.min((now - this.lastTime) / 1000, 0.05) // cap at 50ms
    this.lastTime = now
    this.time += dt

    // fps counter
    this.fpsFrames++
    if (now - this.fpsLastTime >= 500) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastTime))
      this.fpsFrames = 0
      this.fpsLastTime = now
    }

    const storeState = useStore.getState()
    if (this.trackDNA.setTrack(storeState.currentTrack)) {
      this.engine.resetForTrack()
      this.formula.resetTrackClock(this.trackDNA.dna)
      this.audioInjector.resetForTrack(this.trackDNA.dna.seed)
    }

    // audio
    if (this.demo) {
      this.demo.tick(dt, this.features)
    } else if (this.engine.isRunning) {
      this.engine.tick(this.features)
    }
    this.trackDNA.update(this.features, dt)

    // mouse splat
    if (this.mouse.down) {
      const { devParams } = useStore.getState()
      this.fluid.addSplat({
        x: this.mouse.x,
        y: this.mouse.y,
        dx: this.mouse.dx * devParams.splatForce,
        dy: this.mouse.dy * devParams.splatForce,
        color: hueToRgb(this.mouseHue),
      })
      this.mouseHue += 0.01
      this.mouse.dx = 0
      this.mouse.dy = 0
    }

    // audio → fluid injection (only when audio is captured)
    const { devParams } = storeState
    const modulated = this.engine.isRunning
      ? this.audioInjector.inject(
          this.features,
          this.fluid,
          {
            enabled:            devParams.audioMappingEnabled,
            bassThreshold:      devParams.bassThreshold,
            audioForceScale:    devParams.audioForceScale,
            fluxVorticityScale: devParams.fluxVorticityScale,
            beatForceScale:     devParams.beatForceScale,
            magneticEnabled:    devParams.magneticEnabled,
            magneticReynoldsMax: devParams.magneticReynoldsMax,
            dipoleStrength:     devParams.dipoleStrength,
            dipoleRadius:       devParams.dipoleRadius,
          },
          devParams.splatForce,
          devParams.curlStrength,
          devParams.velocityDissipation,
          devParams.magneticReynoldsMax,
          devParams.fieldLineBrightness,
        )
      : {
          curlStrength:        devParams.curlStrength,
          velocityDissipation: devParams.velocityDissipation,
          magneticReynolds:    0,
          fieldLineBrightness: devParams.fieldLineBrightness,
        }

    const mode = devParams.visualMode
    const reactivity = REACTIVITY_PRESETS[devParams.reactivity]

    if (mode === 'electric') {
      // ── Electric: plasma + waveform + lightning ────────────────────────
      this.electric.update(dt, this.features, {
        plasmaSpeed:            devParams.plasmaSpeed,
        plasmaIntensity:        devParams.plasmaIntensity,
        waveAmplitude:          devParams.waveAmplitude,
        waveIntensity:          devParams.waveIntensity,
        electricLightningCount: devParams.electricLightningCount,
      })
      this.electric.render(this.post.sourceRT)
    } else if (mode === 'neon') {
      // ── Neon: 3-channel oscilloscope ───────────────────────────────────
      this.neon.update(dt, this.features)
      this.neon.render(this.post.sourceRT)
    } else if (mode === 'nova') {
      // ── Nova: supernova explosion ──────────────────────────────────────
      this.nova.update(dt, this.features)
      this.nova.render(this.post.sourceRT)
    } else if (mode === 'airframe') {
      this.aircraft.update(dt, this.features, {
        variant: devParams.aircraftVariant,
        speed: devParams.formulaSpeed,
        tempoReactivity: reactivity.tempo,
        reactivity: reactivity.visual,
        beatGate: reactivity.beatGate,
      })
      this.aircraft.render(this.post.sourceRT)
    } else if (isFormulaMode(mode)) {
      // ── Formula: parametric spiral point cloud ─────────────────────────
      this.formula.update(dt, this.features, {
        variant:    formulaVariantFor(mode),
        speed:      devParams.formulaSpeed,
        zoom:       devParams.formulaZoom,
        waveAmp:    devParams.formulaWaveAmp,
        brightness: devParams.formulaBrightness,
        tempoInfluence: devParams.formulaTempoInfluence,
        tempoReactivity: reactivity.tempo,
        energyInfluence: devParams.formulaEnergyInfluence,
        beatKick: devParams.formulaBeatKick,
        bandWarp: devParams.formulaBandWarp,
        reactivity: reactivity.visual,
        beatGate: reactivity.beatGate,
        trackDNA: this.trackDNA.dna,
      })
      this.formula.render(this.post.sourceRT)
    } else {
      // ── Fluid/particle modes ──────────────────────────────────────────────

      // fluid step with audio-modulated params
      this.fluid.step(dt, {
        densityDissipation:  devParams.densityDissipation,
        velocityDissipation: modulated.velocityDissipation,
        pressureIterations:  devParams.pressureIterations,
        curlStrength:        modulated.curlStrength,
        splatRadius:         devParams.splatRadius,
        splatForce:          devParams.splatForce,
        magneticReynolds:    modulated.magneticReynolds,
        psiDissipation:      devParams.psiDissipation,
        fieldLineBrightness: modulated.fieldLineBrightness,
        lineCount:           devParams.lineCount,
      })

      // particle system step (always, so trails age correctly)
      this.particles.step(this.time, {
        dt,
        speed:         devParams.particleSpeed,
        respawnRate:   devParams.particleRespawnRate,
        trailDecay:    devParams.particleTrailDecay,
        brightness:    devParams.particleBrightness,
        magneticBlend: devParams.magneticBlend,
        pointSize:     devParams.particlePointSize,
        velocityTex:   this.fluid.velocityTexture,
        psiTex:        this.fluid.psiTexture,
        simTexelSize:  this.fluid.simTexelSize,
      })

      // fluid dye + field lines into source RT (skip for pure streamlines)
      if (mode !== 'streamlines') {
        this.fluid.display(this.post.sourceRT)
      } else {
        this.renderer.setRenderTarget(this.post.sourceRT)
        this.renderer.setClearColor(0x000000, 1)
        this.renderer.clear()
        this.renderer.setRenderTarget(null)
      }

      // particle trails into source RT (additive, skip for pure fluid)
      if (mode !== 'fluid') {
        this.renderer.autoClear = false
        this.particles.renderTrail(this.post.sourceRT, devParams.particleBrightness)
        this.renderer.autoClear = true
      }

      // spectrum bars (additive, not shown in electric mode)
      this.renderer.autoClear = false
      this.renderer.setRenderTarget(this.post.sourceRT)
      this.spectrumScene.update(this.features, devParams.barHeightScale)
      this.renderer.render(this.spectrumScene.scene, this.camera)
      this.renderer.setRenderTarget(null)
      this.renderer.autoClear = true
    }

    // post-process stack → screen
    // aberration pulses on beat for a visual "hit" feel
    this.post.render({
      bloomThreshold:  devParams.bloomThreshold,
      bloomKnee:       devParams.bloomKnee,
      bloomStrength:   devParams.bloomStrength,
      aberration:      devParams.aberrationStrength + this.features.beatPulse * 0.014,
      vignetteStrength: devParams.vignetteStrength,
    })

    this.rafId = requestAnimationFrame(this.loop)
  }

  private async preloadAircraftVariants(): Promise<void> {
    const order = [0, ...AIRCRAFT_VARIANTS.map((_, index) => index).filter((index) => index !== 0)]
    for (const variant of order) {
      if (this.destroyed) return
      await this.aircraft.preloadVariant(variant)
      await new Promise((resolve) => window.setTimeout(resolve, 150))
    }
  }

  /**
   * Multiplier on the drawing buffer, used to record above display resolution.
   * setSize leaves the CSS size alone, so the canvas still fills the window
   * while the buffer -- and therefore captureStream -- runs at scale. Both axes
   * scale together, so aspect-correcting shaders are unaffected.
   */
  setRenderScale(scale: number): void {
    // Encoders top out around 4K, and past that MediaRecorder fails mid-take
    // rather than refusing up front. Cap the buffer so a large display cannot
    // ask for more than the encoder can take.
    const canvas = this.renderer.domElement
    const pixels = Math.max(1, canvas.clientWidth * canvas.clientHeight)
    const budget = Math.sqrt((3840 * 2160) / pixels)
    const next = Math.max(1, Math.min(3, scale, budget))
    if (next === this.renderScale) return
    this.renderScale = next
    this.onResize()
  }

  get canvasElement(): HTMLCanvasElement {
    return this.renderer.domElement
  }

  get captureAudioTracks(): MediaStreamTrack[] {
    return this.engine.audioTracks
  }

  private onResize = (): void => {
    const canvas = this.renderer.domElement
    const w = Math.round(canvas.clientWidth * this.renderScale)
    const h = Math.round(canvas.clientHeight * this.renderScale)
    this.renderer.setSize(w, h, false)
    this.fluid.updateAspect(w / h)
    this.post.resize(w, h)
    this.particles.resize(w, h)
    this.electric.resize(w, h)
    this.neon.resize(w, h)
    this.nova.resize(w, h)
    this.formula.resize(w, h)
    this.aircraft.resize(w, h)
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null
    if (target?.tagName === 'INPUT' || target?.tagName === 'SELECT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) {
      return
    }

    if (e.key === 'v' || e.key === 'V') {
      const { devParams, setDevParams } = useStore.getState()
      const current = isFormulaMode(devParams.visualMode) ? devParams.visualMode : this.lastMathMode
      const next = nextFormulaMode(current)
      this.lastMathMode = next
      setDevParams({ visualMode: next })
    } else if (e.key === 's' || e.key === 'S') {
      const { devParams, setDevParams } = useStore.getState()
      const modes = ['steady', 'subtle', 'balanced', 'intense', 'frenetic'] as const
      const next = modes[(modes.indexOf(devParams.reactivity as typeof modes[number]) + 1) % modes.length]
      setDevParams({ reactivity: next })
    } else if (e.key === 'a' || e.key === 'A') {
      const { devParams, setDevParams } = useStore.getState()
      if (devParams.visualMode === 'airframe') {
        setDevParams({ visualMode: this.lastMathMode })
      } else {
        if (isFormulaMode(devParams.visualMode)) this.lastMathMode = devParams.visualMode
        setDevParams({ visualMode: 'airframe', aircraftVariant: 0 })
      }
    } else if (e.key === 'p' || e.key === 'P') {
      const { devParams, setDevParams } = useStore.getState()
      const patch: Partial<DevParams> = {
        aircraftVariant: (devParams.aircraftVariant + 1) % AIRCRAFT_VARIANTS.length,
      }
      if (devParams.visualMode !== 'airframe') {
        if (isFormulaMode(devParams.visualMode)) this.lastMathMode = devParams.visualMode
        patch.visualMode = 'airframe'
      }
      setDevParams(patch)
    }
  }

  // ── mouse handling ──────────────────────────────────────────────────────────

  private bindMouse(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('mousedown', this.onMouseDown)
    canvas.addEventListener('mousemove', this.onMouseMove)
    canvas.addEventListener('mouseup',   this.onMouseUp)
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false })
    canvas.addEventListener('touchmove',  this.onTouchMove,  { passive: false })
    canvas.addEventListener('touchend',   this.onTouchEnd)
  }

  private unbindMouse(canvas: HTMLCanvasElement): void {
    canvas.removeEventListener('mousedown', this.onMouseDown)
    canvas.removeEventListener('mousemove', this.onMouseMove)
    canvas.removeEventListener('mouseup',   this.onMouseUp)
    canvas.removeEventListener('touchstart', this.onTouchStart)
    canvas.removeEventListener('touchmove',  this.onTouchMove)
    canvas.removeEventListener('touchend',   this.onTouchEnd)
  }

  private toUV(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.renderer.domElement.getBoundingClientRect()
    return {
      x: clientX / rect.width,
      y: 1 - clientY / rect.height, // flip Y: WebGL UV origin is bottom-left
    }
  }

  private onMouseDown = (e: MouseEvent): void => {
    const uv = this.toUV(e.clientX, e.clientY)
    this.mouse = { ...uv, dx: 0, dy: 0, down: true }
    this.mouseHue += 0.1
  }

  private onMouseMove = (e: MouseEvent): void => {
    const uv = this.toUV(e.clientX, e.clientY)
    this.mouse.dx += uv.x - this.mouse.x
    this.mouse.dy += uv.y - this.mouse.y
    this.mouse.x = uv.x
    this.mouse.y = uv.y
  }

  private onMouseUp = (): void => {
    this.mouse.down = false
  }

  private tapStart: { x: number; y: number; at: number } | null = null

  private onTouchStart = (e: TouchEvent): void => {
    e.preventDefault()
    const t = e.touches[0]
    if (!t) return
    this.tapStart = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: performance.now() } : null
    const uv = this.toUV(t.clientX, t.clientY)
    this.mouse = { ...uv, dx: 0, dy: 0, down: true }
  }

  private onTouchMove = (e: TouchEvent): void => {
    e.preventDefault()
    const t = e.touches[0]
    if (!t) return
    const uv = this.toUV(t.clientX, t.clientY)
    this.mouse.dx += uv.x - this.mouse.x
    this.mouse.dy += uv.y - this.mouse.y
    this.mouse.x = uv.x
    this.mouse.y = uv.y
  }

  private onTouchEnd = (e: TouchEvent): void => {
    this.mouse.down = false
    const start = this.tapStart
    this.tapStart = null
    const t = e.changedTouches[0]
    if (!start || !t || e.touches.length > 0) return
    if (performance.now() - start.at > TAP_MAX_MS) return
    if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > TAP_MAX_PX) return
    // Phones only: on a desktop the canvas is clicked by accident far more often
    // than on purpose, and the keyboard already has V.
    if (!window.matchMedia?.(COMPACT_QUERY).matches) return
    if (start.y < TAP_CONTROLS_BAND_PX) return

    // Left third steps back, the rest forward, the way story viewers do it.
    const width = this.renderer.domElement.getBoundingClientRect().width || window.innerWidth
    const step = start.x < width / 3 ? -1 : 1
    const { devParams, setDevParams } = useStore.getState()
    const next = stepVisualMode(devParams.visualMode, step)
    if (isFormulaMode(next)) this.lastMathMode = next
    setDevParams({ visualMode: next })
  }

  get audioRunning(): boolean { return this.engine.isRunning }
}
