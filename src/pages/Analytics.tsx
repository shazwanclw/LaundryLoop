import { useMemo, useState } from 'react'
import { Activity, CalendarClock, ChartNoAxesColumnIncreasing, CircleAlert, Clock3, Download, WashingMachine, Wrench } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { analyticsDate, analyticsDayStart, buildUsageAnalytics, earliestHistoryDate, hourLabel } from '../domain/analytics'
import type { UsageAnalytics } from '../domain/analytics'
import { fmtDate, minutesLabel, ownedShops } from '../domain/selectors'
import type { MachineType } from '../domain/types'
import { useWorkspace } from '../store'
import { ActionLink, Badge, Button, EmptyState, Field, PageHeader, Panel, SectionHeading, ScrollRegion } from '../ui'
import './analytics.css'

const day = 86_400_000
const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekdaysInOrder = [1, 2, 3, 4, 5, 6, 0]
const machineOptions = [
  { value: 'all', label: 'All machines' }, { value: 'washer', label: 'Washers' }, { value: 'dryer', label: 'Dryers' },
]
type TypeFilter = 'all' | MachineType
type DateRange = 'today' | '7' | '30' | 'custom'

const chartMargins = { top: 13, right: 11, left: 0, bottom: 5 }
const grid = '#e4eaf3'
const axis = '#4c5c75'
const blue = '#2156dc'
const teal = '#147d75'

function percentage(value: number | null) {
  return value === null ? 'N/A' : `${value}%`
}

function duration(value: number) {
  const minutes = Math.round(value)
  return minutes === 0 ? '0 min' : minutesLabel(minutes)
}

