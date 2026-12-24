import { alertSettings, laundryOf } from './activity'
import { createCase, isClosedCase } from './maintenance'
import { accepted, nextId, notify, rejected } from './mutations'
import { DEMO_AFTER, DEMO_START, MINUTE } from './seed'
import { currentCycle, getHoursInfo, machineState, money, shopAvailability, shopMachines } from './selectors'
import type { Command, Cycle, Machine, Result, Tracking, Workspace } from './types'

export function recordMachine(
  ws: Workspace,
  machine: Machine,
  state: Machine['state'],
  label: string,
  at: number,
) {
  machine.state = state
  machine.updatedAt = at
  ws.events.push({
    id: `${machine.id}:${state}:${at}:${ws.events.length}`,
    machineId: machine.id,
    at,
    state,
    label,
  })
  if (ws.events.length > 180) ws.events.splice(0, ws.events.length - 180)
}

function startCycle(ws: Workspace, machine: Machine, minutes: number) {
  const id = nextId('C', ws.cycles)
  ws.cycles[id] = {
    id,
    machineId: machine.id,
    startedAt: ws.now,
    endsAt: ws.now + minutes * MINUTE,
  }
  machine.cycleId = id
  for (const item of Object.values(ws.tracking)) {
    if (item.machineId !== machine.id || item.kind !== 'verified' || item.cycleId) continue
    if (item.completedAt !== undefined || item.stoppedAt !== undefined) continue
    Object.assign(item, { cycleId: id, startedAt: ws.now, endsAt: ws.cycles[id].endsAt })
  }
  recordMachine(ws, machine, 'running', 'Cycle started', ws.now)
  return id
}

/** How this laundry's notifications reach the customer. */
function channels(ws: Workspace, item: Tracking) {
  const { push, sound } = alertSettings(ws, item)
  return { push, sound }
}

function finishCycle(ws: Workspace, machine: Machine, cycle: Cycle, at: number) {
  cycle.finishedAt = at
  recordMachine(ws, machine, 'completed', 'Cycle finished · awaiting readiness', at)
  for (const item of Object.values(ws.tracking)) {
    if (
      item.kind !== 'verified' ||
      item.cycleId !== cycle.id ||
      item.stoppedAt !== undefined ||
      item.completedAt !== undefined
    )
      continue
    item.completedAt = at
    if (item.alerts)
      notify(ws, {
        id: `cycle:${item.id}:complete`,
        role: 'customer',
        category: 'cycle',
        title: `${machine.label} · Cycle complete`,
        body: `The laundry at ${ws.shops[machine.shopId].name} is ready to collect.`,
        shopId: machine.shopId,
        createdAt: at,
        href: `/customer/my-laundry?session=${item.id}`,
        ...channels(ws, item),
      })
  }
}

function confirmReady(ws: Workspace, machine: Machine) {
  recordMachine(ws, machine, 'ready', 'Machine readiness confirmed', ws.now)
}

export function simulateMachine(
  ws: Workspace,
  command: Extract<Command, { type: 'simulate-machine' }>,
): Result {
  const machine = ws.machines[command.machineId]
  const feed = machine && ws.integrations[machine.shopId]
  if (!feed?.connected) return rejected('Restore the machine feed to send an event.')
  feed.lastSeen = ws.now
  switch (command.action) {
    case 'start': {
      const minutes = command.durationMinutes ?? 30
      if (machineState(ws, machine) !== 'available')
        return rejected('Choose a machine confirmed available before starting a cycle.')
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180)
        return rejected('Enter a cycle duration between 1 and 180 minutes.')
      return accepted(startCycle(ws, machine, minutes))
    }
    case 'finish': {
      const cycle = currentCycle(ws, machine)
      if (machine.state !== 'running' || !cycle || cycle.finishedAt !== undefined)
        return rejected('This machine has no running cycle to finish.')
      finishCycle(ws, machine, cycle, ws.now)
      return accepted(cycle.id)
    }
    case 'ready':
      if (machine.state === 'running')
        return rejected('Finish the current cycle before confirming readiness.')
      if (machine.state === 'ready') return rejected('The feed already reports this machine as ready.')
      confirmReady(ws, machine)
      return accepted(machine.id)
    case 'fault': {
      if (machine.state === 'fault')
        return rejected('This machine already has an active verified fault.')
      recordMachine(ws, machine, 'fault', 'Verified controller fault', ws.now)
      const existing = Object.values(ws.cases).find(
        (item) => item.machineId === machine.id && item.source === 'Telemetry' && !isClosedCase(item),
      )
      return accepted(
        existing?.id ??
          createCase(ws, { shopId: machine.shopId, machineId: machine.id }, {
            category: 'Controller fault',
            description: 'The machine feed reported a verified equipment fault.',
            source: 'Telemetry',
            priority: 'high',
          }).id,
      )
    }
  }
}

