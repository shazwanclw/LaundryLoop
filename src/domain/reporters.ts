import { issueKind, type IssueKind } from './issues'
import { CUSTOMER_ID, subjectLabel } from './selectors'
import type { FaultReport, MaintenanceCase, Workspace } from './types'

/** Every report about a case, newest first, including reports from cases staff linked to it. */
export const reportsOf = (ws: Workspace, item: MaintenanceCase) =>
  Object.values(ws.reports)
    .filter((report) => report.caseId === item.id || ws.cases[report.caseId]?.linkedCaseId === item.id)
    .sort((a, b) => b.createdAt - a.createdAt)

const reporterOf = (report: FaultReport) => report.reporterId ?? CUSTOMER_ID

/** The different people behind a case. Someone who reports twice still counts once. */
export function reportersOf(ws: Workspace, item: MaintenanceCase) {
  const people = new Map<string, FaultReport[]>()
  for (const report of reportsOf(ws, item)) {
    const id = reporterOf(report)
    people.set(id, [...(people.get(id) ?? []), report])
  }
  return [...people].map(([id, reports]) => ({ id, name: reports[0].reporterName ?? 'Customer', reports }))
}

export interface AttentionRow {
  key: string
  machineId?: string
  label: string
  shopId: string
  cases: MaintenanceCase[]
  /** Different people, however many problems each of them reported. */
  people: number
  parts: { kind: IssueKind; people: number }[]
  /** When the newest report came in. */
  lastAt: number
}

/** Machines and places with open customer reports, most people first. */
export function attentionRows(ws: Workspace, cases: MaintenanceCase[]): AttentionRow[] {
  const groups = new Map<string, MaintenanceCase[]>()
  for (const item of cases) {
    if (['resolved', 'duplicate', 'unconfirmed'].includes(item.status)) continue
    const key = item.machineId ?? `${item.shopId}:${item.place}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups]
    .map(([key, items]): AttentionRow => {
      const kinds = new Map<IssueKind, Set<string>>()
      const people = new Set<string>()
      let lastAt = 0
      for (const item of items) {
        const kind = issueKind(item.category)
        for (const report of reportsOf(ws, item)) {
          people.add(reporterOf(report))
          kinds.set(kind, (kinds.get(kind) ?? new Set()).add(reporterOf(report)))
          lastAt = Math.max(lastAt, report.createdAt)
        }
      }
      return {
        key,
        machineId: items[0].machineId,
        label: subjectLabel(ws, items[0]),
        shopId: items[0].shopId,
        cases: items,
        people: people.size,
        parts: [...kinds]
          .map(([kind, ids]) => ({ kind, people: ids.size }))
          .sort((a, b) => b.people - a.people),
        lastAt,
      }
    })
    .filter((row) => row.people > 0)
    .sort((a, b) => b.people - a.people || b.lastAt - a.lastAt)
}
