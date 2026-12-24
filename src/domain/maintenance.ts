import { reportersOf } from './reporters'
import { issueKind, reportPlaces, sameProblem } from './issues'
import { accepted, nextId, notify, rejected } from './mutations'
import { MINUTE } from './seed'
import { caseStatusLabels, CUSTOMER_ID, isMine, subjectLabel } from './selectors'
import type { Command, MaintenanceCase, PlaceId, Priority, Result, Workspace } from './types'

/** The most machines one report can cover. */
export const MAX_REPORTED = 5

export const isClosedCase = (item: MaintenanceCase) =>
  ['resolved', 'duplicate', 'unconfirmed'].includes(item.status)

/** The first report or a machine event opens a case. Later reports of the same problem join it. */
export function createCase(
  ws: Workspace,
  about: { shopId: string; machineId?: string; place?: PlaceId },
  details: {
    category: string
    description: string
    source: MaintenanceCase['source']
    priority?: Priority
  },
) {
  const id = nextId('M', ws.cases)
  const urgent = issueKind(details.category) === 'danger'
  const item: MaintenanceCase = {
    id,
    shopId: about.shopId,
    ...(about.place ? { place: about.place } : { machineId: about.machineId }),
    ...details,
    status: details.source === 'Telemetry' ? 'progress' : 'pending',
    priority: urgent ? 'urgent' : (details.priority ?? 'normal'),
    assignee: '',
    createdAt: ws.now,
    downtimeMinutes: 0,
    restrictedSince: details.source === 'Telemetry' ? ws.now : undefined,
    timeline: [
      {
        at: ws.now,
        label: details.source === 'Telemetry' ? 'Reported by the machine' : 'Report received',
        publicNote:
          details.source === 'Telemetry'
            ? 'This machine has been taken out of service.'
            : 'The branch has received the report.',
      },
    ],
  }
  ws.cases[id] = item
  notify(ws, {
    id: `case:${id}:new`,
    role: 'operator',
    shopId: item.shopId,
    category: 'maintenance',
    title: urgent
      ? `Urgent report · ${subjectLabel(ws, item)}`
      : `${subjectLabel(ws, item)} · ${details.category}`,
    body: `${ws.shops[item.shopId].name} · ${id}`,
    href: `/operator/maintenance/${id}`,
  })
  return item
}

/** The open case a new report belongs to. */
export const openCaseFor = (
  ws: Workspace,
  about: { shopId: string; machineId?: string; place?: PlaceId },
  category: string,
) =>
  Object.values(ws.cases).find(
    (item) =>
      !isClosedCase(item) &&
      item.shopId === about.shopId &&
      item.machineId === about.machineId &&
      item.place === about.place &&
      sameProblem(item.category, category),
  )

/** Adds to the case history and tells the customer when their report is part of it. */
export function record(ws: Workspace, item: MaintenanceCase, label: string, publicNote: string, note?: string) {
  item.timeline.push({ at: ws.now, label, note, publicNote })
  for (const report of Object.values(ws.reports)) {
    if (!isMine(report) || (report.caseId !== item.id && ws.cases[report.caseId]?.linkedCaseId !== item.id)) continue
    notify(ws, {
      id: `report:${report.id}:${item.id}:${item.timeline.length}`,
      role: 'customer',
      shopId: item.shopId,
      category: 'maintenance',
      title: `${subjectLabel(ws, item)} report · ${caseStatusLabels[item.status]}`,
      body: publicNote,
      href: `/customer/reports/${report.id}`,
    })
  }
}

/** Lets customers use the machine again and counts the time it was out of service. */
export function release(ws: Workspace, item: MaintenanceCase) {
  if (item.restrictedSince === undefined) return
  item.downtimeMinutes += Math.max(0, (ws.now - item.restrictedSince) / MINUTE)
  delete item.restrictedSince
}

export function addCase(
  ws: Workspace,
  command: Extract<Command, { type: 'create-case' }>,
  ownerId: string,
): Result {
  const machine = ws.machines[command.machineId]
  if (!machine) return rejected('Select a machine to continue.')
  if (ws.shops[machine.shopId].ownerId !== ownerId)
    return rejected('Choose a machine from one of your branches.')
  const category = command.category.trim()
  const description = command.description.trim()
  if (!category || description.length < 4 || description.length > 1000)
    return rejected('Choose the issue and describe it in 4 to 1,000 characters.')
  const about = { shopId: machine.shopId, machineId: machine.id }
  return accepted(createCase(ws, about, { category, description, source: 'Operator', priority: command.priority }).id)
}

