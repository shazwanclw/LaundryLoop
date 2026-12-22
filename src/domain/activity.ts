import { CUSTOMER_ID, isActiveTicket } from './selectors'
import type { FaultReport, Workspace } from './types'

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

/** Everything the customer has in progress, shared by Home, the navigation badge and My Laundry. */
export function customerActivity(ws: Workspace) {
  const sessions = Object.values(ws.tracking).sort((a, b) => b.startedAt - a.startedAt)
  const running = sessions.filter((item) => item.completedAt === undefined && item.stoppedAt === undefined)
  const finished = sessions.filter(
    (item) => item.completedAt !== undefined && ws.now - item.completedAt < RECENT_FINISH_MS,
  )
  const ticket = Object.values(ws.tickets).find(
    (item) => item.customerId === CUSTOMER_ID && isActiveTicket(item),
  )
  const openReports = Object.values(ws.reports)
    .filter((report) => !closedReport(ws, report))
    .sort((a, b) => b.createdAt - a.createdAt)
  return {
    running,
    finished,
    ticket,
    openReports,
    count: running.length + finished.length + (ticket ? 1 : 0) + openReports.length,
  }
}