/** The reminders the customer asked for before the end, each sent once as the clock passes it. */
function remindEarly(ws: Workspace, before: number) {
  for (const item of Object.values(ws.tracking)) {
    const machine = ws.machines[item.machineId]
    if (
      !machine ||
      item.completedAt !== undefined ||
      item.stoppedAt !== undefined ||
      item.endsAt <= ws.now ||
      (item.kind === 'verified' &&
        (!item.cycleId || !machine.supportsTimer || !ws.integrations[machine.shopId].connected))
    )
      continue
    // When the clock jumps past several at once, only the latest one is still useful.
    const minutes = alertSettings(ws, item)
      .reminders.filter((choice) => {
        const due = item.endsAt - choice * MINUTE
        return due > before && due <= ws.now
      })
      .sort((a, b) => a - b)[0]
    if (minutes === undefined) continue
    notify(ws, {
      id: `early:${item.id}:${minutes}`,
      role: 'customer',
      category: 'cycle',
      title: `${machine.label} · ${Math.ceil((item.endsAt - ws.now) / MINUTE)} min left`,
      body: `Time to head back to ${ws.shops[machine.shopId].name}.`,
      shopId: machine.shopId,
      createdAt: item.endsAt - minutes * MINUTE,
      href: `/customer/my-laundry?session=${item.id}`,
      ...channels(ws, item),
    })
  }
}

/** How many times faster than real time the clock can run. */
export const clockSpeeds = [1, 10, 30]

const EMPTIED_AFTER = 4 * MINUTE

/** Other people collect their laundry a few minutes after it ends. The customer's own machine waits for them. */
function emptyFinished(ws: Workspace) {
  for (const machine of Object.values(ws.machines)) {
    if (machine.state !== 'completed' || !machine.supportsReadiness || !ws.integrations[machine.shopId].connected) continue
    const finishedAt = currentCycle(ws, machine)?.finishedAt ?? machine.updatedAt
    if (ws.now - finishedAt < EMPTIED_AFTER) continue
    if (laundryOf(ws, machine) && !ws.follows.includes(machine.id)) continue
    confirmReady(ws, machine)
  }
}

const TIP_HOUR = 18
const tipDay = (at: number) => Math.floor((at + (8 - TIP_HOUR) * 60 * MINUTE) / (1440 * MINUTE))

/** One tip each evening: a saved or nearby shop that is open and has machines free. */
function sendEveningTip(ws: Workspace, before: number) {
  if (tipDay(before) === tipDay(ws.now)) return
  const free = (id: string) => {
    const counts = shopAvailability(ws, ws.shops[id])
    return counts.washer.free + counts.dryer.free
  }
  const shop = Object.values(ws.shops)
    .filter((item) => getHoursInfo(item.hours, ws.now).open && free(item.id) > 1)
    .sort(
      (a, b) =>
        Number(ws.favourites.includes(b.id)) - Number(ws.favourites.includes(a.id)) ||
        a.distanceKm - b.distanceKm,
    )[0]
  if (!shop) return
  const from = Math.min(...shopMachines(ws, shop.id).map((machine) => machine.price))
  notify(ws, {
    id: `tip:${tipDay(ws.now)}`,
    role: 'customer',
    category: 'promo',
    shopId: shop.id,
    title: 'Good time to do laundry',
    body: `${free(shop.id)} machines are free at ${shop.name}, from ${money(from)}.`,
    href: `/customer/laundromats/${shop.id}`,
  })
}

