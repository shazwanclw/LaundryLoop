import { useState, type FormEvent } from 'react'
import { Activity, ClipboardList, Clock3, ListOrdered } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  ageLabel,
  fmtDate,
  fmtTime,
  getHoursInfo,
  getQueue,
  getQueueInfo,
  isActiveTicket,
  minutesLabel,
  orderStatusLabels,
  ticketStatusLabels,
} from '../../domain/selectors'
import type {
  Command,
  Counter,
  DropOffOrder,
  OrderStatus,
  QueueTicket,
  Shop,
} from '../../domain/types'
import { Select } from '../../Select'
import {
  ActionLink,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  PageHeader,
  Panel,
  ScrollRegion,
  SectionHeading,
} from '../../ui'
import { useKept } from '../../visits'
import {
  type Tone,
  branchHref,
  useOperator,
  useFilters,
  CounterBadge,
  InlineError,
  TableSearch,
  StaffedBranchPicker,
} from './shared'

type QueueAction = Extract<Command, { type: 'queue-action' }>['action']

const orderTones: Record<OrderStatus, Tone> = {
  received: 'gold',
  washing: 'gold',
  drying: 'violet',
  ready: 'green',
  collected: 'neutral',
}

function TicketBadge({ ticket }: { ticket: QueueTicket }) {
  const tone =
    ticket.status === 'handed-over' || ticket.status === 'serving'
      ? 'green'
      : ticket.status === 'called'
        ? 'gold'
        : ticket.status === 'no-show'
          ? 'amber'
          : 'neutral'
  return <Badge tone={tone}>{ticketStatusLabels[ticket.status]}</Badge>
}

