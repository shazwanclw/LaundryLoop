import { reportPlaces } from './issues'
import { MINUTE } from './seed'
import type {
  CaseStatus,
  CounterState,
  FaultReport,
  Machine,
  MachineState,
  MachineType,
  Notification,
  OrderStatus,
  PlaceId,
  QueueTicket,
  Role,
  Shop,
  TicketStatus,
  WeeklyHours,
  Workspace,
} from './types'

export const CUSTOMER_ID = 'demo-customer'
/** Whether this customer sent the report. */
export const isMine = (report: Pick<FaultReport, 'reporterId'>) =>
  report.reporterId === undefined || report.reporterId === CUSTOMER_ID
export const MYT = 'Asia/Kuala_Lumpur'
export const FEED_FRESH_MINUTES = 8
const MYT_OFFSET = 8 * 60 * MINUTE
const DAY = 24 * 60 * MINUTE

export const machineStateLabels: Record<MachineState, string> = {
  available: 'Available',
  'in-use': 'In use',
  'cycle-finished': 'Cycle finished',
  'out-of-service': 'Out of service',
  unknown: 'Status unknown',
}
export const counterStateLabels: Record<CounterState, string> = {
  open: 'Open',
  closed: 'Closed',
  paused: 'Intake paused',
  full: 'Queue full',
  cutoff: 'Intake closed',
}
export const caseStatusLabels: Record<CaseStatus, string> = {
  open: 'Open',
  closed: 'Closed',
}
export const caseStatusTones = { open: 'amber', closed: 'green' } as const
export const ticketStatusLabels: Record<TicketStatus, string> = {
  waiting: 'Waiting',
  called: 'Called',
  serving: 'In handover',
  'handed-over': 'Handed over',
  cancelled: 'Cancelled',
  'no-show': 'No show',
}
export const orderStatusLabels: Record<OrderStatus, string> = {
  received: 'Received',
  washing: 'Washing',
  drying: 'Drying',
  ready: 'Ready for collection',
  collected: 'Collected',
}

const timeFormat = new Intl.DateTimeFormat('en-MY', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: MYT,
})
const secondsFormat = new Intl.DateTimeFormat('en-MY', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: MYT,
})
const dateFormat = new Intl.DateTimeFormat('en-MY', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: MYT,
})
const dayFormat = new Intl.DateTimeFormat('en-MY', { weekday: 'short', timeZone: MYT })
const rmFormat = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' })

export const fmtTime = (timestamp: number) => timeFormat.format(timestamp)
export const fmtSeconds = (timestamp: number) => secondsFormat.format(timestamp)
export const fmtDate = (timestamp: number) => dateFormat.format(timestamp)
export const money = (amount: number) => rmFormat.format(amount)
export const minutesLabel = (minutes: number) =>
  minutes < 60
    ? `${Math.round(minutes)} min`
    : `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`
/** "8 min", or "7:42" while the clock runs and the seconds are worth showing. */
export function timeLeft(ws: Workspace, until: number) {
  const seconds = Math.max(0, Math.ceil((until - ws.now) / 1000))
  if (ws.clockMode !== 'auto' && ws.now % MINUTE === 0) return minutesLabel(Math.ceil(seconds / 60))
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return `${hours ? `${hours}:${twoDigits(minutes)}` : minutes}:${twoDigits(seconds % 60)}`
}
export const shopHref = (shopId: string) => `/customer/laundromats/${shopId}`
export const machineHref = (machine: Pick<Machine, 'id' | 'shopId'>) =>
  `${shopHref(machine.shopId)}/machines/${machine.id}`
/** The machine or place a report or case is about. */
export const subjectLabel = (ws: Workspace, about: { machineId?: string; place?: PlaceId }) =>
  about.place ? reportPlaces[about.place].label : (ws.machines[about.machineId ?? '']?.label ?? 'Machine')
export const ownedShops = (ws: Workspace, ownerId: string) =>
  Object.values(ws.shops).filter((shop) => shop.ownerId === ownerId)
