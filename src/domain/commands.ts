import { addReport, updateCase } from './maintenance'
import { accepted, nextId, rejected } from './mutations'
import {
  advanceOrder,
  cancelOwnTicket,
  enqueue,
  updateQueue,
  validHours,
  validateCounter,
} from './queue'
import { MINUTE, weekly } from './seed'
import { currentCycle, machineState, scopedNotifications } from './selectors'
import { moveClock, setDemoTime, setIntegration, simulateMachine } from './simulation'
import type { Command, MachineType, Result, Workspace } from './types'

function toggle(list: string[], id: string) {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
}

function track(
  ws: Workspace,
  command: Extract<Command, { type: 'track-cycle' | 'set-reminder' }>,
): Result {
  const machine = ws.machines[command.machineId]
  if (!machine) return rejected('Select a machine to track.')
  const id = nextId('T', ws.tracking)
  if (command.type === 'set-reminder') {
    if (!Number.isInteger(command.minutes) || command.minutes < 1 || command.minutes > 180)
      return rejected('Enter a reminder from 1 to 180 minutes.')
    if (
      Object.values(ws.tracking).some(
        (item) =>
          item.machineId === machine.id &&
          item.kind === 'reminder' &&
          item.completedAt === undefined &&
          item.stoppedAt === undefined,
      )
    )
      return rejected('This machine already has an active reminder in My Laundry.')
    ws.tracking[id] = {
      id,
      machineId: machine.id,
      kind: 'reminder',
      startedAt: ws.now,
      endsAt: ws.now + command.minutes * MINUTE,
      alerts: true,
    }
    return accepted(id)
  }
  const cycle = currentCycle(ws, machine)
  if (!machine.supportsSession || !cycle || machineState(ws, machine) !== 'in-use')
    return rejected(
      'Verified tracking requires a running cycle from a supported feed. You can set an estimated reminder.',
    )
  if (command.code.trim().toUpperCase() !== cycle.code)
    return rejected('That code doesn’t match the current cycle. Check the code on your demo receipt.')
  const earlier = Object.values(ws.tracking).find(
    (item) => item.cycleId === cycle.id && item.stoppedAt === undefined,
  )
  if (earlier) return accepted(earlier.id)
  ws.tracking[id] = {
    id,
    machineId: machine.id,
    kind: 'verified',
    cycleId: cycle.id,
    startedAt: cycle.startedAt,
    endsAt: cycle.endsAt,
    alerts: true,
  }
  return accepted(id)
}

function onboard(ws: Workspace, command: Extract<Command, { type: 'onboard-shop' }>): Result {
  const { ownerId, area, integration, machines } = command
  const name = command.name.trim()
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!id || !ws.owners[ownerId] || !area.trim() || name.length > 70)
    return rejected('Provide a shop name, owner and area.')
  if (ws.shops[id]) return rejected('A shop with that name is already registered.')
  if (
    !['Vendor API', 'QR controller', 'IoT retrofit'].includes(integration) ||
    machines.length < 1 ||
    machines.length > 20 ||
    machines.some(
      (machine) =>
        !['washer', 'dryer'].includes(machine.type) ||
        !Number.isFinite(machine.capacityKg) ||
        machine.capacityKg < 1 ||
        machine.capacityKg > 50 ||
        !Number.isFinite(machine.price) ||
        machine.price < 0 ||
        machine.price > 100,
    )
  )
    return rejected('Register 1 to 20 valid machine mappings before activating.')
  ws.shops[id] = {
    id,
    name,
    ownerId,
    area: area.trim(),
    location: `${area.trim()}, Bandar Sunway`,
    distanceKm: 2.2,
    x: 46,
    y: 41,
    hours: weekly('00:00', '24:00'),
    amenities: [],
    payments: ['Coins'],
  }
  ws.integrations[id] = { shopId: id, kind: integration, connected: true, lastSeen: ws.now }
  const typeSerials: Record<MachineType, number> = { washer: 0, dryer: 0 }
  for (const input of machines) {
    const serial = String(++typeSerials[input.type]).padStart(2, '0')
    const machineId = `${id}-${input.type[0]}${serial}`
    ws.machines[machineId] = {
      ...input,
      id: machineId,
      shopId: id,
      label: `${input.type === 'washer' ? 'Washer' : 'Dryer'} ${serial}`,
      state: 'ready',
      updatedAt: ws.now,
      supportsTimer: integration !== 'IoT retrofit',
      supportsReadiness: integration !== 'IoT retrofit',
      supportsSession: integration !== 'IoT retrofit',
    }
    if (integration === 'IoT retrofit') ws.machines[machineId].state = 'unconfirmed'
  }
  return accepted(id)
}

