import { submitCheck } from './checks'
import { addCase, addReport, updateCase } from './maintenance'
import { alertSettings, laundryOf, onList, reminderChoices } from './activity'
import { accepted, nextId, notify, rejected } from './mutations'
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
import { clockSpeeds, moveClock, setDemoTime, setIntegration, simulateMachine } from './simulation'
import type { Command, MachineType, Result, Workspace } from './types'

function toggle(list: string[], id: string) {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
}

/** Puts any machine on the customer's list, whatever its status and whoever is using it. */
function addLaundry(ws: Workspace, machineId: string): Result {
  const machine = ws.machines[machineId]
  if (!machine) return rejected('This machine is no longer listed.')
  const listed = laundryOf(ws, machine)
  if (listed) return accepted(listed.id)
  const cycle = machine.state === 'running' || machine.state === 'completed' ? currentCycle(ws, machine) : undefined
  const id = nextId('T', ws.tracking)
  ws.tracking[id] = {
    id,
    machineId,
    kind: 'verified',
    startedAt: cycle?.startedAt ?? ws.now,
    endsAt: cycle?.endsAt ?? ws.now,
    alerts: true,
  }
  if (cycle) ws.tracking[id].cycleId = cycle.id
  if (machine.state === 'completed') ws.tracking[id].completedAt = ws.now
  return accepted(id)
}

function setLaundryAlerts(ws: Workspace, command: Extract<Command, { type: 'laundry-alerts' }>): Result {
  const item = ws.tracking[command.id]
  const { alerts, remindIn } = command
  if (!item || !onList(ws, item)) return rejected('This machine is no longer in My Laundry.')
  if (remindIn != null && (!Number.isInteger(remindIn) || remindIn < 1 || remindIn > 180))
    return rejected('Enter a reminder from 1 to 180 minutes.')
  if (alerts !== undefined) item.alerts = alerts
  if (remindIn === null) delete item.remindAt
  else if (remindIn !== undefined) item.remindAt = ws.now + remindIn * MINUTE
  return accepted(item.id)
}

function saveAlertSettings(
  ws: Workspace,
  { settings, laundryId }: Extract<Command, { type: 'save-alert-settings' }>,
): Result {
  const { push, sound } = settings
  const reminders = reminderChoices.filter((minutes) => settings.reminders.includes(minutes))
  if (reminders.length !== new Set(settings.reminders).size)
    return rejected('Choose from 20, 15, 10 or 5 minutes before the end.')
  if (laundryId !== undefined) {
    const item = ws.tracking[laundryId]
    if (!item || !onList(ws, item)) return rejected('This machine is no longer in My Laundry.')
    Object.assign(item, { reminders, push, sound })
    return accepted(item.id)
  }
  // Laundry already on the list keeps what it had. The new choices are for laundry added later.
  for (const item of Object.values(ws.tracking)) if (onList(ws, item)) Object.assign(item, alertSettings(ws, item))
  Object.assign(ws.preferences, { reminders, push, sound })
  return accepted()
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
    case 'add-laundry':
      return addLaundry(ws, command.machineId)
    case 'laundry-alerts':
      return setLaundryAlerts(ws, command)
    case 'stop-tracking': {
      const item = ws.tracking[command.id]
      if (!item || !onList(ws, item)) return rejected('This machine is no longer in My Laundry.')
      item.stoppedAt = ws.now
      delete item.remindAt
      ws.follows = ws.follows.filter((id) => id !== item.machineId)
      return accepted(item.id)
    }
    case 'submit-report':
      return addReport(ws, command)
    case 'create-case':
      return addCase(ws, command, ownerId)
    case 'submit-check':
      return submitCheck(ws, command, ownerId)
    case 'close-reports':
    case 'take-out-of-service':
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
        return rejected('Use a display name from 1 to 35 characters.')
      ws.preferences = { ...command.preferences, displayName: name }
      return accepted()
    }
    case 'save-alert-settings':
      return saveAlertSettings(ws, command)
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
    case 'set-clock-speed':
      if (!clockSpeeds.includes(command.speed)) return rejected('Choose one of the listed speeds.')
      ws.clockSpeed = command.speed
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

/** Tells the customer, once, when a machine they asked about becomes free for any reason. */
function announceFree(before: Workspace, ws: Workspace) {
  for (const id of ws.follows) {
    const machine = ws.machines[id]
    const { push, sound } = alertSettings(ws, laundryOf(ws, machine))
    if (machineState(ws, machine) !== 'available' || machineState(before, before.machines[id]) === 'available') continue
    notify(ws, {
      id: `available:${id}:${ws.now}`,
      role: 'customer',
      category: 'availability',
      shopId: machine.shopId,
      title: `${machine.label} is available`,
      body: `${ws.shops[machine.shopId].name} · ${machine.capacityKg} kg`,
      href: `/customer/laundromats/${machine.shopId}/machines/${id}`,
      push,
      sound,
    })
    ws.follows = ws.follows.filter((item) => item !== id)
  }
}

export function applyCommand(workspace: Workspace, command: Command, ownerId: string) {
  const draft = structuredClone(workspace)
  const result = mutate(draft, command, ownerId)
  if (result.ok) announceFree(workspace, draft)
  return { workspace: result.ok ? draft : workspace, result }
}
