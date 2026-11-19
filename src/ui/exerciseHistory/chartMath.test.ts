import { describe, expect, it } from 'vitest'
import { chartCoordinates, yAxisRange, yAxisTicks } from './chartMath'

const pad = { l: 10, r: 10, t: 10, b: 10 }

describe('chartMath', () => {
  it('chartCoordinates_mapsValuesAndHandlesFlatSeries', () => {
    const three = chartCoordinates([1, 2, 50], 110, 110, pad)
    expect(three.map(p => p.x)).toEqual([10, 55, 100]) // by index, not by value
    expect(three.every(p => p.y >= 10 && p.y <= 100)).toBe(true)
    const flat = chartCoordinates([80, 80, 80], 110, 110, pad)
    expect(flat.map(p => p.y)).toEqual([55, 55, 55])
    expect(chartCoordinates([], 110, 110, pad)).toEqual([])
  })

  it('chartCoordinates_twoPoints_andSinglePointCentered', () => {
    const two = chartCoordinates([10, 20], 110, 110, pad)
    expect(two[0].x).toBe(10)
    expect(two[1].x).toBe(100)
    expect(two[0].y).toBeCloseTo(10 + 90 * (10.5 / 11), 9)
    expect(two[1].y).toBeCloseTo(10 + 90 * (0.5 / 11), 9)
    expect(chartCoordinates([42], 110, 110, pad)).toEqual([{ x: 55, y: 55 }])
  })

  it('chartCoordinates_yInverted_andNeverNaN', () => {
    const p = chartCoordinates([10, 20], 200, 100, pad)
    expect(p[1].y).toBeLessThan(p[0].y) // larger value is higher up
    for (const vs of [[0], [0, 0], [5, 5], [0, 1e-12], [1e9, 1e9 + 1], [0.1, 0.2, 0.3]]) {
      for (const c of chartCoordinates(vs, 200, 100, pad)) {
        expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true)
        expect(c.y).toBeGreaterThanOrEqual(10)
        expect(c.y).toBeLessThanOrEqual(90)
      }
    }
  })

  it('yAxisRange_paddingAndFlatSeries', () => {
    const r = yAxisRange([80, 92.5])
    expect(r.lo).toBeCloseTo(80 - 0.625, 9)
    expect(r.hi).toBeCloseTo(92.5 + 0.625, 9)
    const flat = yAxisRange([80, 80])
    expect(flat.lo).toBeCloseTo(76, 9) // 5 % of 80 = 4
    expect(flat.hi).toBeCloseTo(84, 9)
    const small = yAxisRange([10, 10])
    expect(small.lo).toBeCloseTo(9, 9) // at least 1
    expect(small.hi).toBeCloseTo(11, 9)
  })

  it('yAxisRange_neverBelowZero', () => {
    for (const vs of [[0, 10], [0, 0], [1, 1], [0.2, 0.4], [0]]) {
      const { lo, hi } = yAxisRange(vs)
      expect(lo).toBeGreaterThanOrEqual(0)
      expect(Object.is(lo, -0)).toBe(false)
      expect(hi).toBeGreaterThan(lo)
    }
    expect(yAxisRange([0, 10]).lo).toBe(0)
  })

  const increasing = (t: number[]) => t.every((v, i) => i === 0 || t[i - 1] < v)

  it('yAxisTicks_coverMinToMax_threeOrFourDistinctIncreasing', () => {
    for (const vs of [[80, 92.5], [0, 10], [5, 5], [0, 0], [0.2, 0.4], [1, 1000], [3, 3.1], [100, 130], [70, 100]]) {
      const { lo, hi } = yAxisRange(vs)
      const t = yAxisTicks(lo, hi)
      expect(t.length).toBeGreaterThanOrEqual(3)
      expect(t.length).toBeLessThanOrEqual(4)
      expect(increasing(t)).toBe(true)
      expect(t[0]).toBeGreaterThanOrEqual(0)
    }
  })

  it('yAxisTicks_hundredToHundredThirty_niceFourTicks', () => {
    const r = yAxisRange([100, 130]) // 98.5 .. 131.5: step 20 fits only twice, step 10 four times
    expect(yAxisTicks(r.lo, r.hi)).toEqual([100, 110, 120, 130])
  })

  it('yAxisTicks_70to100_nice', () => {
    const r = yAxisRange([70, 100])
    expect(yAxisTicks(r.lo, r.hi)).toEqual([70, 80, 90, 100])
    // finest step with 3-4 multiples wins; 4 with the smaller step beats 3 with a larger one
    expect(yAxisTicks(75.5, 82.5)).toEqual([76, 78, 80, 82])
    expect(yAxisTicks(0, 31.5, { integerOnly: true })).toEqual([0, 10, 20, 30])
  })

  it('yAxisTicks_niceNumbers_examples', () => {
    const r = yAxisRange([80, 92.5])
    expect(yAxisTicks(r.lo, r.hi)).toEqual([80, 85, 90])
    expect(yAxisTicks(76, 84)).toEqual([77.5, 80, 82.5])
    expect(yAxisTicks(0, 10.5)).toEqual([0, 5, 10])
    const t = yAxisTicks(0, 1)
    expect(t).toEqual([0, 0.5, 1])
    for (const [lo, hi] of [[79.4, 93.1], [76, 84], [0, 10.5]]) {
      for (const v of yAxisTicks(lo, hi)) { expect(v).toBeGreaterThanOrEqual(lo); expect(v).toBeLessThanOrEqual(hi) }
    }
  })

  it('yAxisTicks_integerOnly_neverFractional', () => {
    expect(yAxisTicks(19.75, 25.25, { integerOnly: true })).toEqual([20, 22, 24])
    for (const vs of [[20, 25], [0, 3], [5, 5], [0, 0], [1, 2], [10, 12], [100, 101]]) {
      const { lo, hi } = yAxisRange(vs)
      const t = yAxisTicks(lo, hi, { integerOnly: true })
      expect(t.length === 3 || t.length === 4).toBe(true)
      for (const v of t) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0) }
      expect(increasing(t)).toBe(true)
    }
  })

  it('yAxisTicks_fallbackKeepsThreeDistinct', () => {
    // no nice step has 3-4 multiples inside (step 1: five, step 2 and 2.5: two): lo/mid/hi rounded
    expect(yAxisTicks(0.9, 5.1)).toEqual([0.9, 3, 5.1])
    expect(yAxisTicks(79.4, 80.4)).toEqual([79.5, 79.75, 80, 80.25]) // nice now (was a fallback with 3-only)
    for (const [lo, hi] of [[0, 0.01], [5, 5.04], [1, 1.001], [0.3, 0.9], [4.2, 5.7], [0.9, 5.1]]) {
      const t = yAxisTicks(lo, hi)
      expect(t.length === 3 || t.length === 4).toBe(true)
      expect(increasing(t)).toBe(true)
    }
    expect(yAxisTicks(0, 0.01)).toEqual([0, 0.005, 0.01])
    const t = yAxisTicks(20.2, 21.8, { integerOnly: true }) // only 21 fits
    expect(t.every(Number.isInteger)).toBe(true)
    expect(t[0] < t[1] && t[1] < t[2]).toBe(true)
  })

  it('yAxisTicks_neverNegativeZero', () => {
    for (const [lo, hi] of [[0, 10], [-0, 4], [-0.01, 5], [0, 0.04], [0, 0.5]]) {
      for (const integerOnly of [false, true]) {
        for (const v of yAxisTicks(lo, hi, { integerOnly })) expect(Object.is(v, -0)).toBe(false)
      }
    }
  })

  it('yAxisTicks_tinyRange_staysDistinct', () => {
    for (const [lo, hi] of [[0, 0.01], [5, 5.04], [1, 1.001]]) {
      const t = yAxisTicks(lo, hi)
      expect(t[0]).toBeLessThan(t[1])
      expect(t[1]).toBeLessThan(t[2])
    }
  })
})
