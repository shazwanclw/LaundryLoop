import type { MaintenanceCase, Workspace } from './types'

/** A case from when repairs were tracked step by step, with a technician. */
type OlderCase = Omit<MaintenanceCase, 'status'> & { status: string; assignee?: string; linkedCaseId?: string }

const FIXED = 'The shop fixed the problem and closed your report.'
const CLOSED = 'The shop checked it and closed your report.'

/** Steps that still mean something, under their current names. The other repair steps are dropped. */
const steps: Record<string, { label: string; publicNote?: string; keepNote?: boolean }> = {
  Received: { label: 'Received' },
  'Report received': { label: 'Report received' },
  'Fault verified': { label: 'Reported by the machine' },
  'Reported by the machine': { label: 'Reported by the machine' },
  'Maintenance restriction applied': { label: 'Taken out of service' },
  'Verification passed · resolved': { label: 'Closed', publicNote: FIXED },
  'Closed without confirmation': { label: 'Closed', publicNote: CLOSED },
  'Closed without repair': { label: 'Closed', publicNote: CLOSED },
}
for (const label of ['Problem found in machine check', 'Repair needed after machine check'])
  steps[label] = {
    label: 'Problem found at the machine check',
    publicNote: 'Staff checked the machine at the shop and will get it fixed.',
    keepNote: true,
  }
for (const label of ['Working in machine check', 'Working at the machine check'])
  steps[label] = { label: 'Working at the machine check' }

/** The case that a linked duplicate ended up in. */
function finalCase(cases: Record<string, OlderCase>, id: string) {
  const seen = new Set<string>()
  while (cases[id]?.status === 'duplicate' && cases[cases[id].linkedCaseId ?? ''] && !seen.has(id)) {
    seen.add(id)
    id = cases[id].linkedCaseId!
  }
  return id
}

/** Turns the older repair steps into open and closed. Newer saves are left as they are. */
export function simplifyCases(ws: Workspace) {
  const cases = ws.cases as unknown as Record<string, OlderCase>
  const older = Object.values(cases).filter((item) => 'assignee' in item || !['open', 'closed'].includes(item.status))
  if (!older.length) return
  for (const report of Object.values(ws.reports)) report.caseId = finalCase(cases, report.caseId)
  for (const item of older) {
    item.timeline = item.timeline.flatMap(({ note, ...event }) => {
      if (event.label.startsWith('Priority raised')) return [event]
      const step = steps[event.label]
      if (!step) return []
      return [
        {
          ...event,
          label: step.label,
          ...(step.publicNote && { publicNote: step.publicNote }),
          ...(step.keepNote && note && { note }),
        },
      ]
    })
    delete item.assignee
    delete item.linkedCaseId
    item.status = ['resolved', 'unconfirmed', 'duplicate', 'closed'].includes(item.status) ? 'closed' : 'open'
  }
  for (const item of Object.values(ws.notifications)) {
    if (item.role !== 'customer' || item.category !== 'maintenance') continue
    const [subject, status] = item.title.split(' report · ')
    if (/^(Resolved|Fixed)$/.test(status)) Object.assign(item, { title: `${subject} report · Fixed`, body: FIXED })
    else if (/^(No problem found|Closed|Linked to existing case)$/.test(status))
      Object.assign(item, { title: `${subject} report · Closed`, body: CLOSED })
    else if (status)
      Object.assign(item, { title: `${subject} report · Open`, body: 'The shop is working on it.' })
  }
}