function downloadAnalytics(analytics: UsageAnalytics, from: string, to: string) {
  const rows = [['Date (MYT)', 'Completed cycles', 'Running minutes', 'Monitored minutes', 'Eligible minutes', 'Utilization %', 'Downtime minutes'],
    ...analytics.byDay.map((row) => [row.date, row.cycles, Math.round(row.runningMinutes), Math.round(row.monitoredMinutes), Math.round(row.eligibleMinutes), row.utilization ?? '', Math.round(row.downtimeMinutes)]),
  ]
  const url = URL.createObjectURL(new Blob([rows.map((row) => row.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `laundryloop-demo-usage-${from}-to-${to}.csv`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

function MachineTypeFilter({ machineType, change }: { machineType: TypeFilter; change: (type: TypeFilter) => void }) {
  return <Field label="Machine type">
    <select value={machineType} onChange={(event) => change(event.currentTarget.value as TypeFilter)}>
      {machineOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </Field>
}

function CyclesChart({ data }: { data: UsageAnalytics }) {
  const points = data.byDay.length > 1
    ? data.byDay.map(({ date, label, cycles }) => ({ key: date, label, cycles }))
    : data.byHour.map(({ hour, label, cycles }) => ({ key: String(hour), label, cycles }))
  return <Panel className="analytics-chart-panel">
    <SectionHeading title="Completed cycles" description={data.byDay.length > 1 ? 'Cycles completed each day' : 'Cycles completed by hour'} />
    <figure className="analytics-chart" aria-label="Completed cycles bar chart">
      <ResponsiveContainer width="100%" height={238}>
        <BarChart data={points} margin={chartMargins}>
          <CartesianGrid stroke={grid} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" stroke={axis} tickLine={false} axisLine={false} minTickGap={22} tick={{ fontSize: 12 }} />
          <YAxis stroke={axis} tickLine={false} axisLine={false} allowDecimals={false} width={36} tick={{ fontSize: 12 }} />
          <Tooltip separator=" · " cursor={{ fill: '#eff4ff' }} />
          <Bar dataKey="cycles" name="Completed cycles" fill={blue} radius={[5, 5, 0, 0]} maxBarSize={35} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
    <details className="analytics-chart-data">
      <summary>View completed cycles data</summary>
      <ScrollRegion label="Completed cycles"><table className="table">
        <thead><tr><th scope="col">Period</th><th scope="col">Completed cycles</th></tr></thead>
        <tbody>{points.map((row) => <tr key={row.key}><th scope="row">{row.label}</th><td>{row.cycles}</td></tr>)}</tbody>
      </table></ScrollRegion>
    </details>
  </Panel>
}

type DemandPoint = { label: string; usage: number | null; comparison?: number | null }

function DemandChart({ data, series, comparisonName }: { data: DemandPoint[]; series: string; comparisonName?: string }) {
  return <>
    <figure className="analytics-chart" aria-label={`Hourly utilization for ${series}${comparisonName ? ` and ${comparisonName}` : ''}`}>
      <ResponsiveContainer width="100%" height={238}>
        <LineChart data={data} margin={chartMargins}>
          <CartesianGrid stroke={grid} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" stroke={axis} tickLine={false} axisLine={false} minTickGap={22} tick={{ fontSize: 12 }} />
          <YAxis stroke={axis} tickFormatter={(value: number) => `${value}%`} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickLine={false} axisLine={false} width={43} tick={{ fontSize: 12 }} />
          <Tooltip separator=" · " formatter={(value) => `${value}%`} />
          {comparisonName && <Legend wrapperStyle={{ fontSize: 13, paddingTop: 8 }} />}
          <Line dataKey="usage" name={series} type="monotone" stroke={blue} strokeWidth={3} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />
          {comparisonName && <Line dataKey="comparison" name={comparisonName} type="monotone" stroke={teal} strokeWidth={3} strokeDasharray="5 4" dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
    </figure>
    <details className="analytics-chart-data">
      <summary>View hourly utilization data</summary>
      <ScrollRegion label="Hourly utilization"><table className="table">
        <thead><tr><th scope="col">Hour (MYT)</th><th scope="col">{series}</th>{comparisonName && <th scope="col">{comparisonName}</th>}</tr></thead>
        <tbody>{data.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{percentage(row.usage)}</td>{comparisonName && <td>{percentage(row.comparison ?? null)}</td>}</tr>)}</tbody>
      </table></ScrollRegion>
    </details>
  </>
}

function UsageHeatmap({ data }: { data: UsageAnalytics['byWeekday'] }) {
  return <Panel className="analytics-heatmap">
    <SectionHeading title="Weekly demand pattern" description="Average monitored utilization by day and hour (MYT)." action={<div className="analytics-heat-key"><span>Lower</span><i data-level="1" /><i data-level="2" /><i data-level="3" /><i data-level="4" /><span>Higher</span></div>} />
    <ScrollRegion label="Weekly demand heatmap" className="analytics-heat-scroll">
      <div className="analytics-heat-grid" aria-hidden="true">
        <span />
        {Array.from({ length: 24 }, (_, hour) => <span className="analytics-heat-label" key={hour}>{hour % 3 === 0 ? hourLabel(hour) : ''}</span>)}
        {weekdaysInOrder.map((index) => <div className="analytics-heat-row" key={index}>
          <span className="analytics-heat-label">{weekdayNames[index]}</span>
          {data[index].map((row, hour) => {
            const level = row.utilization === null ? 0 : Math.min(4, Math.floor(row.utilization / 25) + 1)
            return <i key={hour} data-level={level} title={`${weekdayNames[index]} ${hourLabel(hour)} · ${percentage(row.utilization)}`} />
          })}
        </div>)}
      </div>
    </ScrollRegion>
    <details className="analytics-chart-data">
      <summary>View weekly heatmap data</summary>
      <ScrollRegion label="Weekly heatmap data"><table className="table analytics-heat-table">
        <thead><tr><th scope="col">Day</th>{data[0].map((_, hour) => <th scope="col" key={hour}>{hourLabel(hour)}</th>)}</tr></thead>
        <tbody>{weekdaysInOrder.map((index) => <tr key={index}><th scope="row">{weekdayNames[index]}</th>{data[index].map((row, hour) => <td key={hour}>{percentage(row.utilization)}</td>)}</tr>)}</tbody>
      </table></ScrollRegion>
    </details>
  </Panel>
}

export function OperatorAnalytics() {
  const ws = useWorkspace((state) => state.ws)
  const ownerId = useWorkspace((state) => state.ownerId)
  const branchId = useWorkspace((state) => state.branchId)
  const setBranch = useWorkspace((state) => state.setBranch)
  const [range, setRange] = useState<DateRange>('7')
  const [machineType, setMachineType] = useState<TypeFilter>('all')
  const [selectedMachine, setSelectedMachine] = useState('')
  const today = analyticsDate(ws.now)
  const [custom, setCustom] = useState({ from: analyticsDate(ws.now - 6 * day), to: today })
  const from = range === 'custom' ? custom.from : analyticsDate(ws.now - (range === 'today' ? 0 : (Number(range) - 1) * day))
  const to = range === 'custom' ? custom.to : today
  const dateError = range === 'custom' && (!from || !to || from < earliestHistoryDate || from > to || to > today)
  const branches = useMemo(() => ownedShops(ws, ownerId), [ws, ownerId])
  const branch = branches.find((option) => option.id === branchId)
  const shopIds = useMemo(() => branch ? [branch.id] : branches.map((option) => option.id), [branch, branches])
  const machines = Object.values(ws.machines).filter((machine) => shopIds.includes(machine.shopId) && (machineType === 'all' || machine.type === machineType))
  const machineId = machines.some((machine) => machine.id === selectedMachine) ? selectedMachine : ''
  const usage = useMemo(() => buildUsageAnalytics(ws, { shopIds, from, to, machineType, machineId }), [ws, shopIds, from, to, machineType, machineId])
  const machineRanking = usage.byMachine.filter((row) => row.utilization !== null).sort((left, right) => right.utilization! - left.utilization! || right.runningMinutes - left.runningMinutes)
  const demand = usage.byHour.map(({ label, utilization }) => ({ label, usage: utilization }))
  const hour = usage.byHour.find((point) => point.hour === usage.peakHour)
  const downtime = usage.cases.filter((record) => record.downtimeMinutes > 0 || record.restrictedSince !== undefined)
    .sort((a, b) => (b.restrictedSince ?? b.closedAt ?? b.createdAt) - (a.restrictedSince ?? a.closedAt ?? a.createdAt))
  const metrics = [
    { label: 'Completed cycles', value: usage.summary.cycles.toLocaleString('en-MY'), icon: WashingMachine, caption: 'Across selected machines' },
    { label: 'Utilization', value: percentage(usage.summary.utilization), icon: Activity, caption: 'Running ÷ monitored time' },
    { label: 'Peak hour', value: hour?.label ?? 'N/A', icon: CalendarClock, caption: hour ? `${hour.utilization}% average utilization (MYT)` : 'Requires observed activity' },
    { label: 'Maintenance downtime', value: duration(usage.summary.downtimeMinutes), icon: Wrench, caption: 'During scheduled hours' },
    { label: 'Customer fault reports', value: String(usage.faultReports), icon: CircleAlert, caption: 'Submitted in the period' },
    { label: 'Mean time to resolve', value: usage.meanResolutionMinutes === null ? 'N/A' : duration(usage.meanResolutionMinutes), icon: Clock3, caption: 'For cases resolved in the period' },
  ]

  return <div className="stack analytics-page">
    <PageHeader title="Usage analytics" description="Find patterns in machine demand and choose when to schedule maintenance." actions={
      <Button variant="secondary" disabled={Boolean(dateError) || !usage.byDay.length} onClick={() => downloadAnalytics(usage, from, to)}><Download size={17} /> Export CSV</Button>
    } />
    <Panel className="analytics-filters">
      <div className="analytics-filter-grid">
        <Field label="Analytics branch">
          <select value={branch?.id ?? ''} onChange={(event) => setBranch(event.currentTarget.value)}>
            <option value="">All owned branches</option>
            {branches.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </Field>
        <Field label="Date range">
          <select value={range} onChange={(event) => setRange(event.currentTarget.value as DateRange)}>
            <option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Custom range</option>
          </select>
        </Field>
        <MachineTypeFilter machineType={machineType} change={setMachineType} />
        <Field label="Machine">
          <select value={machineId} onChange={(event) => setSelectedMachine(event.currentTarget.value)}>
            <option value="">All matching machines</option>
            {machines.map((machine) => <option key={machine.id} value={machine.id}>{branch ? machine.label : `${ws.shops[machine.shopId].name} · ${machine.label}`}</option>)}
          </select>
        </Field>
        {range === 'custom' && <>
          <Field label="From date"><input type="date" min={earliestHistoryDate} max={custom.to || today} value={custom.from} onChange={(event) => setCustom({ ...custom, from: event.currentTarget.value })} /></Field>
          <Field label="To date"><input type="date" min={custom.from || earliestHistoryDate} max={today} value={custom.to} onChange={(event) => setCustom({ ...custom, to: event.currentTarget.value })} /></Field>
        </>}
      </div>
      {dateError ? <p className="analytics-filter-foot" role="alert">Choose an end date on or after the start date within the available demo period.</p>
        : <p className="analytics-filter-foot"><CalendarClock size={15} aria-hidden="true" /> {fmtDate(analyticsDayStart(from))} to {fmtDate(analyticsDayStart(to))} · Malaysia time</p>}
    </Panel>

    {!dateError && !usage.summary.eligibleMinutes && <EmptyState icon={<ChartNoAxesColumnIncreasing />} title="No recorded usage in this period" description="Choose a different time range, branch or machine to see the available history." />}
    {!dateError && usage.summary.eligibleMinutes > 0 && <>
      <div className="analytics-metrics">
        {metrics.map(({ label, value, icon: Icon, caption }) => <Panel className="analytics-metric" key={label}>
          <div className="analytics-metric-caption"><span className="analytics-icon"><Icon size={17} aria-hidden="true" /></span><span>{label}</span></div>
          <strong>{value}</strong>
          <small>{caption}</small>
        </Panel>)}
      </div>
      <div className="analytics-primary-charts">
        <CyclesChart data={usage} />
        <Panel className="analytics-chart-panel">
          <SectionHeading title="Hourly demand" description="Average utilization by hour of day (MYT)." action={<Badge tone="blue">{percentage(usage.summary.coverage)} coverage</Badge>} />
          <DemandChart data={demand} series="Utilization" />
        </Panel>
      </div>
      <UsageHeatmap data={usage.byWeekday} />
      <div className="analytics-primary-charts analytics-lower-charts">
        <Panel>
          <SectionHeading title="Machine utilization" description="Open a machine to investigate its activity." />
          {machineRanking.length > 0 ? <div className="analytics-machine-list">
            {machineRanking.map(({ machine, utilization, cycles }, index) => <Link className="analytics-machine" key={machine.id} to={`/operator/machines/${machine.id}`}>
              <div className="analytics-machine-name"><strong>{machine.label}</strong><span>{ws.shops[machine.shopId].name} · {cycles} {cycles === 1 ? 'cycle' : 'cycles'}</span></div>
              <div className="analytics-machine-bar" aria-hidden="true"><span style={{ width: `${utilization}%` }} /></div>
              <span className="analytics-machine-value">{utilization}%{index === 0 && <span className="analytics-most">Highest</span>}</span>
            </Link>)}
          </div> : <p className="muted">No monitored machine time for these filters.</p>}
        </Panel>
        <Panel>
          <SectionHeading title="Downtime and maintenance" description="Review the cases behind reported downtime." action={<ActionLink variant="ghost" to={`/operator/maintenance${machineId ? `?machine=${encodeURIComponent(machineId)}` : ''}`}>Maintenance inbox</ActionLink>} />
          {downtime.length > 0 ? <ScrollRegion label="Downtime and maintenance"><table className="table">
            <thead><tr><th scope="col">Case</th><th scope="col">Machine</th><th scope="col">Restriction in period</th></tr></thead>
            <tbody>{downtime.map((record) => {
              const start = record.restrictedSince ?? (record.closedAt ?? ws.now) - record.downtimeMinutes * 60_000
              const restricted = Math.max(0, Math.min(record.closedAt ?? ws.now, analyticsDayStart(to) + day) - Math.max(start, analyticsDayStart(from)))
              return <tr key={record.id}><th scope="row"><Link to={`/operator/maintenance/${record.id}`}>{record.id}</Link><small className="analytics-table-detail">{record.category}</small></th><td>{ws.machines[record.machineId]?.label ?? record.machineId}</td><td>{duration(restricted / 60_000)}</td></tr>
            })}</tbody>
          </table></ScrollRegion> : <p className="muted">No recorded maintenance restrictions match these filters.</p>}
        </Panel>
      </div>
      <details className="analytics-definition">
        <summary>How these metrics are calculated</summary>
        <p>Utilization divides running minutes by monitored minutes during self-service hours. Coverage divides monitored minutes by scheduled minutes. Downtime comes from documented maintenance restrictions during scheduled hours. Mean time to resolve uses cases resolved in the selected period. Data is simulated.</p>
      </details>
    </>}
  </div>
}

export function CustomerUsage() {
  const ws = useWorkspace((state) => state.ws)
  const [params, setParams] = useSearchParams()
  const shops = Object.values(ws.shops).sort((a, b) => a.distanceKm - b.distanceKm)
  const [comparisonId, setComparisonId] = useState('')
  const [weekday, setWeekday] = useState(new Date(ws.now + 8 * 3_600_000).getUTCDay())
  const [machineType, setMachineType] = useState<TypeFilter>('all')
  const shop = ws.shops[params.get('shop') ?? ''] ?? shops[0]
  const comparisonShop = comparisonId && comparisonId !== shop?.id ? ws.shops[comparisonId] : undefined
  const historicEnd = analyticsDate(ws.now)
  const usage = useMemo(() => buildUsageAnalytics(ws, {
    shopIds: shop ? [shop.id] : [], from: earliestHistoryDate, to: historicEnd, historicalOnly: true, machineType, weekday,
  }), [ws, shop, historicEnd, machineType, weekday])
  const comparison = useMemo(() => comparisonShop ? buildUsageAnalytics(ws, {
    shopIds: [comparisonShop.id], from: earliestHistoryDate, to: historicEnd, historicalOnly: true, machineType, weekday,
  }) : undefined, [ws, comparisonShop, historicEnd, machineType, weekday])
  const weekly = useMemo(() => buildUsageAnalytics(ws, {
    shopIds: shop ? [shop.id] : [], from: earliestHistoryDate, to: historicEnd, historicalOnly: true, machineType,
  }), [ws, shop, historicEnd, machineType])
  const quiet = usage.byHour.filter((record) => record.utilization !== null).sort((a, b) => a.utilization! - b.utilization! || a.hour - b.hour).slice(0, 3)
  const points = usage.byHour.map((row, index) => ({ label: row.label, usage: row.utilization, comparison: comparison?.byHour[index]?.utilization }))

  return <div className="stack analytics-page">
    <PageHeader title="Busy hours" description="Use typical demand to choose a quieter time to visit." actions={<ActionLink to="/customer/explore?available=1">Check current availability</ActionLink>} />
    <Panel className="analytics-filters customer-analytics-filters">
      <div className="analytics-filter-grid">
        <Field label="Laundromat"><select value={shop?.id ?? ''} onChange={(event) => setParams({ shop: event.currentTarget.value })}>
          {shops.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select></Field>
        <Field label="Compare with"><select value={comparisonShop?.id ?? ''} onChange={(event) => setComparisonId(event.currentTarget.value)}>
          <option value="">No comparison</option>
          {shops.filter((option) => option.id !== shop?.id).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select></Field>
        <Field label="Day of week"><select value={weekday} onChange={(event) => setWeekday(Number(event.currentTarget.value))}>
          {weekdaysInOrder.map((index) => <option key={index} value={index}>{weekdayNames[index]}</option>)}
        </select></Field>
        <MachineTypeFilter machineType={machineType} change={setMachineType} />
      </div>
    </Panel>
    <div className="analytics-primary-charts customer-demand">
      <Panel className="analytics-chart-panel">
        <SectionHeading title="Typical demand by hour" description="Based on simulated historical visits. Check current availability before leaving." />
        {usage.summary.monitoredMinutes > 0 ? <DemandChart data={points} series={shop.name} comparisonName={comparisonShop?.name} />
          : <EmptyState icon={<ChartNoAxesColumnIncreasing />} title="No history for this selection" description="Try another laundromat, day or machine type." />}
        {comparison && !comparison.summary.monitoredMinutes && <p className="muted">{comparisonShop?.name} has no recorded history for these filters.</p>}
      </Panel>
      <Panel className="analytics-quiet-panel">
        <div className="analytics-quiet-icon"><Clock3 size={24} aria-hidden="true" /></div>
        <SectionHeading title="Typically quieter" description={`${weekdayNames[weekday]} · ${shop?.name ?? 'Selected laundromat'}`} />
        {quiet.length ? <ul className="analytics-quiet-list">{quiet.map((row) => <li key={row.hour}><strong>{row.label}</strong><span>{row.utilization}% utilized</span></li>)}</ul>
          : <p>Historical demand is unavailable for this selection.</p>}
        {shop && <ActionLink to={`/customer/laundromats/${shop.id}`} variant="secondary">View current machines</ActionLink>}
      </Panel>
    </div>
    <UsageHeatmap data={weekly.byWeekday} />
  </div>
}
