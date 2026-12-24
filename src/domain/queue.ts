import { alertSettings } from './activity'
import { accepted, nextId, notify, rejected } from './mutations'
import {
  CUSTOMER_ID,
  clockMinutes,
  counterStateLabels,
  getQueue,
  getQueueInfo,
  getTicketProgress,
  isActiveTicket,
} from './selectors'
import type {
  Command,
  Counter,
  DropOffOrder,
  OrderStatus,
  QueueTicket,
  Result,
  WeeklyHours,
  Workspace,
} from './types'

export function validHours(hours: WeeklyHours, overnight: boolean) {
  return Object.entries(hours).every(([day, range]) => {
    if (!range || !/^[0-6]$/.test(day)) return false
    const from = clockMinutes(range.open)
    const to = clockMinutes(range.close)
    return Number.isFinite(from + to) && from < 1440 && from !== to && (overnight || from < to)
  })
}

export function validateCounter(counter: Counter) {
  return (
    Number.isInteger(counter.capacity) &&
    counter.capacity >= 1 &&
    counter.capacity <= 60 &&
    Number.isInteger(counter.minutesPerHandover) &&
    counter.minutesPerHandover >= 1 &&
    counter.minutesPerHandover <= 60 &&
    Number.isInteger(counter.cutoffMinutes) &&
    counter.cutoffMinutes >= 0 &&
    counter.cutoffMinutes <= 120 &&
    validHours(counter.hours, false) &&
    counter.services.length > 0 &&
    counter.services.every(
      (service) =>
        service.id &&
        service.name.trim() &&
        Number.isFinite(service.pricePerBag) &&
        service.pricePerBag >= 0,
    )
  )
}

export function enqueue(
  ws: Workspace,
  command: Extract<Command, { type: 'join-queue' | 'add-queue-guest' }>,
): Result {
  const shop = ws.shops[command.shopId]
  if (!shop?.counter) return rejected('Choose a staffed laundry counter.')
  const guest = command.type === 'add-queue-guest'
  const status = getQueueInfo(ws, shop).status
  if (status !== 'open')
    return rejected(`${counterStateLabels[status]}. Choose an open counter or try again later.`)
  if (
    !guest &&
    Object.values(ws.tickets).some(
      (ticket) => ticket.customerId === CUSTOMER_ID && isActiveTicket(ticket),
    )
  )
    return rejected('You already have an active ticket. Open My Queue to see it.')
  const service = guest
    ? shop.counter.services[0]
    : shop.counter.services.find((item) => item.id === command.serviceId)
  const bags = guest ? 1 : command.bags
  if (!service || !Number.isInteger(bags) || bags < 1 || bags > 12)
    return rejected('Choose a service and enter between 1 and 12 bags.')
  const id = nextId('Q', ws.tickets)
  const ticket: QueueTicket = {
    id,
    shopId: shop.id,
    customerId: guest ? `guest-${id}` : CUSTOMER_ID,
    customerName: guest ? `Guest ${id.slice(2)}` : ws.preferences.displayName,
    serviceId: service.id,
    serviceName: service.name,
    bags,
    note: guest ? '' : (command.note ?? '').trim().slice(0, 400),
    status: 'waiting',
    joinedAt: ws.now,
    updatedAt: ws.now,
  }
  ws.tickets[id] = ticket
  if (!guest)
    notify(ws, {
      id: `${id}:joined`,
      role: 'operator',
      shopId: shop.id,
      category: 'queue',
      title: `New drop-off ticket ${id}`,
      body: `${ticket.serviceName} · ${ticket.bags} ${ticket.bags === 1 ? 'bag' : 'bags'}`,
      href: `/operator/queues?branch=${encodeURIComponent(shop.id)}`,
    })
  return accepted(id)
}

function notifyTicket(ws: Workspace, ticket: QueueTicket, status: string, title: string, body: string) {
  if (ticket.customerId !== CUSTOMER_ID) return
  notify(ws, {
    id: `${ticket.id}:${status}`,
    role: 'customer',
    category: 'queue',
    shopId: ticket.shopId,
    title,
    body,
    href: `/customer/my-queue?ticket=${ticket.id}`,
  })
}

export function cancelOwnTicket(ws: Workspace, id: string) {
  const ticket = ws.tickets[id]
  if (!ticket || ticket.customerId !== CUSTOMER_ID || !['waiting', 'called'].includes(ticket.status))
    return rejected('This ticket can no longer be cancelled here.')
  ticket.status = 'cancelled'
  ticket.reason = 'Cancelled by customer'
  ticket.updatedAt = ws.now
  return accepted(id)
}

/** The customer's own wait at a counter, while their ticket is still in line. */
function ownWait(ws: Workspace, shopId: string) {
  const ticket = getQueue(ws, shopId).find(
    (item) => item.customerId === CUSTOMER_ID && item.status === 'waiting',
  )
  return ticket && { ticket, ...getTicketProgress(ws, ticket) }
}