function mutate(ws: Workspace, command: Command, ownerId: string): Result {
  switch (command.type) {
    case 'toggle-favourite':
    case 'toggle-comparison': {
      if (!ws.shops[command.shopId]) return rejected('This shop is no longer listed.')
      if (command.type === 'toggle-favourite') ws.favourites = toggle(ws.favourites, command.shopId)
      else {
        if (ws.comparison.length >= 3 && !ws.comparison.includes(command.shopId))
          return rejected('Compare up to three laundromats. Remove one to add another.')
        ws.comparison = toggle(ws.comparison, command.shopId)
      }
      return accepted(command.shopId)
    }
    case 'clear-comparison':
      ws.comparison = []
      return accepted()
    case 'toggle-follow':
      if (!ws.machines[command.machineId]) return rejected('This machine is no longer listed.')
      ws.follows = toggle(ws.follows, command.machineId)
      return accepted(command.machineId)
    case 'track-cycle':
    case 'set-reminder':
      return track(ws, command)
    case 'tracking-alerts':
    case 'stop-tracking': {
      const item = ws.tracking[command.id]
      if (!item || item.stoppedAt !== undefined || item.completedAt !== undefined)
        return rejected('This tracking entry is no longer active.')
      if (command.type === 'tracking-alerts') item.alerts = command.enabled
      else item.stoppedAt = ws.now
      return accepted(item.id)
    }
    case 'submit-report':
    case 'create-case':
      return addReport(ws, command, ownerId)
    case 'case-action':
      return updateCase(ws, command, ownerId)
    case 'join-queue':
    case 'add-queue-guest':
      return enqueue(ws, command)
    case 'cancel-own-ticket':
      return cancelOwnTicket(ws, command.id)
    case 'queue-action':
      return updateQueue(ws, command, ownerId)
    case 'advance-order':
      return advanceOrder(ws, command.orderId, ownerId)
    case 'set-counter-intake':
    case 'save-counter': {
      const shop = ws.shops[command.shopId]
      if (shop?.ownerId !== ownerId || !shop.counter)
        return rejected('This counter is outside your selected owner’s branches.')
      if (command.type === 'set-counter-intake') shop.counter.accepting = command.accepting
      else {
        if (!validateCounter(command.counter))
          return rejected(
            'Check that opening times precede closing times and that wait and capacity values are valid.',
          )
        shop.counter = command.counter
      }
      return accepted(shop.id)
    }
    case 'save-shop': {
      const shop = ws.shops[command.shopId]
      if (shop?.ownerId !== ownerId) return rejected('This branch belongs to another owner.')
      const { name, location, payments, hours } = command.updates
      if (
        !name.trim() ||
        name.length > 70 ||
        !location.trim() ||
        location.length > 120 ||
        !payments.length ||
        !validHours(hours, true)
      )
        return rejected('Enter a shop name, location, hours and payment methods.')
      ws.shops[shop.id] = {
        ...shop,
        name: name.trim(),
        location: location.trim(),
        payments: [...new Set(payments)],
        hours,
      }
      return accepted(shop.id)
    }
    case 'save-preferences': {
      const name = command.preferences.displayName.trim()
      if (!name || name.length > 35)
        return rejected('Use a fictional display name from 1 to 35 characters.')
      ws.preferences = { ...command.preferences, displayName: name }
      return accepted()
    }
    case 'read-notification':
    case 'read-all': {
      for (const item of scopedNotifications(ws, command.role, ownerId)) {
        if (command.type === 'read-all' || item.id === command.id) item.read = true
      }
      return accepted()
    }
    case 'advance-time':
      if (!Number.isFinite(command.minutes) || command.minutes <= 0 || command.minutes > 1440)
        return rejected('Advance by up to 1,440 minutes at a time.')
      moveClock(ws, ws.now + command.minutes * MINUTE)
      return accepted()
    case 'set-clock-mode':
      ws.clockMode = command.mode
      return accepted()
    case 'set-demo-time':
      setDemoTime(ws, command.preset)
      return accepted()
    case 'set-integration':
      return setIntegration(ws, command.shopId, command.connected)
    case 'acknowledge-incident': {
      const incident = ws.incidents[command.id]
      if (!incident || incident.resolvedAt !== undefined)
        return rejected('Choose an open integration incident.')
      incident.acknowledgedAt ??= ws.now
      return accepted(incident.id)
    }
    case 'simulate-machine':
      return simulateMachine(ws, command)
    case 'onboard-shop':
      return onboard(ws, command)
  }
}

export function applyCommand(workspace: Workspace, command: Command, ownerId: string) {
  const draft = structuredClone(workspace)
  const result = mutate(draft, command, ownerId)
  return { workspace: result.ok ? draft : workspace, result }
}
