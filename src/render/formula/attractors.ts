// Strange attractors for the formula scene.
//
// Every system here is a serial recurrence in the same way Lorenz Rosette is:
// each sample depends on the one before it, so the vertex shader cannot compute
// them. The trajectory never reads the clock, though, so it is integrated once on
// the CPU and handed to the shader as a per-point vec3 attribute -- exactly the
// lorenzOrbit pattern in FormulaScene.ts. The shader is then left with only the
// projection, which is where the music and the clock come in.
//
// Lorenz itself is already wired (lorenzOrbit, variant 36) with its own tuned
// constants; it is listed here with the textbook ones for completeness only.

export type Vec3 = [number, number, number]
type Field = (x: number, y: number, z: number) => Vec3

export type AttractorKey =
  | 'lorenz' | 'chen' | 'lu'
  | 'rossler' | 'chua' | 'dadras'
  | 'thomas' | 'halvorsen' | 'aizawa'

export type AttractorFamily = 'butterfly' | 'scroll' | 'sculpture'

export interface AttractorSpec {
  key: AttractorKey
  label: string
  family: AttractorFamily
  year?: number
  params: Record<string, number>
  /** dx/dt, dy/dt, dz/dt */
  field: Field
  /** Integration step. Stiffer systems (Chen, Lü, Dadras) need a smaller one. */
  dt: number
  /** RK4 steps between stored samples: spreads the samples along the orbit. */
  stride: number
  /** Steps thrown away first so the stored orbit is on the attractor, not the approach to it. */
  warmup: number
  start: Vec3
  /** The system's natural vertical. `orient` turns it onto +z so one shader
   *  projection can treat every attractor as standing upright. */
  up: Vec3
  /** Formula variant index in visualModes.ts / formula.vert. */
  variant?: number
}

// --- The nine systems -------------------------------------------------------

function lorenz(s = 10, r = 28, b = 8 / 3): Field {
  return (x, y, z) => [s * (y - x), x * (r - z) - y, x * y - b * z]
}

function chen(a = 35, b = 3, c = 28): Field {
  return (x, y, z) => [a * (y - x), (c - a) * x - x * z + c * y, x * y - b * z]
}

function lu(a = 36, b = 3, c = 20): Field {
  return (x, y, z) => [a * (y - x), -x * z + c * y, x * y - b * z]
}

function rossler(a = 0.2, b = 0.2, c = 5.7): Field {
  return (x, y, z) => [-y - z, x + a * y, b + z * (x - c)]
}

// Chua's circuit with the standard piecewise-linear diode, m0 = -8/7, m1 = -5/7.
function chua(alpha = 15.6, beta = 28, m0 = -8 / 7, m1 = -5 / 7): Field {
  const diode = (x: number): number => m1 * x + 0.5 * (m0 - m1) * (Math.abs(x + 1) - Math.abs(x - 1))
  return (x, y, z) => [alpha * (y - x - diode(x)), x - y + z, -beta * y]
}

function dadras(a = 3, b = 2.7, c = 1.7, d = 2, h = 9): Field {
  return (x, y, z) => [y - a * x + b * y * z, c * y - x * z + z, d * x * y - h * z]
}

// Cyclically symmetric: the same law on every axis, rotated.
function thomas(b = 0.18): Field {
  return (x, y, z) => [Math.sin(y) - b * x, Math.sin(z) - b * y, Math.sin(x) - b * z]
}

function halvorsen(a = 1.4): Field {
  return (x, y, z) => [
    -a * x - 4 * y - 4 * z - y * y,
    -a * y - 4 * z - 4 * x - z * z,
    -a * z - 4 * x - 4 * y - x * x,
  ]
}

// e and f are not on the infographic; 0.25 and 0.1 are the values that go with
// a, b, c, d = 0.95, 0.7, 0.6, 3.5 in the literature.
function aizawa(a = 0.95, b = 0.7, c = 0.6, d = 3.5, e = 0.25, f = 0.1): Field {
  return (x, y, z) => [
    (z - b) * x - d * y,
    d * x + (z - b) * y,
    c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x,
  ]
}

