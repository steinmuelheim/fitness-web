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

  it('yAxisTicks_coverMinToMax_threeDistinctIncreasing', () => {
    const { lo, hi } = yAxisRange([80, 92.5])
    const t = yAxisTicks(lo, hi)
    expect(t).toHaveLength(3)
    expect(t[0]).toBe(79.4)
    expect(t[1]).toBe(86.3) // (79.375 + 93.125) / 2 = 86.25 -> one decimal
    expect(t[2]).toBe(93.1)
    expect(t[0]).toBeLessThan(t[1])
    expect(t[1]).toBeLessThan(t[2])
    for (const v of t) expect(Math.round(v * 10) / 10).toBe(v)
  })

  it('yAxisTicks_neverNegativeZero', () => {
    for (const [lo, hi] of [[0, 10], [-0, 4], [-0.01, 5], [0, 0.04]]) {
      for (const v of yAxisTicks(lo, hi)) expect(Object.is(v, -0)).toBe(false)
    }
    expect(yAxisTicks(-0.04, 10)[0]).toBe(0)
  })

  it('yAxisTicks_tinyRange_staysDistinct', () => {
    for (const [lo, hi] of [[0, 0.01], [5, 5.04], [1, 1.001]]) {
      const t = yAxisTicks(lo, hi)
      expect(t).toHaveLength(3)
      expect(t[0]).toBeLessThan(t[1])
      expect(t[1]).toBeLessThan(t[2])
    }
    expect(yAxisTicks(0, 0.01)).toEqual([0, 0.005, 0.01])
  })
})
