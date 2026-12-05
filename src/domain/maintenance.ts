import { accepted, nextId, notify, rejected } from './mutations'
import { MINUTE } from './seed'
import { caseStatusLabels } from './selectors'
import type { Command, MaintenanceCase, Machine, Priority, Result, Workspace } from './types'

export const isClosedCase = (item: MaintenanceCase) =>
  ['resolved', 'duplicate', 'unconfirmed'].includes(item.status)

export function createCase(
  ws: Workspace,
  machine: Machine,
  details: {
    category: string
    description: string
    source: MaintenanceCase['source']
    priority?: Priority
  },
) {
  const id = nextId('M', ws.cases)
  const urgent = /hazard|smoke|electrical/i.test(details.category)
  const item: MaintenanceCase = {
    id,
    machineId: machine.id,
    shopId: machine.shopId,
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
        label: details.source === 'Telemetry' ? 'Fault verified' : 'Report received',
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
    title: urgent ? `Urgent fault report · ${machine.label}` : `${machine.label} · ${details.category}`,
    body: `${ws.shops[machine.shopId].name} · ${id}`,
    href: `/operator/maintenance/${id}`,
  })
  return item
}

export function addReport(
  ws: Workspace,
  command: Extract<Command, { type: 'submit-report' | 'create-case' }>,
  ownerId: string,
): Result {
  const machine = ws.machines[command.machineId]
  if (!machine) return rejected('Select a machine to continue.')
  if (command.type === 'create-case' && ws.shops[machine.shopId].ownerId !== ownerId)
    return rejected('Choose a machine from one of your branches.')
  const category = command.category.trim()
  const description = command.description.trim()
  if (!category || description.length < 4 || description.length > 1000)
    return rejected('Choose a category and describe the issue in 4 to 1,000 characters.')
  if (command.type === 'create-case')
    return accepted(
      createCase(ws, machine, { category, description, source: 'Operator', priority: command.priority })
        .id,
    )
  if (
    command.photo &&
    (command.photo.length > 260_000 ||
      !/^data:image\/(png|jpe?g|webp);base64,[\w+/=]+$/i.test(command.photo))
  )
    return rejected('Choose a smaller JPG, PNG or WebP attachment.')
  const earlier = Object.values(ws.reports).find(
    (item) =>
      item.machineId === machine.id &&
      item.category === category &&
      item.description === description &&
      ws.now - item.createdAt < 2 * MINUTE,
  )
  if (earlier) return accepted(earlier.id)
  const item = createCase(ws, machine, { category, description, source: 'Customer' })
  const id = nextId('R', ws.reports)
  ws.reports[id] = {
    id,
    caseId: item.id,
    machineId: machine.id,
    shopId: machine.shopId,
    category,
    description,
    photo: command.photo,
    createdAt: ws.now,
  }
  return accepted(id)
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
      if (item.status !== 'pending') return rejected('This case is already being reviewed.')
      item.status = 'investigating'
      label = 'Investigation started'
      publicNote = 'Staff are reviewing this report.'
      break
    case 'confirm':
      if (item.status !== 'investigating')
        return rejected('Start an investigation before confirming a fault.')
      item.status = 'progress'
      item.assignee = command.assignee?.trim() || 'Technical team'
      item.priority = command.priority ?? item.priority
      label = 'Fault confirmed'
      publicNote = 'Staff confirmed the issue and are arranging a repair.'
      break
    case 'restrict':
      if (!note) return rejected('Record why you are placing the machine out of service.')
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
      publicNote = 'Repair work is recorded. Staff are checking the machine.'
      break
    case 'pass':
    case 'fail':
      if (item.status !== 'verification' || !note)
        return rejected('Record the verification results first.')
      if (command.action === 'fail') {
        item.status = 'progress'
        label = 'Verification failed'
        publicNote = 'Staff found that the machine needs further work.'
      } else {
        item.status = 'resolved'
        item.closedAt = ws.now
        if (item.restrictedSince !== undefined) {
          item.downtimeMinutes += Math.max(0, (ws.now - item.restrictedSince) / MINUTE)
          delete item.restrictedSince
        }
        label = 'Verification passed · resolved'
        publicNote = 'Staff verified the repair and resolved this case.'
      }
      break
    case 'unconfirmed':
    case 'duplicate': {
      if (item.status !== 'investigating' || !note)
        return rejected('Review the case and add a reason before closing it.')
      if (item.restrictedSince !== undefined)
        return rejected('Verify the machine before closing a case with a maintenance restriction.')
      if (command.action === 'duplicate') {
        const linked = ws.cases[command.linkedCaseId ?? '']
        if (
          !linked ||
          linked.id === item.id ||
          linked.machineId !== item.machineId ||
          linked.status === 'duplicate'
        )
          return rejected('Select another case for the same machine.')
        item.linkedCaseId = linked.id
        item.status = 'duplicate'
        label = 'Linked duplicate'
        publicNote = `Staff linked this report to case ${linked.id} for the same machine.`
      } else {
        item.status = 'unconfirmed'
        label = 'Closed without confirmation'
        publicNote = 'Staff checked the machine and could not reproduce the reported issue.'
      }
      item.closedAt = ws.now
      break
    }
  }
  item.timeline.push({ at: ws.now, label, note, publicNote })
  const related = Object.values(ws.reports).filter(
    (report) => report.caseId === item.id || ws.cases[report.caseId]?.linkedCaseId === item.id,
  )
  for (const report of related) {
    notify(ws, {
      id: `report:${report.id}:${item.id}:${item.timeline.length}`,
      role: 'customer',
      shopId: item.shopId,
      category: 'maintenance',
      title: `${report.id} · ${caseStatusLabels[item.status]}`,
      body: publicNote,
      href: `/customer/reports/${report.id}`,
    })
  }
  return accepted(item.id)
}
