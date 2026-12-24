import { createSeed, DEMO_START, MINUTE as minute } from './seed'
import { clockMinutes, FEED_FRESH_MINUTES } from './selectors'
import type { Cycle, MachineType, WeeklyHours, Workspace } from './types'

const hour = 60 * minute
const day = 24 * hour
const malaysiaOffset = 8 * hour
const dateFormatter = new Intl.DateTimeFormat('en-MY', { day: 'numeric', month: 'short', timeZone: 'Asia/Kuala_Lumpur' })

export function analyticsDate(timestamp: number) {
  return new Date(timestamp + malaysiaOffset).toISOString().slice(0, 10)
}

export const earliestHistoryDate = analyticsDate(DEMO_START - 29 * day)

export function analyticsDayStart(date: string) {
  return Date.parse(`${date}T00:00:00+08:00`)
}

export function hourLabel(value: number) {
  return `${value % 12 || 12} ${value < 12 ? 'am' : 'pm'}`
}

export interface UsageScope {
  shopIds: string[]
  from: string
  to: string
  machineType?: MachineType | 'all'
  machineId?: string
  weekday?: number
  historicalOnly?: boolean
}

interface Period { start: number; end: number }

export interface UsageTotals {
  cycles: number
  runningMinutes: number
  monitoredMinutes: number
  eligibleMinutes: number
  downtimeMinutes: number
}

export interface UsageBucket extends UsageTotals {
  utilization: number | null
  coverage: number | null
}

const emptyTotals = (): UsageTotals => ({ cycles: 0, runningMinutes: 0, monitoredMinutes: 0, eligibleMinutes: 0, downtimeMinutes: 0 })

function addUsage(target: UsageTotals, value: UsageTotals) {
  target.cycles += value.cycles
  target.runningMinutes += value.runningMinutes
  target.monitoredMinutes += value.monitoredMinutes
  target.eligibleMinutes += value.eligibleMinutes
  target.downtimeMinutes += value.downtimeMinutes
}

function measured(totals: UsageTotals): UsageBucket {
  return {
    ...totals,
    utilization: totals.monitoredMinutes > 0 ? Math.round(100 * totals.runningMinutes / totals.monitoredMinutes) : null,
    coverage: totals.eligibleMinutes > 0 ? Math.round(100 * totals.monitoredMinutes / totals.eligibleMinutes) : null,
  }
}

function minutesBetween(start: number, end: number) {
  return Math.max(0, (end - start) / minute)
}

function intersection(left: Period, right: Period): Period[] {
  const start = Math.max(left.start, right.start)
  const end = Math.min(left.end, right.end)
  return end > start ? [{ start, end }] : []
}

function union(periods: Period[]) {
  const merged: Period[] = []
  for (const period of periods.filter(({ start, end }) => end > start).sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1)
    if (last && period.start <= last.end) last.end = Math.max(last.end, period.end)
    else merged.push({ ...period })
  }
  return merged
}

function overlap(periods: Period[], other: Period[]) {
  return periods.reduce((total, a) => total + other.reduce((sum, b) => sum + minutesBetween(Math.max(a.start, b.start), Math.min(a.end, b.end)), 0), 0)
}

function exclude(periods: Period[], blocked: Period[]) {
  return blocked.reduce((current, period) => current.flatMap((span) => {
    if (period.start >= span.end || period.end <= span.start) return [span]
    const before = { start: span.start, end: Math.min(period.start, span.end) }
    const after = { start: Math.max(period.end, span.start), end: span.end }
    return [before, after].filter(({ start, end }) => start < end)
  }), periods)
}

function wholeMinutes(periods: Period[]) {
  return periods.reduce((sum, span) => sum + minutesBetween(span.start, span.end), 0)
}

function openWindows(hours: WeeklyHours, midnight: number, weekday: number) {
  const windows: Period[] = []
  for (const dayOffset of [-1, 0]) {
    const schedule = hours[(weekday + dayOffset + 7) % 7]
    if (!schedule) continue
    const base = midnight + dayOffset * day
    const open = clockMinutes(schedule.open)
    const close = clockMinutes(schedule.close)
    if (!Number.isFinite(open + close) || open === close) continue
    const closing = close > open ? close : close + 24 * 60
    windows.push(...intersection({ start: base + open * minute, end: base + closing * minute }, { start: midnight, end: midnight + day }))
  }
  return union(windows)
}