function QueueActionDialog({
  shop,
  ticket,
  action,
  onClose,
}: {
  shop: Shop
  ticket: QueueTicket
  action: 'handover' | 'no-show' | 'cancel'
  onClose: () => void
}) {
  const { dispatch, flash } = useOperator()
  const [error, setError] = useState('')
  const title =
    action === 'handover'
      ? 'Complete handover'
      : action === 'no-show'
        ? 'Mark no-show'
        : 'Cancel ticket'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const result = dispatch({
      type: 'queue-action',
      shopId: shop.id,
      ticketId: ticket.id,
      action,
      reason: fields.get('reason')?.toString(),
    })
    if (!result.ok) return setError(result.error)
    flash(
      action === 'handover'
        ? `${ticket.id} handed over. Order receipt created.`
        : `${ticket.id} updated.`,
    )
    onClose()
  }

  return (
    <Dialog
      title={title}
      description={
        action === 'handover'
          ? `Confirm that you received ${ticket.bags} ${ticket.bags === 1 ? 'bag' : 'bags'} for ${ticket.id}. LaundryLoop will create a drop-off order.`
          : `Update ${ticket.id} for ${ticket.customerName}. The next person can move forward.`
      }
      onClose={onClose}
    >
      <form className="stack op-form" onSubmit={submit}>
        {action === 'cancel' && (
          <Field label="Cancellation reason">
            <textarea name="reason" required rows={3} maxLength={300} />
          </Field>
        )}
        <InlineError error={error} />
        <div className="op-form-actions">
          <Button variant="ghost" onClick={onClose}>
            Go back
          </Button>
          <Button type="submit" variant={action === 'handover' ? 'primary' : 'danger'}>
            {title}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function IntakeDialog({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const { dispatch, flash } = useOperator()
  const [error, setError] = useState('')
  const pause = !!shop.counter?.accepting
  const title = pause ? 'Pause intake' : 'Resume intake'
  function confirm() {
    const result = dispatch({ type: 'set-counter-intake', shopId: shop.id, accepting: !pause })
    if (!result.ok) return setError(result.error)
    flash(pause ? 'Counter intake paused.' : 'Counter intake resumed.')
    onClose()
  }
  return (
    <Dialog
      title={title}
      description={
        pause
          ? 'The counter will stop accepting new tickets. Customers already in line can still be served.'
          : 'The counter can accept new tickets during staffed hours when there is capacity.'
      }
      onClose={onClose}
    >
      <InlineError error={error} />
      <div className="op-form-actions">
        <Button variant="ghost" onClick={onClose}>
          Go back
        </Button>
        <Button onClick={confirm} variant={pause ? 'danger' : 'primary'}>
          {title}
        </Button>
      </div>
    </Dialog>
  )
}

function QueueDesk({ shop, staffed }: { shop: Shop & { counter: Counter }; staffed: Shop[] }) {
  const { ws, dispatch, flash } = useOperator()
  const [action, setAction] = useState<{
    ticket: QueueTicket
    action: 'handover' | 'no-show' | 'cancel'
  } | null>(null)
  const [editIntake, setEditIntake] = useState(false)
  const [historyStatus, setHistoryStatus] = useKept('history', 'all')
  const [error, setError] = useState('')
  const info = getQueueInfo(ws, shop)
  const hours = getHoursInfo(shop.counter.hours, ws.now)
  const tickets = getQueue(ws, shop.id)
  const waiting = tickets.filter((ticket) => ticket.status === 'waiting')
  const current = tickets.find(
    (ticket) => ticket.status === 'called' || ticket.status === 'serving',
  )
  const history = Object.values(ws.tickets)
    .filter((ticket) => ticket.shopId === shop.id && !isActiveTicket(ticket))
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const handoversToday = history.filter(
    (ticket) => ticket.status === 'handed-over' && fmtDate(ticket.updatedAt) === fmtDate(ws.now),
  ).length
  const filteredHistory = history.filter(
    (ticket) => historyStatus === 'all' || ticket.status === historyStatus,
  )

  function run(action: QueueAction, ticketId?: string) {
    const result = dispatch({ type: 'queue-action', shopId: shop.id, action, ticketId })
    if (!result.ok) return setError(result.error)
    setError('')
    flash(action === 'call-next' ? 'Next ticket called.' : 'Handover started.')
  }

  const nextAction = !current
    ? 'Call next'
    : current.status === 'called'
      ? 'Start handover'
      : 'Complete handover'

  function advanceQueue() {
    if (!current) run('call-next')
    else if (current.status === 'called') run('start', current.id)
    else setAction({ ticket: current, action: 'handover' })
  }

  return (
    <div className="stack op-page">
      <PageHeader
        title="Queue management"
        description="Call customers in order and record the handover at the staffed counter."
        actions={
          <ActionLink to={branchHref('office-hours', shop.id)} variant="secondary">
            <Clock3 size={17} />
            Counter hours
          </ActionLink>
        }
      />
      <Panel className="op-queue-intake">
        <StaffedBranchPicker shops={staffed} selected={shop} />
        <div className="op-intake-schedule">
          <CounterBadge status={info.status} />
          <span>
            {hours.open
              ? hours.label
              : info.nextOpening
                ? `Next opening · ${info.nextOpening}`
                : 'No staffed hours scheduled'}
          </span>
        </div>
        <Button variant="secondary" onClick={() => setEditIntake(true)}>
          {shop.counter.accepting ? 'Pause intake' : 'Resume intake'}
        </Button>
      </Panel>
      <div className="op-metrics op-desk-metrics">
        <div className="op-metric">
          <span className="op-metric-icon">
            <ListOrdered size={19} />
          </span>
          <span className="op-metric-copy">
            <span>Waiting</span>
            <strong>{info.waiting}</strong>
          </span>
        </div>
        <div className="op-metric">
          <span className="op-metric-icon">
            <Activity size={19} />
          </span>
          <span className="op-metric-copy">
            <span>Called or serving</span>
            <strong>{current ? 1 : 0}</strong>
          </span>
        </div>
        <div className="op-metric">
          <span className="op-metric-icon">
            <ClipboardList size={19} />
          </span>
          <span className="op-metric-copy">
            <span>Handovers today</span>
            <strong>{handoversToday}</strong>
          </span>
        </div>
        <div className="op-metric">
          <span className="op-metric-icon">
            <Clock3 size={19} />
          </span>
          <span className="op-metric-copy">
            <span>Estimated wait</span>
            <strong>{info.etaMinutes == null ? '—' : minutesLabel(info.etaMinutes)}</strong>
          </span>
        </div>
      </div>
      <div className="op-case-grid op-queue-grid">
        <Panel className="op-panel op-current-ticket">
          <SectionHeading
            title="Current handover"
            action={current && <TicketBadge ticket={current} />}
          />
          {current ? (
            <div className="stack">
              <div className="op-ticket-number">{current.id}</div>
              <dl className="op-details">
                <div>
                  <dt>Customer</dt>
                  <dd>{current.customerName}</dd>
                </div>
                <div>
                  <dt>Service</dt>
                  <dd>{current.serviceName}</dd>
                </div>
                <div>
                  <dt>Load</dt>
                  <dd>
                    {current.bags} {current.bags === 1 ? 'bag' : 'bags'}
                  </dd>
                </div>
                {current.note && (
                  <div>
                    <dt>Customer note</dt>
                    <dd>{current.note}</dd>
                  </div>
                )}
              </dl>
            </div>
          ) : (
            <p className="op-panel-empty">
              Call the next waiting customer when the counter is ready.
            </p>
          )}
          <InlineError error={error} />
          <div className="op-action-stack">
            <Button variant="primary" onClick={advanceQueue} disabled={!current && !waiting.length}>
              {nextAction}
            </Button>
            {current?.status === 'called' && (
              <Button
                variant="secondary"
                onClick={() => setAction({ ticket: current, action: 'no-show' })}
              >
                Mark no-show
              </Button>
            )}
            {current && (
              <Button
                variant="ghost"
                onClick={() => setAction({ ticket: current, action: 'cancel' })}
              >
                Cancel ticket
              </Button>
            )}
          </div>
        </Panel>
        <Panel className="op-panel">
          <SectionHeading title="Waiting list" description="First joined, first called" />
          {waiting.length ? (
            <ol className="op-list op-queue-list">
              {waiting.map((ticket, index) => (
                <li key={ticket.id}>
                  <span className="op-ticket-position" aria-label={`Position ${index + 1}`}>
                    {index + 1}
                  </span>
                  <div className="op-list-link">
                    <strong>
                      {ticket.id} · {ticket.customerName}
                    </strong>
                    <span>
                      {ticket.serviceName} · {ticket.bags} {ticket.bags === 1 ? 'bag' : 'bags'} ·{' '}
                      {ageLabel(ws.now, ticket.joinedAt)}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    aria-label={`Cancel ${ticket.id}`}
                    onClick={() => setAction({ ticket, action: 'cancel' })}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="op-panel-empty">The waiting list is clear.</p>
          )}
        </Panel>
      </div>
      <Panel className="op-panel">
        <SectionHeading
          title="Ticket history"
          action={
            <ActionLink to={branchHref('drop-off-orders', shop.id)} variant="secondary">
              View drop-off orders
            </ActionLink>
          }
        />
        {history.length ? (
          <>
            <Field label="Ticket outcome" className="op-history-filter">
              <Select
                value={historyStatus}
                onChange={(event) => setHistoryStatus(event.target.value)}
              >
                <option value="all">All outcomes</option>
                {(['handed-over', 'cancelled', 'no-show'] as const).map((status) => (
                  <option key={status} value={status}>
                    {ticketStatusLabels[status]}
                  </option>
                ))}
              </Select>
            </Field>
            {filteredHistory.length ? (
              <ScrollRegion label="Queue history">
                <table className="table op-table">
                  <thead>
                    <tr>
                      <th scope="col">Ticket</th>
                      <th scope="col">Service</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Updated</th>
                      <th scope="col">Order</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((ticket) => (
                      <tr key={ticket.id}>
                        <th scope="row">
                          {ticket.id}
                          <span className="op-table-meta">{ticket.customerName}</span>
                        </th>
                        <td>
                          {ticket.serviceName} · {ticket.bags} {ticket.bags === 1 ? 'bag' : 'bags'}
                        </td>
                        <td>
                          <TicketBadge ticket={ticket} />
                          {ticket.reason && <span className="op-table-meta">{ticket.reason}</span>}
                        </td>
                        <td>
                          {fmtDate(ticket.updatedAt)} · {fmtTime(ticket.updatedAt)}
                        </td>
                        <td>
                          {ticket.orderId ? (
                            <Link
                              className="op-text-link"
                              to={`${branchHref('drop-off-orders', shop.id)}&order=${encodeURIComponent(ticket.orderId)}`}
                            >
                              {ticket.orderId}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            ) : (
              <p className="op-panel-empty">No tickets have this outcome.</p>
            )}
          </>
        ) : (
          <p className="op-panel-empty">
            Finished, cancelled and no-show tickets will appear here.
          </p>
        )}
      </Panel>
      {editIntake && <IntakeDialog shop={shop} onClose={() => setEditIntake(false)} />}
      {action && (
        <QueueActionDialog
          shop={shop}
          ticket={action.ticket}
          action={action.action}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  )
}

export function QueueEmpty({ staffed, title }: { staffed: Shop[]; title: string }) {
  return (
    <div className="stack op-page">
      <PageHeader title={title} />
      {staffed.length ? (
        <Panel className="op-panel">
          <SectionHeading
            title="Choose a staffed branch"
            description="The current branch has no drop-off counter."
          />
          <StaffedBranchPicker shops={staffed} />
        </Panel>
      ) : (
        <EmptyState
          title="No staffed counters"
          description="There are no staffed drop-off counters under this owner."
          action={
            <ActionLink to="/operator/branches" variant="secondary">
              View branches
            </ActionLink>
          }
        />
      )}
    </div>
  )
}

export function OperatorQueues() {
  const { allBranches, selectedBranch } = useOperator()
  const staffed = allBranches.filter((shop): shop is Shop & { counter: Counter } => !!shop.counter)
  const shop = selectedBranch ? staffed.find((item) => item.id === selectedBranch.id) : staffed[0]
  return shop ? (
    <QueueDesk key={shop.id} shop={shop} staffed={staffed} />
  ) : (
    <QueueEmpty staffed={staffed} title="Queue management" />
  )
}

function nextOrderStatus(order: DropOffOrder, ticket: QueueTicket | undefined): OrderStatus | null {
  if (order.status === 'received') return ticket?.serviceId === 'dry-fold' ? 'drying' : 'washing'
  if (order.status === 'washing') return 'drying'
  if (order.status === 'drying') return 'ready'
  if (order.status === 'ready') return 'collected'
  return null
}

function OrderDialog({ order, onClose }: { order: DropOffOrder; onClose: () => void }) {
  const { ws, dispatch, flash } = useOperator()
  const [error, setError] = useState('')
  const shop = ws.shops[order.shopId]
  const ticket = ws.tickets[order.ticketId]
  const next = nextOrderStatus(order, ticket)
  function advance() {
    const result = dispatch({ type: 'advance-order', orderId: order.id })
    if (!result.ok) return setError(result.error)
    flash('Order status updated.')
    onClose()
  }
  return (
    <Dialog title={order.id} description={`${shop.name} · Drop-off receipt`} onClose={onClose}>
      <dl className="op-details">
        <div>
          <dt>Ticket</dt>
          <dd>{order.ticketId}</dd>
        </div>
        <div>
          <dt>Customer</dt>
          <dd>{ticket?.customerName ?? 'Customer'}</dd>
        </div>
        <div>
          <dt>Service</dt>
          <dd>{order.serviceName}</dd>
        </div>
        <div>
          <dt>Load</dt>
          <dd>
            {order.bags} {order.bags === 1 ? 'bag' : 'bags'}
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={orderTones[order.status]}>{orderStatusLabels[order.status]}</Badge>
          </dd>
        </div>
        <div>
          <dt>Last updated</dt>
          <dd>
            {fmtDate(order.updatedAt)} · {fmtTime(order.updatedAt)}
          </dd>
        </div>
      </dl>
      <InlineError error={error} />
      <div className="op-form-actions">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        {next && (
          <Button variant="primary" onClick={advance}>
            Mark {orderStatusLabels[next].toLowerCase()}
          </Button>
        )}
      </div>
    </Dialog>
  )
}

export function OperatorOrders() {
  const { ws, branchIds } = useOperator()
  const filters = useFilters()
  const status = filters.value('status', 'all')
  const orderId = filters.value('order')
  const order = ws.orders[orderId]
  const query = filters.value('q').toLowerCase().trim()
  const results = Object.values(ws.orders)
    .filter(
      (entry) =>
        branchIds.has(entry.shopId) &&
        (status === 'all' || entry.status === status) &&
        `${entry.id} ${entry.ticketId} ${ws.tickets[entry.ticketId]?.customerName ?? ''} ${entry.serviceName}`
          .toLowerCase()
          .includes(query),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
  return (
    <div className="stack op-page">
      <PageHeader
        title="Drop-off orders"
        description="Receipts and service updates for laundry handed over at your staffed counters."
        actions={
          <ActionLink to="/operator/queues" variant="secondary">
            Queue management
          </ActionLink>
        }
      />
      <Panel className="op-panel">
        <div className="op-filter-grid op-filter-two">
          <TableSearch
            label="Search orders"
            value={filters.value('q')}
            onChange={(value) => filters.set('q', value)}
            placeholder="Order, ticket or customer"
          />
          <Field label="Order status">
            <Select value={status} onChange={(event) => filters.set('status', event.target.value)}>
              <option value="all">All statuses</option>
              {Object.entries(orderStatusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="op-results">
          <span role="status">
            {results.length} {results.length === 1 ? 'order' : 'orders'}
          </span>
          <Button variant="ghost" onClick={filters.clear}>
            Clear filters
          </Button>
        </div>
        {results.length ? (
          <ScrollRegion label="Drop-off orders">
            <table className="table op-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Branch</th>
                  <th scope="col">Service</th>
                  <th scope="col">Status</th>
                  <th scope="col">Received</th>
                </tr>
              </thead>
              <tbody>
                {results.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">
                      <button
                        className="op-inline-button"
                        type="button"
                        onClick={() => filters.set('order', entry.id)}
                      >
                        {entry.id}
                      </button>
                      <span className="op-table-meta">
                        {entry.ticketId} · {ws.tickets[entry.ticketId]?.customerName ?? 'Customer'}
                      </span>
                    </th>
                    <td>{ws.shops[entry.shopId]?.name}</td>
                    <td>
                      {entry.serviceName} · {entry.bags} {entry.bags === 1 ? 'bag' : 'bags'}
                    </td>
                    <td>
                      <Badge tone={orderTones[entry.status]}>
                        {orderStatusLabels[entry.status]}
                      </Badge>
                    </td>
                    <td>
                      {fmtDate(entry.createdAt)} · {fmtTime(entry.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState
            title="No matching orders"
            description="Orders enter this list once a counter handover is complete."
          />
        )}
      </Panel>
      {order && branchIds.has(order.shopId) && (
        <OrderDialog key={order.id} order={order} onClose={() => filters.set('order', '')} />
      )}
    </div>
  )
}
