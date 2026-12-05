import { describe, expect, it } from 'vitest'
import { analyticsDate, buildUsageAnalytics, earliestHistoryDate } from '../src/domain/analytics'
import { createSeed, DEMO_START } from '../src/domain/seed'

const minute = 60_000
const day = 24 * 60 * minute
const shopId = 'loop-lagoon'

describe('laundry usage aggregation', () => {
  it('uses the same records for the summary, period filters and per-machine totals', () => {
    const workspace = createSeed()
    const to = analyticsDate(DEMO_START)
    const scope = { shopIds: [shopId], to }
    const month = buildUsageAnalytics(workspace, { ...scope, from: earliestHistoryDate })
    const week = buildUsageAnalytics(workspace, { ...scope, from: analyticsDate(DEMO_START - 6 * day) })

    expect(month.summary.cycles).toBeGreaterThan(week.summary.cycles)
    expect(week.summary.cycles).toBeGreaterThan(0)
    expect(week.summary.cycles).toBe(week.byDay.reduce((sum, record) => sum + record.cycles, 0))
    expect(week.summary.runningMinutes).toBeCloseTo(week.byMachine.reduce((sum, record) => sum + record.runningMinutes, 0))
    expect(week.summary.runningMinutes).toBeLessThanOrEqual(week.summary.monitoredMinutes)
  })

  it('adds a completed demo cycle once and preserves the historical public trend', () => {
    const workspace = createSeed()
    const washer = Object.values(workspace.machines).find((machine) => machine.shopId === shopId && machine.type === 'washer')!
    const from = analyticsDate(DEMO_START)
    const scope = { shopIds: [shopId], machineId: washer.id, from, to: from }
    workspace.now = DEMO_START + 20 * minute
    const before = buildUsageAnalytics(workspace, scope)
    const publicBefore = buildUsageAnalytics(workspace, { ...scope, historicalOnly: true })

    workspace.cycles['analytics-completion'] = {
      id: 'analytics-completion', machineId: washer.id, code: 'DEMO',
      startedAt: DEMO_START + minute, endsAt: DEMO_START + 20 * minute,
      finishedAt: DEMO_START + 20 * minute,
    }

    expect(buildUsageAnalytics(workspace, scope).summary.cycles).toBe(before.summary.cycles + 1)
    expect(buildUsageAnalytics(workspace, { ...scope, historicalOnly: true }).summary).toEqual(publicBefore.summary)
  })

  it('excludes a simulated outage from monitored time while retaining scheduled time', () => {
    const workspace = createSeed()
    workspace.now = DEMO_START + 45 * minute
    const from = analyticsDate(DEMO_START)
    const scope = { shopIds: [shopId], from, to: from }
    const before = buildUsageAnalytics(workspace, scope)
    workspace.incidents['analytics-outage'] = { id: 'analytics-outage', shopId, startedAt: DEMO_START }

    const after = buildUsageAnalytics(workspace, scope)
    expect(after.summary.eligibleMinutes).toBe(before.summary.eligibleMinutes)
    expect(after.summary.monitoredMinutes).toBeLessThan(before.summary.monitoredMinutes)
  })

  it('excludes work outside the selected branch and machine type', () => {
    const workspace = createSeed()
    const from = analyticsDate(DEMO_START - 6 * day)
    const to = analyticsDate(DEMO_START)
    const scope = { shopIds: [shopId, 'pjs-spin'], from, to }
    const both = buildUsageAnalytics(workspace, scope)
    const one = buildUsageAnalytics(workspace, { ...scope, shopIds: [shopId], machineType: 'washer' })

    expect(both.summary.cycles).toBeGreaterThan(one.summary.cycles)
    expect(one.byMachine.every(({ machine }) => machine.shopId === shopId && machine.type === 'washer')).toBe(true)
    expect(one.summary.downtimeMinutes).toBe(one.byMachine.reduce((total, machine) => total + machine.downtimeMinutes, 0))
  })

  it('represents a missing branch as zero coverage and unavailable utilization', () => {
    const workspace = createSeed()
    const report = buildUsageAnalytics(workspace, {
      shopIds: ['missing'], from: earliestHistoryDate, to: analyticsDate(DEMO_START),
    })
    expect(report.summary.monitoredMinutes).toBe(0)
    expect(report.summary.utilization).toBeNull()
    expect(report.peakHour).toBeNull()
  })
})