function sample(key: string) {
  let value = 2166136261
  for (let index = 0; index < key.length; index++) value = Math.imul(value ^ key.charCodeAt(index), 16777619)
  return (value >>> 0) / 4294967296
}

function baselineLoad(shopId: string, machineId: string, date: string, weekday: number, hourOfDay: number, type: MachineType) {
  const weekend = weekday === 0 || weekday === 6
  const midday = Math.max(0, 1 - Math.abs(hourOfDay - (weekend ? 11 : 13)) / 5)
  const evening = Math.max(0, 1 - Math.abs(hourOfDay - (weekend ? 17 : 19)) / 5)
  const localDemand = sample(`${shopId}-${date}-${hourOfDay}`) * 0.16
  const variation = sample(`${machineId}-${date}-${hourOfDay}`) * 0.14
  return 0.025 + (weekend ? 0.40 : 0.23) * midday + (weekend ? 0.29 : 0.60) * evening + localDemand + variation + (type === 'dryer' ? 0.025 : 0.07)
}

function rangeValues<T>(count: number, create: (index: number) => T) {
  return Array.from({ length: count }, (_, index) => create(index))
}

let baseline: Pick<Workspace, 'shops' | 'machines'> | undefined

export function buildUsageAnalytics(ws: Workspace, scope: UsageScope) {
  baseline ??= createSeed()
  const history = baseline
  const { shopIds, machineType, machineId, weekday, historicalOnly } = scope
  const from = Math.max(analyticsDayStart(scope.from), analyticsDayStart(earliestHistoryDate))
  const to = Math.min(analyticsDayStart(scope.to) + day, historicalOnly ? DEMO_START : ws.now + 1)
  const inRange = (timestamp: number) => timestamp >= from && timestamp < to
  const selected = new Set(shopIds)
  const machines = Object.values(ws.machines).filter((record) => selected.has(record.shopId)
    && (!machineId || record.id === machineId)
    && (!machineType || machineType === 'all' || record.type === machineType))
  const machineIds = new Set(machines.map((machine) => machine.id))
  const machineTotals = new Map(machines.map((machine) => [machine.id, emptyTotals()]))
  const cases = Object.values(ws.cases).filter((record) => record.machineId !== undefined && machineIds.has(record.machineId))
  const outages = new Map(shopIds.map((id) => {
    const incidents = Object.values(ws.incidents).filter((incident) => incident.shopId === id)
    const periods = incidents.map((incident) => ({ start: incident.startedAt, end: incident.resolvedAt ?? ws.now }))
    const feed = ws.integrations[id]
    if (feed?.connected) periods.push({ start: feed.lastSeen + FEED_FRESH_MINUTES * minute, end: ws.now })
    else if (feed && !incidents.some((incident) => incident.resolvedAt === undefined)) periods.push({ start: feed.lastSeen, end: ws.now })
    return [id, union(periods)]
  }))
  const restrictions = new Map(machines.map((machine) => [machine.id, union(cases.flatMap((record) => {
    if (record.machineId !== machine.id) return []
    const start = record.restrictedSince ?? (record.closedAt !== undefined && record.downtimeMinutes > 0 ? record.closedAt - record.downtimeMinutes * minute : undefined)
    return start === undefined ? [] : [{ start, end: record.closedAt ?? ws.now }]
  }))]))
  const actualCycles = new Map<string, Cycle[]>()
  const runningSpans = new Map<string, Period[]>()
  for (const cycle of Object.values(ws.cycles)) {
    if (!machineIds.has(cycle.machineId)) continue
    const end = cycle.finishedAt ?? (ws.machines[cycle.machineId].cycleId === cycle.id ? Math.min(ws.now, cycle.endsAt) : cycle.startedAt)
    const start = Math.max(DEMO_START, cycle.startedAt)
    if (end > start) runningSpans.set(cycle.machineId, [...(runningSpans.get(cycle.machineId) ?? []), { start, end }])
    if (cycle.finishedAt !== undefined && cycle.finishedAt >= DEMO_START) actualCycles.set(cycle.machineId, [...(actualCycles.get(cycle.machineId) ?? []), cycle])
  }

  const byHour = rangeValues(24, () => emptyTotals())
  const byWeekday = rangeValues(7, () => rangeValues(24, () => emptyTotals()))
  const byDay: (UsageBucket & { date: string; label: string })[] = []
  const allUsage = emptyTotals()

  for (let midnight = from; midnight < to; midnight += day) {
    const dayOfWeek = new Date(midnight + malaysiaOffset).getUTCDay()
    if (weekday !== undefined && weekday !== dayOfWeek) continue
    const date = analyticsDate(midnight)
    const daily = emptyTotals()
    const endOfDay = Math.min(to, midnight + day)

    for (const machine of machines) {
      const shop = ws.shops[machine.shopId]
      if (!shop) continue

      const original = history.machines[machine.id]
      const baselineWindows = original && midnight < DEMO_START ? openWindows(history.shops[original.shopId].hours, midnight, dayOfWeek) : []
      const laterWindows = endOfDay > DEMO_START ? openWindows(shop.hours, midnight, dayOfWeek) : []
      const blocked = outages.get(shop.id) ?? []
      const maintenance = restrictions.get(machine.id) ?? []
      const active = union(runningSpans.get(machine.id) ?? [])
      const finished = actualCycles.get(machine.id) ?? []
      const firstObserved = original ? DEMO_START : ws.events.find((event) => event.machineId === machine.id)?.at ?? machine.updatedAt
      const cycleLength = machine.type === 'dryer' ? 38 : 42
      let baselineRunning = 0

      for (let index = 0; index < 24; index++) {
        const start = midnight + index * hour
        const end = Math.min(start + hour, endOfDay)
        if (end <= start) break
        const historical = baselineWindows.flatMap((window) => intersection(window, { start, end: Math.min(end, DEMO_START) }))
        const actual = laterWindows.flatMap((window) => intersection(window, { start: Math.max(start, firstObserved, DEMO_START), end }))
        const eligibleMinutes = wholeMinutes(historical) + wholeMinutes(actual)
        const historicalKnown = sample(`${shop.id}-coverage-${date}-${index}`) > 0.025 ? historical : []
        const actualKnown = exclude(actual, blocked)
        const observed = wholeMinutes(historicalKnown) + wholeMinutes(actualKnown)
        const baseRunning = wholeMinutes(exclude(historicalKnown, maintenance)) * baselineLoad(shop.id, machine.id, date, dayOfWeek, index, machine.type)
        const simulatedRunning = overlap(exclude(actualKnown, maintenance), active)
        const before = Math.floor(baselineRunning / cycleLength)
        baselineRunning += baseRunning
        const baselineCycles = Math.floor(baselineRunning / cycleLength) - before
        const completed = historicalOnly ? 0 : finished.filter((cycle) => cycle.finishedAt! >= start && cycle.finishedAt! < end).length
        const totals: UsageTotals = {
          cycles: baselineCycles + completed,
          runningMinutes: baseRunning + simulatedRunning,
          monitoredMinutes: observed,
          eligibleMinutes,
          downtimeMinutes: overlap([...historical, ...actual], maintenance),
        }
        addUsage(machineTotals.get(machine.id)!, totals)
        addUsage(byHour[index], totals)
        addUsage(byWeekday[dayOfWeek][index], totals)
        addUsage(daily, totals)
      }
    }

    addUsage(allUsage, daily)
    byDay.push({ date, label: dateFormatter.format(midnight), ...measured(daily) })
  }

  const hourly = byHour.map((totals, index) => ({ hour: index, label: hourLabel(index), ...measured(totals) }))
  const peak = hourly.filter((row) => row.runningMinutes > 0).sort((a, b) => b.runningMinutes / b.monitoredMinutes - a.runningMinutes / a.monitoredMinutes)[0]
  const resolved = cases.filter((record) => record.status === 'resolved' && record.closedAt !== undefined && inRange(record.closedAt))

  return {
    summary: measured(allUsage),
    byDay,
    byHour: hourly,
    byWeekday: byWeekday.map((row) => row.map(measured)),
    byMachine: machines.map((machine) => ({ machine, ...measured(machineTotals.get(machine.id)!) })),
    peakHour: peak?.hour ?? null,
    faultReports: Object.values(ws.reports).filter((report) => report.machineId !== undefined && machineIds.has(report.machineId) && inRange(report.createdAt)).length,
    meanResolutionMinutes: resolved.length > 0 ? resolved.reduce((sum, record) => sum + minutesBetween(record.createdAt, record.closedAt!), 0) / resolved.length : null,
    cases: cases.filter((record) => record.createdAt < to && (record.closedAt ?? ws.now) >= from),
  }
}

export type UsageAnalytics = ReturnType<typeof buildUsageAnalytics>