export const ATTRACTORS: Record<AttractorKey, AttractorSpec> = {
  lorenz: {
    key: 'lorenz', label: 'Lorenz', family: 'butterfly', year: 1963,
    params: { sigma: 10, rho: 28, beta: 8 / 3 },
    field: lorenz(), dt: 0.005, stride: 1, warmup: 2_000, start: [1, 1, 1], up: [0, 0, 1],
  },
  chen: {
    key: 'chen', label: 'Chen', family: 'butterfly', year: 1999,
    params: { a: 35, b: 3, c: 28 },
    field: chen(), dt: 0.002, stride: 2, warmup: 5_000, start: [-0.1, 0.5, -0.6], up: [0, 0, 1], variant: 46,
  },
  lu: {
    key: 'lu', label: 'Lü', family: 'butterfly', year: 2002,
    params: { a: 36, b: 3, c: 20 },
    field: lu(), dt: 0.003, stride: 2, warmup: 4_000, start: [0.1, 0.3, -0.6], up: [0, 0, 1], variant: 47,
  },
  rossler: {
    key: 'rossler', label: 'Rössler', family: 'scroll', year: 1976,
    params: { a: 0.2, b: 0.2, c: 5.7 },
    field: rossler(), dt: 0.01, stride: 2, warmup: 5_000, start: [1, 1, 0], up: [0, 0, 1], variant: 48,
  },
  chua: {
    key: 'chua', label: 'Chua', family: 'scroll', year: 1983,
    params: { alpha: 15.6, beta: 28 },
    field: chua(), dt: 0.005, stride: 2, warmup: 5_000, start: [0.7, 0, 0], up: [0, 0, 1], variant: 49,
  },
  dadras: {
    key: 'dadras', label: 'Dadras', family: 'scroll', year: 2009,
    params: { a: 3, b: 2.7, c: 1.7, d: 2, h: 9 },
    field: dadras(), dt: 0.004, stride: 2, warmup: 5_000, start: [1.1, 2.1, -2], up: [0, 0, 1], variant: 50,
  },
  thomas: {
    key: 'thomas', label: 'Thomas', family: 'sculpture', year: 1999,
    params: { b: 0.18 },
    field: thomas(), dt: 0.04, stride: 1, warmup: 3_000, start: [0.1, 0, 0], up: [1, 1, 1], variant: 51,
  },
  halvorsen: {
    key: 'halvorsen', label: 'Halvorsen', family: 'sculpture',
    params: { a: 1.4 },
    field: halvorsen(), dt: 0.004, stride: 2, warmup: 5_000, start: [-1.48, -1.51, 2.04], up: [1, 1, 1], variant: 52,
  },
  aizawa: {
    key: 'aizawa', label: 'Aizawa', family: 'sculpture',
    params: { a: 0.95, b: 0.7, c: 0.6, d: 3.5, e: 0.25, f: 0.1 },
    field: aizawa(), dt: 0.01, stride: 1, warmup: 3_000, start: [0.1, 0, 0], up: [0, 0, 1], variant: 53,
  },
}

// --- Integration ------------------------------------------------------------

/** One classical Runge-Kutta step, in place. RK4 rather than Euler: Euler drifts
 *  off Chua and Halvorsen at any step large enough to cover the attractor. */
export function rk4Step(f: Field, p: Vec3, dt: number): void {
  const [x, y, z] = p
  const k1 = f(x, y, z)
  const k2 = f(x + k1[0] * dt / 2, y + k1[1] * dt / 2, z + k1[2] * dt / 2)
  const k3 = f(x + k2[0] * dt / 2, y + k2[1] * dt / 2, z + k2[2] * dt / 2)
  const k4 = f(x + k3[0] * dt, y + k3[1] * dt, z + k3[2] * dt)
  p[0] = x + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
  p[1] = y + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
  p[2] = z + (dt / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2])
}

export interface OrbitOptions {
  /** Samples to integrate. */
  count: number
  /** Length of the returned buffer in points (>= count). The geometry's
   *  attributes must all share one length, so pass the scene's POINT_COUNT;
   *  points past count keep their zeros, as with lorenzOrbit. */
  capacity?: number
  /** Centre on the bounding box and scale so the longest half-axis is 1.
   *  Each attractor lives at its own scale (Thomas spans ~±5, Lorenz ~±25,
   *  z to 50), so normalising lets one projection shape serve all of them. */
  normalize?: boolean
  /** Overrides the spec's start, e.g. for the second of two "beads". */
  start?: Vec3
  /** Rotate the spec's `up` axis onto +z before normalising. */
  orient?: boolean
}

