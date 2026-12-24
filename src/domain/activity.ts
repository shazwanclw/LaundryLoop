import { currentCycle, CUSTOMER_ID, isActiveTicket, machineState } from './selectors'
import type { FaultReport, Machine, Tracking, Workspace } from './types'

const RECENT_FINISH_MS = 30 * 60_000

/** Follows duplicate links so a report shows the case that is actually being worked on. */
export function linkedReportCase(ws: Workspace, report: FaultReport) {
  const linked = ws.cases[report.caseId]
  const visited = new Set<string>()
  let current = linked
  while (current?.status === 'duplicate' && current.linkedCaseId && !visited.has(current.id)) {
    visited.add(current.id)
    const next = ws.cases[current.linkedCaseId]
    if (!next || visited.has(next.id)) break
    current = next
  }
  return { original: linked, current }
}

const closedReport = (ws: Workspace, report: FaultReport) => {
  const status = linkedReportCase(ws, report).current?.status
  return status === 'resolved' || status === 'unconfirmed'
}

/** Whether an item still belongs on the active list. Finished laundry stays while it is recent or still has an alert set. */
export const onList = (ws: Workspace, item: Tracking) =>
  item.stoppedAt === undefined &&
  (item.completedAt === undefined ||
    ws.now - item.completedAt < RECENT_FINISH_MS ||
    item.remindAt !== undefined ||
    (ws.follows.includes(item.machineId) && item.cycleId === ws.machines[item.machineId].cycleId))

/** The customer's current item for a machine. A finished item no longer counts once the machine is used again. */
export const laundryOf = (ws: Workspace, machine: Machine) =>
  Object.values(ws.tracking).find(
    (item) =>
      item.machineId === machine.id &&
      item.kind === 'verified' &&
      onList(ws, item) &&
      (item.completedAt === undefined || item.cycleId === machine.cycleId),
  )

/** The running timer to show for an item, when the machine shares one. */
export function laundryTimer(ws: Workspace, item: Tracking) {
  if (item.completedAt !== undefined) return undefined
  if (item.kind === 'reminder') return { startedAt: item.startedAt, endsAt: item.endsAt }
  const machine = ws.machines[item.machineId]
  const cycle = currentCycle(ws, machine)
  return machine.supportsTimer && cycle?.id === item.cycleId && machineState(ws, machine) === 'in-use' ? cycle : undefined
}

/** Everything the customer has in progress, shared by Home, the navigation badge and My Laundry. */
export function customerActivity(ws: Workspace) {
  // Ids count up, so the machine added last comes first.
  const sessions = Object.values(ws.tracking).sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }))
  const listed = sessions.filter((item) => onList(ws, item))
  const running = listed.filter((item) => item.completedAt === undefined)
  const finished = listed.filter((item) => item.completedAt !== undefined)
  const ticket = Object.values(ws.tickets).find(
    (item) => item.customerId === CUSTOMER_ID && isActiveTicket(item),
  )
  const openReports = Object.values(ws.reports)
    .filter((report) => !closedReport(ws, report))
    .sort((a, b) => b.createdAt - a.createdAt)
  return {
    running,
    finished,
    past: sessions.filter((item) => !onList(ws, item)),
    ticket,
    openReports,
    count: running.length + finished.length + (ticket ? 1 : 0) + openReports.length,
  }
}
