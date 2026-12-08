import { describe, expect, it } from 'vitest'
import { ATTRACTORS, CHAOS_VARIANTS, attractorOrbit, beadSeparation, orientOrbit, type AttractorKey } from '../../src/render/formula/attractors'
import { VISUAL_MODE_REGISTRY } from '../../src/visualModes'

const KEYS = Object.keys(ATTRACTORS) as AttractorKey[]
const COUNT = 30_000

describe('strange attractors', () => {
  it('covers all nine systems', () => {
    expect(KEYS).toHaveLength(9)
  })

  it('maps variants 46-53 onto the eight new systems, matching the mode registry', () => {
    expect(CHAOS_VARIANTS).toEqual(['chen', 'lu', 'rossler', 'chua', 'dadras', 'thomas', 'halvorsen', 'aizawa'])
    CHAOS_VARIANTS.forEach((key, n) => {
      expect(ATTRACTORS[key].variant).toBe(46 + n)
      expect(VISUAL_MODE_REGISTRY[key].formulaVariant).toBe(46 + n)
    })
  })

  it('orients the up axis onto +z', () => {
    const v = new Float32Array([1, 1, 1, 1, -1, 0])
    orientOrbit(v, 2, [1, 1, 1])
    expect(v[0]).toBeCloseTo(0, 6)
    expect(v[1]).toBeCloseTo(0, 6)
    expect(v[2]).toBeCloseTo(Math.sqrt(3), 6)
    // A vector perpendicular to the axis stays in the ground plane, length kept.
    expect(v[5]).toBeCloseTo(0, 6)
    expect(Math.hypot(v[3], v[4])).toBeCloseTo(Math.SQRT2, 6)
  })

  for (const key of KEYS) {
    describe(key, () => {
      it('integrates to a finite orbit that fills space rather than settling', () => {
        const orbit = attractorOrbit(key, { count: COUNT })
        expect(orbit.every(Number.isFinite)).toBe(true)

        // A collapse to a fixed point or a small cycle leaves the tail of the
        // orbit with almost no spread; a strange attractor keeps wandering.
        const tail = orbit.subarray((COUNT - 2_000) * 3)
        for (let a = 0; a < 3; a++) {
          let lo = Infinity, hi = -Infinity
          for (let n = a; n < tail.length; n += 3) { lo = Math.min(lo, tail[n]); hi = Math.max(hi, tail[n]) }
          expect(hi - lo).toBeGreaterThan(0.05)
        }
      })

      it('normalises into the unit cube and pads to capacity with zeros', () => {
        const orbit = attractorOrbit(key, { count: 1_000, capacity: 1_500, normalize: true })
        expect(orbit).toHaveLength(1_500 * 3)
        const live = orbit.subarray(0, 1_000 * 3)
        expect(Math.max(...live.map(Math.abs))).toBeCloseTo(1, 5)
        expect(orbit.subarray(1_000 * 3).every(v => v === 0)).toBe(true)
      })

      it('sends two beads 1e-8 apart onto different paths', () => {
        const sep = beadSeparation(key, 40_000)
        expect(Math.max(...sep)).toBeGreaterThan(1e-2)
      })
    })
  }
})