export function moveClock(ws: Workspace, at: number) {
  const before = ws.now
  ws.now = Math.max(before, at)
  const due = Object.values(ws.machines)
    .flatMap((machine) => {
      const cycle = currentCycle(ws, machine)
      return machine.state === 'running' &&
        cycle &&
        cycle.finishedAt === undefined &&
        cycle.endsAt <= ws.now &&
        ws.integrations[machine.shopId].connected
        ? [{ machine, cycle }]
        : []
    })
    .sort((a, b) => a.cycle.endsAt - b.cycle.endsAt)
  for (const { machine, cycle } of due) finishCycle(ws, machine, cycle, Math.max(before, cycle.endsAt))

  for (const item of Object.values(ws.tracking)) {
    if (item.remindAt === undefined || item.remindAt > ws.now || item.stoppedAt !== undefined) continue
    const { label, shopId } = ws.machines[item.machineId]
    notify(ws, {
      id: `picked:${item.id}:${item.remindAt}`,
      role: 'customer',
      category: 'cycle',
      title: `Reminder · ${label}`,
      body: `Time to check the laundry at ${ws.shops[shopId].name}.`,
      shopId,
      createdAt: item.remindAt,
      href: `/customer/my-laundry?session=${item.id}`,
      ...channels(ws, item),
    })
    delete item.remindAt
  }

  for (const item of Object.values(ws.tracking)) {
    if (
      item.kind !== 'reminder' ||
      item.completedAt !== undefined ||
      item.stoppedAt !== undefined ||
      item.endsAt > ws.now
    )
      continue
    item.completedAt = item.endsAt
    if (item.alerts)
      notify(ws, {
        id: `reminder:${item.id}:due`,
        role: 'customer',
        category: 'cycle',
        title: 'Estimated laundry reminder',
        body: 'Your timer ended. Check the machine at the shop.',
        createdAt: item.endsAt,
        href: `/customer/my-laundry?session=${item.id}`,
        ...channels(ws, item),
      })
  }

  for (const feed of Object.values(ws.integrations)) if (feed.connected) feed.lastSeen = ws.now
  remindEarly(ws, before)
  sendEveningTip(ws, before)

  if (ws.clockMode === 'auto') emptyFinished(ws)
  const window = 12 * MINUTE
  if (ws.clockMode === 'auto' && Math.floor(before / window) !== Math.floor(ws.now / window)) {
    const machine = ws.machines['loop-lagoon-w06']
    // One that was emptied just now stays free for a while, so nobody is told about it in vain.
    if (machine && machine.updatedAt < ws.now && machineState(ws, machine) === 'available') startCycle(ws, machine, 22)
  }
}

export function setDemoTime(ws: Workspace, preset: 'office' | 'after') {
  const day = 1440 * MINUTE
  let next =
    (preset === 'office' ? DEMO_START : DEMO_AFTER) +
    Math.max(0, Math.floor((ws.now - DEMO_START) / day)) * day
  if (next < ws.now) next += day
  if (preset === 'office') {
    const weekday = new Date(next + 480 * MINUTE).getUTCDay()
    if (weekday === 6) next += 2 * day
    if (weekday === 0) next += day
  }
  moveClock(ws, next)
}

export function setIntegration(ws: Workspace, shopId: string, connected: boolean) {
  const feed = ws.integrations[shopId]
  if (!feed) return rejected('Choose a registered integration.')
  if (feed.connected === connected) return accepted(shopId)
  feed.connected = connected
  if (connected) {
    for (const incident of Object.values(ws.incidents)) {
      if (incident.shopId === shopId && incident.resolvedAt === undefined) incident.resolvedAt = ws.now
    }
    const nextState = ws.clockMode
    ws.clockMode = 'presentation'
    moveClock(ws, ws.now)
    ws.clockMode = nextState
  } else {
    const id = nextId('I', ws.incidents)
    ws.incidents[id] = { id, shopId, startedAt: ws.now }
    const name = ws.shops[shopId].name
    const branch = encodeURIComponent(shopId)
    notify(ws, {
      id: `${id}:admin`,
      role: 'admin',
      category: 'integration',
      shopId,
      title: `${name} · Feed offline`,
      body: 'Check the source and restore the connection.',
      href: `/admin/integrations?shop=${branch}`,
    })
    notify(ws, {
      id: `${id}:operator`,
      role: 'operator',
      category: 'integration',
      shopId,
      title: `${name} · Feed offline`,
      body: 'Affected machines show Status unknown until the feed is restored.',
      href: `/operator/integrations?branch=${branch}&feed=${branch}`,
    })
  }
  return accepted(shopId)
}
