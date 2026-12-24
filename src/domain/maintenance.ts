import { reportersOf } from './reporters'
import { issueKind, reportPlaces, sameProblem } from './issues'
import { accepted, nextId, notify, rejected } from './mutations'
import { MINUTE } from './seed'
import { CUSTOMER_ID, isMine, subjectLabel } from './selectors'
import { recordMachine } from './simulation'
import type { Command, MaintenanceCase, PlaceId, Priority, Result, Workspace } from './types'

/** The most machines one report can cover. */
export const MAX_REPORTED = 5

export const isClosedCase = (item: MaintenanceCase) => item.status === 'closed'

/** Every open case about the same machine, or about the same place in the shop. */
export const openCasesAbout = (ws: Workspace, about: { shopId: string; machineId?: string; place?: PlaceId }) =>
  Object.values(ws.cases).filter(
    (item) =>
      !isClosedCase(item) &&
      item.shopId === about.shopId &&
      item.machineId === about.machineId &&
      item.place === about.place,
  )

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
    status: 'open',
    priority: urgent ? 'urgent' : (details.priority ?? 'normal'),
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
  openCasesAbout(ws, about).find((item) => sameProblem(item.category, category))

/** Adds to the case history and tells the customer when their report is part of it. */
export function record(
  ws: Workspace,
  item: MaintenanceCase,
  label: string,
  { news, publicNote, note }: { news: string; publicNote: string; note?: string },
) {
  item.timeline.push({ at: ws.now, label, note, publicNote })
  for (const report of Object.values(ws.reports)) {
    if (!isMine(report) || report.caseId !== item.id) continue
    notify(ws, {
      id: `report:${report.id}:${item.id}:${item.timeline.length}`,
      role: 'customer',
      shopId: item.shopId,
      category: 'maintenance',
      title: `${subjectLabel(ws, item)} report · ${news}`,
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
        // Once it is closed, the same words are a new report.
        !isClosedCase(ws.cases[item.caseId]) &&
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

/** Closes cases together, tells the people who reported them and puts the machine back in use. */
export function closeCases(
  ws: Workspace,
  cases: MaintenanceCase[],
  label: string,
  update: { news: string; publicNote: string },
) {
  for (const item of cases) {
    item.status = 'closed'
    item.closedAt = ws.now
    release(ws, item)
    record(ws, item, label, update)
    const machine = ws.machines[item.machineId ?? '']
    if (machine?.state === 'fault') recordMachine(ws, machine, 'ready', 'Back in service', ws.now)
  }
}

export function updateCase(
  ws: Workspace,
  command: Extract<Command, { type: 'close-reports' | 'take-out-of-service' }>,
  ownerId: string,
): Result {
  const item = ws.cases[command.caseId]
  if (!item || ws.shops[item.shopId]?.ownerId !== ownerId)
    return rejected('This report is outside your selected owner’s branches.')
  if (isClosedCase(item)) return rejected('This report is already closed.')
  if (command.type === 'close-reports') {
    closeCases(ws, openCasesAbout(ws, item), 'Closed', {
      news: 'Fixed',
      publicNote: 'The shop fixed the problem and closed your report.',
    })
    return accepted(item.id)
  }
  if (!item.machineId) return rejected('Only a machine can be taken out of service.')
  if (openCasesAbout(ws, item).some((entry) => entry.restrictedSince !== undefined))
    return rejected('This machine is already out of service.')
  item.restrictedSince = ws.now
  record(ws, item, 'Taken out of service', {
    news: 'Out of service',
    publicNote: 'The shop took this machine out of service until it is fixed.',
  })
  return accepted(item.id)
}