export const shopMachines = (ws: Workspace, shopId: string) =>
  Object.values(ws.machines).filter((machine) => machine.shopId === shopId)
export const currentCycle = (ws: Workspace, machine: Machine) =>
  machine.cycleId ? ws.cycles[machine.cycleId] : undefined

export function ageLabel(now: number, at: number) {
  const minutes = Math.floor((now - at) / MINUTE)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`
  return fmtDate(at)
}

export function clockMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return Number.NaN
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (minute > 59 || hour > 24 || (hour === 24 && minute !== 0)) return Number.NaN
  return hour * 60 + minute
}

export function localMidnight(timestamp: number) {
  return Math.floor((timestamp + MYT_OFFSET) / DAY) * DAY - MYT_OFFSET
}

function hoursWindow(hours: WeeklyHours, midnight: number) {
  const day = new Date(midnight + MYT_OFFSET).getUTCDay()
  const schedule = hours[day]
  if (!schedule) return undefined
  const from = clockMinutes(schedule.open)
  const to = clockMinutes(schedule.close)
  if (!Number.isFinite(from + to) || from === to) return undefined
  return {
    start: midnight + from * MINUTE,
    end: midnight + (to < from ? to + 1440 : to) * MINUTE,
    allDay: from === 0 && to === 1440,
  }
}

export function getHoursInfo(
  hours: WeeklyHours,
  now: number,
): { open: boolean; label: string; nextOpening: string | null; endAt?: number } {
  const midnight = localMidnight(now)
  const windows = [-1, 0, 1, 2, 3, 4, 5, 6, 7].flatMap(
    (offset) => hoursWindow(hours, midnight + offset * DAY) ?? [],
  )
  const current = windows.find((window) => now >= window.start && now < window.end)
  const next = windows.find((window) => window.start > now)
  return {
    open: Boolean(current),
    label: current
      ? current.allDay
        ? 'Open 24 hours'
        : `Open until ${fmtTime(current.end)}`
      : 'Closed',
    endAt: current?.end,
    nextOpening: next
      ? `${next.start < midnight + DAY ? 'Today' : next.start < midnight + 2 * DAY ? 'Tomorrow' : dayFormat.format(next.start)} at ${fmtTime(next.start)}`
      : null,
  }
}

export function observedAt(ws: Workspace, machine: Machine) {
  return ws.integrations[machine.shopId]?.lastSeen ?? machine.updatedAt
}

export function machineState(ws: Workspace, machine: Machine): MachineState {
  if (
    machine.state === 'fault' ||
    Object.values(ws.cases).some(
      (item) => item.machineId === machine.id && item.restrictedSince !== undefined,
    )
  )
    return 'out-of-service'
  const feed = ws.integrations[machine.shopId]
  if (!feed?.connected || ws.now - observedAt(ws, machine) > FEED_FRESH_MINUTES * MINUTE)
    return 'unknown'
  const states: Record<Exclude<Machine['state'], 'fault'>, MachineState> = {
    ready: 'available',
    running: 'in-use',
    completed: 'cycle-finished',
    unconfirmed: 'unknown',
  }
  return states[machine.state]
}

export interface BrowseFilters {
  query?: string
  area?: string
  shopId?: string
  payment?: string
  type?: MachineType | 'any'
  minKg?: number
  maxPrice?: number
  maxDistance?: number
  state?: MachineState | 'any'
  openOnly?: boolean
  dropOffOnly?: boolean
  savedOnly?: boolean
}

export function filterMachines(ws: Workspace, filters: BrowseFilters) {
  const needle = filters.query?.trim().toLowerCase()
  const shopIds = new Set(
    Object.values(ws.shops)
      .filter(
        (shop) =>
          (!filters.area || filters.area === shop.area) &&
          (!filters.shopId || filters.shopId === shop.id) &&
          (!filters.payment || shop.payments.includes(filters.payment)) &&
          (!filters.dropOffOnly || shop.counter) &&
          (!filters.savedOnly || ws.favourites.includes(shop.id)) &&
          (!filters.maxDistance || shop.distanceKm <= filters.maxDistance) &&
          (!filters.openOnly || getHoursInfo(shop.hours, ws.now).open),
      )
      .map((shop) => shop.id),
  )
  return Object.values(ws.machines).filter(
    (machine) =>
      shopIds.has(machine.shopId) &&
      (!filters.type || filters.type === 'any' || machine.type === filters.type) &&
      (!filters.minKg || machine.capacityKg >= filters.minKg) &&
      (!filters.maxPrice || machine.price <= filters.maxPrice) &&
      (!filters.state || filters.state === 'any' || machineState(ws, machine) === filters.state) &&
      (!needle ||
        [
          machine.id,
          machine.label,
          ws.shops[machine.shopId].name,
          ws.shops[machine.shopId].area,
          ws.shops[machine.shopId].counter ? 'staffed drop-off' : '',
        ].some((value) => value.toLowerCase().includes(needle))),
  )
}

export function shopAvailability(ws: Workspace, shop: Shop) {
  const open = getHoursInfo(shop.hours, ws.now).open
  const counts = { washer: { free: 0, total: 0 }, dryer: { free: 0, total: 0 }, unknown: 0 }
  for (const machine of shopMachines(ws, shop.id)) {
    const state = machineState(ws, machine)
    counts[machine.type].total++
    if (state === 'unknown') counts.unknown++
    if (open && state === 'available') counts[machine.type].free++
  }
  return counts
}

export const isActiveTicket = (ticket: QueueTicket) =>
  ['waiting', 'called', 'serving'].includes(ticket.status)
export const getQueue = (ws: Workspace, shopId: string) =>
  Object.values(ws.tickets)
    .filter((ticket) => ticket.shopId === shopId)
    .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id, undefined, { numeric: true }))

export function getQueueInfo(
  ws: Workspace,
  shop: Shop,
): {
  status: CounterState
  waiting: number
  active: number
  etaMinutes: number | null
  nextOpening: string | null
} {
  const active = getQueue(ws, shop.id).filter(isActiveTicket)
  const waiting = active.filter((ticket) => ticket.status === 'waiting').length
  const counter = shop.counter
  if (!counter) return { status: 'closed', active: 0, waiting: 0, etaMinutes: null, nextOpening: null }
  const hours = getHoursInfo(counter.hours, ws.now)
  let status: CounterState = 'open'
  if (!hours.open) status = 'closed'
  else if (!counter.accepting) status = 'paused'
  else if (
    counter.cutoffMinutes > 0 &&
    hours.endAt !== undefined &&
    ws.now >= hours.endAt - counter.cutoffMinutes * MINUTE
  )
    status = 'cutoff'
  else if (active.length >= counter.capacity) status = 'full'
  return {
    status,
    waiting,
    active: active.length,
    etaMinutes: status === 'open' ? active.length * counter.minutesPerHandover : null,
    nextOpening: hours.nextOpening,
  }
}

export function getTicketProgress(ws: Workspace, ticket: QueueTicket) {
  const queue = getQueue(ws, ticket.shopId).filter(isActiveTicket)
  const ahead =
    ticket.status === 'waiting'
      ? Math.max(
          0,
          queue.findIndex((item) => item.id === ticket.id),
        )
      : 0
  return { ahead, etaMinutes: ahead * (ws.shops[ticket.shopId]?.counter?.minutesPerHandover ?? 0) }
}

export function scopedNotifications(ws: Workspace, role: Role, ownerId: string): Notification[] {
  return Object.values(ws.notifications)
    .filter(
      (item) =>
        item.role === role &&
        (role !== 'operator' || (item.shopId && ws.shops[item.shopId]?.ownerId === ownerId)),
    )
    // Reversing first keeps the latest on top when several share the same time.
    .reverse()
    .sort((a, b) => b.createdAt - a.createdAt)
}