/** Integrates one attractor into a flat xyz Float32Array, ready for
 *  `new THREE.BufferAttribute(orbit, 3)`. */
export function attractorOrbit(key: AttractorKey, opts: OrbitOptions): Float32Array {
  const spec = ATTRACTORS[key]
  const capacity = Math.max(opts.count, opts.capacity ?? opts.count)
  const data = new Float32Array(capacity * 3)
  const p: Vec3 = [...(opts.start ?? spec.start)]

  for (let i = 0; i < spec.warmup; i++) rk4Step(spec.field, p, spec.dt)

  for (let n = 0; n < opts.count; n++) {
    for (let s = 0; s < spec.stride; s++) rk4Step(spec.field, p, spec.dt)
    data[n * 3] = p[0]
    data[n * 3 + 1] = p[1]
    data[n * 3 + 2] = p[2]
  }

  if (opts.orient) orientOrbit(data, opts.count, spec.up)
  if (opts.normalize) normalizeOrbit(data, opts.count)
  return data
}

/** In place: rotate so `up` points along +z (Rodrigues' rotation). */
export function orientOrbit(data: Float32Array, count: number, up: Vec3): void {
  const len = Math.hypot(up[0], up[1], up[2]) || 1
  const u = [up[0] / len, up[1] / len, up[2] / len]
  // axis = u x z, angle = acos(u . z)
  let ax = u[1], ay = -u[0]
  const axLen = Math.hypot(ax, ay)
  if (axLen < 1e-9) return // already +z (a -z up would need a flip; none is used)
  ax /= axLen; ay /= axLen
  const cos = u[2], sin = axLen
  const k = 1 - cos
  // Rotation matrix about (ax, ay, 0).
  const m = [
    cos + ax * ax * k, ax * ay * k,       ay * sin,
    ax * ay * k,       cos + ay * ay * k, -ax * sin,
    -ay * sin,         ax * sin,          cos,
  ]
  for (let n = 0; n < count; n++) {
    const x = data[n * 3], y = data[n * 3 + 1], z = data[n * 3 + 2]
    data[n * 3]     = m[0] * x + m[1] * y + m[2] * z
    data[n * 3 + 1] = m[3] * x + m[4] * y + m[5] * z
    data[n * 3 + 2] = m[6] * x + m[7] * y + m[8] * z
  }
}

/** The eight systems that render as formula variants 46-53, in variant order. */
export const CHAOS_VARIANTS: readonly AttractorKey[] = (Object.values(ATTRACTORS) as AttractorSpec[])
  .filter((spec) => spec.variant !== undefined)
  .sort((a, b) => (a.variant ?? 0) - (b.variant ?? 0))
  .map((spec) => spec.key)

/** In place: centre on the bounding box, scale the longest half-axis to 1.
 *  Aspect ratio is kept, so Rössler stays flat and Aizawa stays round. */
export function normalizeOrbit(data: Float32Array, count: number): void {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let n = 0; n < count; n++) {
    for (let a = 0; a < 3; a++) {
      const v = data[n * 3 + a]
      if (v < lo[a]) lo[a] = v
      if (v > hi[a]) hi[a] = v
    }
  }
  const mid = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2)
  const half = Math.max(...[0, 1, 2].map(a => (hi[a] - lo[a]) / 2)) || 1
  for (let n = 0; n < count; n++) {
    for (let a = 0; a < 3; a++) data[n * 3 + a] = (data[n * 3 + a] - mid[a]) / half
  }
}

/** The infographic's caption: two beads 1e-8 apart, integrated side by side.
 *  Returns |delta(t)| per sample; it grows roughly as |delta0| e^(lambda t)
 *  until it saturates at the attractor's size. Useful for a "twin bead" overlay
 *  or for checking that a parameter change has not killed the chaos. */
export function beadSeparation(key: AttractorKey, steps: number, delta0 = 1e-8): Float32Array {
  const spec = ATTRACTORS[key]
  const a: Vec3 = [...spec.start]
  for (let i = 0; i < spec.warmup; i++) rk4Step(spec.field, a, spec.dt)
  const b: Vec3 = [a[0] + delta0, a[1], a[2]]
  const out = new Float32Array(steps)
  for (let n = 0; n < steps; n++) {
    rk4Step(spec.field, a, spec.dt)
    rk4Step(spec.field, b, spec.dt)
    out[n] = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  }
  return out
}