export function addReport(
  ws: Workspace,
  command: Extract<Command, { type: 'submit-report' }>,
  reporter = { id: CUSTOMER_ID, name: ws.preferences.displayName },
): Result {
  const shop = ws.shops[command.shopId]
  if (!shop) return rejected('Choose the laundromat.')
  const machineIds = [...new Set(command.machineIds)]
  if (command.place ? machineIds.length || !reportPlaces[command.place] : !machineIds.length)
    return rejected('Choose what the report is about.')
  if (machineIds.length > MAX_REPORTED) return rejected(`Report up to ${MAX_REPORTED} machines at a time.`)
  if (machineIds.some((id) => ws.machines[id]?.shopId !== shop.id))
    return rejected('Choose machines from this shop.')
  const category = command.category.trim()
  const description = command.description.trim()
  if (!category || description.length < 4 || description.length > 1000)
    return rejected('Choose the issue and describe it in 4 to 1,000 characters.')
  if (
    command.photo &&
    (command.photo.length > 260_000 ||
      !/^data:image\/(png|jpe?g|webp);base64,[\w+/=]+$/i.test(command.photo))
  )
    return rejected('Choose a smaller JPG, PNG or WebP attachment.')

  const ids = (command.place ? [undefined] : machineIds).map((machineId) => {
    const about = { shopId: shop.id, machineId, place: command.place }
    const twice = Object.values(ws.reports).find(
      (item) =>
        item.shopId === shop.id &&
        item.machineId === machineId &&
        item.place === command.place &&
        item.reporterId === reporter.id &&
        item.category === category &&
        item.description === description &&
        ws.now - item.createdAt < 2 * MINUTE,
    )
    if (twice) return twice.id
    const open = openCaseFor(ws, about, category)
    const item = open ?? createCase(ws, about, { category, description, source: 'Customer' })
    const before = open ? reportersOf(ws, open).length : 0
    const id = nextId('R', ws.reports)
    ws.reports[id] = {
      id,
      caseId: item.id,
      ...(command.place ? { place: command.place } : { machineId }),
      shopId: shop.id,
      category,
      description,
      photo: command.photo,
      createdAt: ws.now,
      reporterId: reporter.id,
      reporterName: reporter.name,
    }
    const people = reportersOf(ws, item).length
    if (open && people > before) moreReporters(ws, open, people)
    return id
  })
  return { ok: true, id: ids[0], ids }
}

/** A problem that several people see should not wait behind one that one person sees. */
function moreReporters(ws: Workspace, item: MaintenanceCase, people: number) {
  if (people >= 3 && item.priority === 'normal') {
    item.priority = 'high'
    item.timeline.push({ at: ws.now, label: `Priority raised · ${people} people reported it` })
  }
  if (people > 1)
    notify(ws, {
      id: `case:${item.id}:people:${people}`,
      role: 'operator',
      shopId: item.shopId,
      category: 'maintenance',
      title: `${subjectLabel(ws, item)} · ${people} people reported this`,
      body: `${item.category} · ${ws.shops[item.shopId].name}`,
      href: `/operator/maintenance/${item.id}`,
    })
}

export function updateCase(
  ws: Workspace,
  command: Extract<Command, { type: 'case-action' }>,
  ownerId: string,
): Result {
  const item = ws.cases[command.caseId]
  if (!item || ws.shops[item.shopId]?.ownerId !== ownerId)
    return rejected('This case is outside your selected owner’s branches.')
  if (isClosedCase(item)) return rejected('This case has already been closed.')
  const note = command.note?.trim()
  if (note && note.length > 1200) return rejected('Keep your note under 1,200 characters.')
  let label: string
  let publicNote: string
  switch (command.action) {
    case 'investigate':
      if (item.status !== 'pending') return rejected('Staff are already working on this case.')
      item.status = 'investigating'
      label = 'Investigation started'
      publicNote = 'Staff are looking into it.'
      break
    case 'confirm':
      if (item.status !== 'investigating')
        return rejected('Start an investigation before assigning a repair.')
      item.status = 'progress'
      item.assignee = command.assignee?.trim() || 'Technical team'
      item.priority = command.priority ?? item.priority
      label = 'Repair assigned'
      publicNote = 'Staff are arranging a repair.'
      break
    case 'restrict':
      if (!note) return rejected('Record why you are placing the machine out of service.')
      if (!item.machineId) return rejected('Only a machine can be taken out of service.')
      if (item.restrictedSince !== undefined) return rejected('This case already restricts the machine.')
      item.restrictedSince = ws.now
      label = 'Maintenance restriction applied'
      publicNote = 'The branch has marked this machine out of service.'
      break
    case 'repair':
      if (item.status !== 'progress' || !note)
        return rejected('Add repair notes before sending this case for verification.')
      item.status = 'verification'
      label = 'Repair recorded'
      publicNote = 'The repair is done. Staff are testing it.'
      break
    case 'pass':
    case 'fail':
      if (item.status !== 'verification' || !note)
        return rejected('Record the verification results first.')
      if (command.action === 'fail') {
        item.status = 'progress'
        label = 'Verification failed'
        publicNote = 'Staff found that it needs further work.'
      } else {
        item.status = 'resolved'
        item.closedAt = ws.now
        release(ws, item)
        label = 'Verification passed · resolved'
        publicNote = 'Staff verified the repair and resolved this case.'
      }
      break
    case 'unconfirmed':
    case 'duplicate': {
      if (item.status !== 'investigating' || !note)
        return rejected('Start an investigation and add a reason before closing this case.')
      if (item.restrictedSince !== undefined)
        return rejected('Verify the machine before closing a case with a maintenance restriction.')
      if (command.action === 'duplicate') {
        const linked = ws.cases[command.linkedCaseId ?? '']
        if (
          !linked ||
          linked.id === item.id ||
          linked.shopId !== item.shopId ||
          linked.machineId !== item.machineId ||
          linked.place !== item.place ||
          linked.status === 'duplicate'
        )
          return rejected('Select another case about the same thing.')
        item.linkedCaseId = linked.id
        item.status = 'duplicate'
        label = 'Linked duplicate'
        publicNote = `Staff linked this report to case ${linked.id} about the same problem.`
      } else {
        item.status = 'unconfirmed'
        label = 'Closed without repair'
        publicNote = 'Staff checked and no repair was needed.'
      }
      item.closedAt = ws.now
      break
    }
  }
  record(ws, item, label, publicNote, note)
  return accepted(item.id)
}