export function updateQueue(
  ws: Workspace,
  command: Extract<Command, { type: 'queue-action' }>,
  ownerId: string,
): Result {
  // The shortest reminder, since a short queue may never be as long as the others.
  const { reminders } = alertSettings(ws)
  const lead = reminders.length ? Math.min(...reminders) : 0
  const before = ownWait(ws, command.shopId)
  const result = applyQueueAction(ws, command, ownerId)
  const after = ownWait(ws, command.shopId)
  if (result.ok && before && after && before.etaMinutes > lead && after.etaMinutes <= lead)
    notifyTicket(
      ws,
      after.ticket,
      'soon',
      `${after.ticket.id} · Almost your turn`,
      `${after.ahead ? `${after.ahead} ahead of you, about ${after.etaMinutes} min` : 'You’re next'} at ${ws.shops[command.shopId].name}.`,
    )
  return result
}

function applyQueueAction(
  ws: Workspace,
  command: Extract<Command, { type: 'queue-action' }>,
  ownerId: string,
): Result {
  const shop = ws.shops[command.shopId]
  if (!shop?.counter || shop.ownerId !== ownerId)
    return rejected('Choose a staffed counter from one of your branches.')
  const queue = getQueue(ws, shop.id).filter(isActiveTicket)
  const atCounter = queue.find((ticket) => ticket.status === 'called' || ticket.status === 'serving')
  if (command.action === 'call-next') {
    const next = queue.find((ticket) => ticket.status === 'waiting')
    if (atCounter || !next)
      return rejected(
        atCounter
          ? 'Finish the current ticket before calling the next customer.'
          : 'The waiting list is empty.',
      )
    next.status = 'called'
    next.calledAt = ws.now
    next.updatedAt = ws.now
    notifyTicket(
      ws,
      next,
      'called',
      `${next.id} · It’s your turn`,
      `Please come to the staffed counter at ${shop.name}.`,
    )
    return accepted(next.id)
  }

  const ticket = queue.find((item) => item.id === command.ticketId)
  if (!ticket) return rejected('This ticket is no longer active.')
  if (command.action === 'start') {
    if (ticket.status !== 'called') return rejected('Call the customer first.')
    ticket.status = 'serving'
  } else if (command.action === 'handover') {
    if (ticket.status !== 'serving' || ticket.orderId)
      return rejected('Start handover before recording receipt of the laundry.')
    const id = nextId('D', ws.orders)
    const order: DropOffOrder = {
      id,
      ticketId: ticket.id,
      shopId: ticket.shopId,
      customerId: ticket.customerId,
      serviceName: ticket.serviceName,
      bags: ticket.bags,
      status: 'received',
      createdAt: ws.now,
      updatedAt: ws.now,
    }
    ws.orders[id] = order
    ticket.orderId = id
    ticket.status = 'handed-over'
    notifyTicket(
      ws,
      ticket,
      'received',
      `${id} · Laundry received`,
      `${shop.name} has recorded your handover. Your receipt is in My Queue.`,
    )
  } else if (command.action === 'no-show') {
    if (ticket.status !== 'called') return rejected('Only a called ticket can be marked as a no-show.')
    ticket.status = 'no-show'
    ticket.reason = command.reason?.trim() || 'Customer did not arrive at the counter'
    notifyTicket(
      ws,
      ticket,
      'no-show',
      `${ticket.id} · No show`,
      'The counter has moved on to the next waiting ticket.',
    )
  } else if (command.action === 'cancel') {
    if (!command.reason?.trim()) return rejected('Enter a cancellation reason.')
    ticket.status = 'cancelled'
    ticket.reason = command.reason.trim()
    notifyTicket(ws, ticket, 'cancelled', `${ticket.id} · Ticket cancelled`, ticket.reason)
  }
  ticket.updatedAt = ws.now
  return accepted(ticket.id)
}

export function advanceOrder(ws: Workspace, orderId: string, ownerId: string) {
  const order = ws.orders[orderId]
  if (!order || ws.shops[order.shopId]?.ownerId !== ownerId)
    return rejected('This order is outside your selected owner’s branches.')
  const ticket = ws.tickets[order.ticketId]
  const stages: OrderStatus[] = [
    'received',
    ...(ticket.serviceId === 'dry-fold' ? [] : ['washing' as const]),
    'drying',
    'ready',
    'collected',
  ]
  const next = stages[stages.indexOf(order.status) + 1]
  if (!next) return rejected('This order has already been collected.')
  order.status = next
  order.updatedAt = ws.now
  if (next === 'ready')
    notifyTicket(
      ws,
      ticket,
      'ready',
      `${order.id} · Ready for collection`,
      `Your laundry is ready at ${ws.shops[order.shopId].name}.`,
    )
  return accepted(order.id)
}
