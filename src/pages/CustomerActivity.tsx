import {
  ArrowRight,
  Bell,
  BellRing,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Clock3,
  MapPin,
  SlidersHorizontal,
  Ticket,
  Users,
  WashingMachine,
  Wind,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ageLabel,
  caseStatusLabels,
  counterStateLabels,
  currentCycle,
  CUSTOMER_ID,
  fmtDate,
  fmtTime,
  getHoursInfo,
  getQueue,
  getQueueInfo,
  getTicketProgress,
  isActiveTicket,
  machineHref,
  machineState,
  minutesLabel,
  money,
  observedAt,
  orderStatusLabels,
  shopHref,
  shopMachines,
  ticketStatusLabels,
} from '../domain/selectors'
import type {
  CounterState,
  DropOffOrder,
  FaultReport,
  Machine,
  MachineState,
  MaintenanceCase,
  QueueTicket,
  Shop,
  Tracking,
  WeeklyHours,
  Workspace,
} from '../domain/types'
import { customerActivity, linkedReportCase } from '../domain/activity'
import { useWorkspace } from '../store'
import {
  ActionLink,
  Badge,
  BrowseSearch,
  Button,
  Cover,
  Dialog,
  EmptyState,
  Field,
  FilterOptions,
  MachineBadge,
  PageHeader,
  Panel,
  phoneLayout,
  ScrollRegion,
  SectionHeading,
  useMediaQuery,
} from '../ui'
import { shopPhoto } from '../shopPhoto'
import './activity.css'

const DROP_OFF = '/customer/drop-off'
const MY_QUEUE = '/customer/my-queue'
const MY_LAUNDRY = '/customer/my-laundry'
const REPORTS = '/customer/reports'
const ONE_MINUTE = 60_000

const statusDescriptions: Record<MachineState, string> = {
  available:
    'This machine is free now. Start it at the shop.',
  'in-use':
    'A cycle is running. Link your own session with its receipt code, or follow availability for a later visit.',
  'cycle-finished': 'The cycle has finished. This machine will show as available once readiness is confirmed.',
  'out-of-service': 'This machine is out of service. Check nearby alternatives.',
  unknown:
    'We cannot check this machine right now. Check the last update or choose another machine.',
}

function reportHref(machine: Machine) {
  const params = new URLSearchParams({ shop: machine.shopId, machine: machine.id })
  return `${REPORTS}/new?${params}`
}

function alternativesHref(machine: Machine) {
  return `/customer/explore?type=${machine.type}&capacity=${machine.capacityKg}&available=1`
}

function countdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1_000))
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0')
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

function elapsedPercent(start: number, end: number, now: number) {
  return Math.round(Math.min(100, Math.max(0, ((now - start) / Math.max(1, end - start)) * 100)))
}

function activeTracking(tracking: Tracking) {
  return tracking.completedAt === undefined && tracking.stoppedAt === undefined
}

function machineIcon(type: Machine['type'], size = 20) {
  return type === 'washer' ? (
    <WashingMachine size={size} aria-hidden="true" />
  ) : (
    <Wind size={size} aria-hidden="true" />
  )
}

/** My Laundry gathers cycles, drop-off tickets and reports in one place, each with a live count. */
function LaundryTabs({ current }: { current: 'cycles' | 'drop-off' | 'reports' }) {
  const ws = useWorkspace((state) => state.ws)
  const { running, finished, ticket, openReports } = customerActivity(ws)
  const tabs = [
    { id: 'cycles', label: 'Cycles', to: MY_LAUNDRY, count: running.length + finished.length },
    { id: 'drop-off', label: 'Drop-off', to: MY_QUEUE, count: ticket ? 1 : 0 },
    { id: 'reports', label: 'Reports', to: REPORTS, count: openReports.length },
  ] as const
  return (
    <nav className="laundry-tabs" aria-label="My Laundry">
      {tabs.map((tab) => (
        <Link key={tab.id} to={tab.to} aria-current={tab.id === current ? 'page' : undefined}>
          {tab.label}
          {tab.count > 0 && <span aria-label={`${tab.count} in progress`}>{tab.count}</span>}
        </Link>
      ))}
    </nav>
  )
}

function Progress({ value, label }: { value: number; label: string }) {
  return <progress className="activity-progress" aria-label={label} value={value} max={100} />
}

export function CustomerMachine() {
  const { shopId, machineId } = useParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'track' | 'reminder' | null>(null)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const trackingErrorId = useId()
  const machine = machineId ? ws.machines[machineId] : undefined
  const shop = shopId ? ws.shops[shopId] : undefined

  if (!shop || !machine || machine.shopId !== shop.id) {
    return (
      <EmptyState
        title="Machine not found"
        description="Open a shop to see its machines."
        action={<ActionLink to="/customer/explore">Find laundry</ActionLink>}
      />
    )
  }

  const state = machineState(ws, machine)
  const cycle = currentCycle(ws, machine)
  const runningEstimate =
    state === 'in-use' && machine.supportsTimer && cycle && cycle.endsAt > ws.now ? cycle : undefined
  const tracking = Object.values(ws.tracking).find(
    (item) =>
      item.machineId === machine.id &&
      item.cycleId === cycle?.id &&
      item.kind === 'verified' &&
      activeTracking(item),
  )
  const followed = ws.follows.includes(machine.id)
  const myReport = customerActivity(ws).openReports.find((report) => report.machineId === machine.id)
  const myReportStatus = myReport ? (linkedReportCase(ws, myReport).current?.status ?? 'pending') : undefined
  const feed = ws.integrations[shop.id]
  const updateTime = observedAt(ws, machine)
  const opening = getHoursInfo(shop.hours, ws.now)
  const description =
    state === 'available' && !opening.open
      ? `The machine is ready. ${opening.nextOpening ? `The shop next opens ${opening.nextOpening}.` : 'See shop opening hours before visiting.'}`
      : statusDescriptions[state]

  function openDialog(next: 'track' | 'reminder') {
    setDialog(next)
    setValue(next === 'reminder' ? '30' : '')
    setError('')
  }

  function saveTracking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!machine || !dialog) return
    const result = dispatch(
      dialog === 'track'
        ? { type: 'track-cycle', machineId: machine.id, code: value.trim() }
        : { type: 'set-reminder', machineId: machine.id, minutes: Number(value) },
    )
    if (!result.ok) {
      setError(result.error)
      return
    }
    setDialog(null)
    flash(dialog === 'track' ? 'Laundry session linked' : 'Reminder set')
    navigate(result.id ? `${MY_LAUNDRY}?session=${encodeURIComponent(result.id)}` : MY_LAUNDRY)
  }

  function followMachine() {
    if (!machine) return
    const result = dispatch({ type: 'toggle-follow', machineId: machine.id })
    if (result.ok) flash(followed ? 'Availability alert removed' : 'Availability alert set')
    else flash(result.error, 'error')
  }

  return (
    <div className="activity-page machine-page">
      <PageHeader
        title={machine.label}
        description={`${shop.name} · ${shop.area}`}
        back={{ to: shopHref(shop.id), label: shop.name }}
        actions={
          myReport ? (
            <ActionLink to={`${REPORTS}/${encodeURIComponent(myReport.id)}`} variant="secondary">
              <ClipboardList size={16} /> View my report
            </ActionLink>
          ) : (
            <ActionLink to={reportHref(machine)} variant="secondary">
              <CircleAlert size={16} /> Report issue
            </ActionLink>
          )
        }
      />
      {myReport && myReportStatus && (
        <p className="activity-callout" role="status">
          <CircleAlert size={18} aria-hidden="true" />
          You reported this machine ({myReport.id}). Status: {caseStatusLabels[myReportStatus]}.
        </p>
      )}
      <div className="activity-detail-grid">
        <Panel className="activity-machine-card">
          <div className="activity-machine-illustration" aria-hidden="true">
            <div className="activity-machine-orbit" />
            {machineIcon(machine.type, 94)}
          </div>
          <div className="activity-machine-copy">
            <MachineBadge state={state} />
            <h2>
              {machine.capacityKg} kg {machine.type}
            </h2>
            <p>{description}</p>
            {runningEstimate && (
              <div className="activity-cycle-progress">
                <div className="activity-time-line">
                  <strong className="activity-figures">{countdown(runningEstimate.endsAt - ws.now)}</strong>
                  <span>estimated remaining</span>
                </div>
                <Progress
                  label="Estimated cycle progress"
                  value={elapsedPercent(runningEstimate.startedAt, runningEstimate.endsAt, ws.now)}
                />
              </div>
            )}
            <dl className="activity-facts">
              <div>
                <dt>Price per cycle</dt>
                <dd>{money(machine.price)}</dd>
              </div>
              <div>
                <dt>Last observed</dt>
                <dd>{ageLabel(ws.now, updateTime)}</dd>
              </div>
              <div>
                <dt>Status source</dt>
                <dd>{feed?.kind ?? 'Unconfirmed'}</dd>
              </div>
            </dl>
          </div>
        </Panel>
        <Panel className="activity-side-panel">
          <SectionHeading title="Your next step" />
          <div className="activity-actions">
            {tracking && (
              <ActionLink to={`${MY_LAUNDRY}?session=${encodeURIComponent(tracking.id)}`} variant="primary">
                View my session
              </ActionLink>
            )}
            {!tracking && state === 'in-use' && machine.supportsSession && cycle && (
              <Button type="button" variant="primary" onClick={() => openDialog('track')}>
                Track my laundry
              </Button>
            )}
            {(state === 'in-use' || state === 'unknown') && (
              <Button type="button" variant="secondary" onClick={() => openDialog('reminder')}>
                <Clock3 size={16} /> Set an estimated reminder
              </Button>
            )}
            {(state === 'in-use' || state === 'cycle-finished' || followed) && (
              <Button type="button" variant="secondary" aria-pressed={followed} onClick={followMachine}>
                {followed ? <BellRing size={16} /> : <Bell size={16} />}{' '}
                {followed ? 'Stop following availability' : 'Notify when available'}
              </Button>
            )}
            {state === 'available' ? (
              <ActionLink to={shopHref(shop.id)} variant="primary">
                <MapPin size={16} /> View shop
              </ActionLink>
            ) : (
              <ActionLink to={alternativesHref(machine)} variant="secondary">
                Find alternatives
              </ActionLink>
            )}
          </div>
          <div className="activity-location-block">
            <MapPin size={18} aria-hidden="true" />
            <div>
              <strong>{shop.name}</strong>
              <span>{shop.location}</span>
            </div>
          </div>
        </Panel>
      </div>
      {dialog && (
        <Dialog
          title={dialog === 'track' ? 'Track my laundry' : 'Set an estimated reminder'}
          description={
            dialog === 'track'
              ? 'Enter the code from your machine receipt.'
              : 'A personal timer reminds you to check the machine at the time you choose.'
          }
          onClose={() => setDialog(null)}
        >
          <form className="activity-form" onSubmit={saveTracking}>
            {dialog === 'track' ? (
              <Field label="Session code">
                <input
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value)
                    setError('')
                  }}
                  placeholder="e.g. LOOP-1234"
                  autoComplete="off"
                  autoFocus
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? trackingErrorId : undefined}
                  required
                  maxLength={32}
                />
              </Field>
            ) : (
              <Field label="Remind me in minutes" hint="Enter 1 to 180 minutes.">
                <input
                  type="number"
                  min={1}
                  max={180}
                  autoFocus
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? trackingErrorId : undefined}
                  required
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value)
                    setError('')
                  }}
                />
              </Field>
            )}
            {error && (
              <p className="activity-error" role="alert" id={trackingErrorId}>
                {error}
              </p>
            )}
            <div className="activity-form-actions">
              <Button type="button" variant="secondary" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                {dialog === 'track' ? 'Link session' : 'Set reminder'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function SessionCard({ tracking, focused, onStop }: { tracking: Tracking; focused: boolean; onStop: () => void }) {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const machine = ws.machines[tracking.machineId]
  const shop = machine ? ws.shops[machine.shopId] : undefined
  const active = activeTracking(tracking)
  const notifiedCompletion = tracking.completedAt !== undefined && tracking.kind === 'verified'
  const cycle = machine ? currentCycle(ws, machine) : undefined
  const estimatedTime =
    tracking.kind === 'reminder' ||
    (machine && machine.supportsTimer && machineState(ws, machine) === 'in-use' && cycle?.id === tracking.cycleId)
  const remaining = tracking.endsAt - ws.now

  if (!machine || !shop) return null

  function changeAlert(enabled: boolean) {
    const result = dispatch({ type: 'tracking-alerts', id: tracking.id, enabled })
    if (result.ok) flash(enabled ? 'In-app alert enabled' : 'In-app alert turned off')
    else flash(result.error, 'error')
  }

  return (
    <Panel
      className={`activity-session activity-accent-card${focused ? ' activity-focused' : ''}`}
      id={`session-${tracking.id}`}
    >
      <div className="activity-card-top">
        <div className="activity-card-identity">
          <span className="activity-icon">{machineIcon(machine.type)}</span>
          <div>
            <h3>{machine.label}</h3>
            <p>{shop.name}</p>
          </div>
        </div>
        <Badge tone={tracking.kind === 'verified' ? 'gold' : 'amber'}>
          {tracking.kind === 'verified' ? 'Verified session' : 'Estimated reminder'}
        </Badge>
      </div>
      {active ? (
        <div className="activity-session-content">
          <div className="activity-time-line activity-session-time">
            {estimatedTime && remaining > 0 ? (
              <>
                <strong className="activity-figures">{countdown(remaining)}</strong>
                <span>{tracking.kind === 'verified' ? 'estimated remaining' : 'until reminder'}</span>
              </>
            ) : (
              <strong className="activity-awaiting">
                {tracking.kind === 'verified' ? 'Awaiting machine update' : 'Timer due'}
              </strong>
            )}
          </div>
          {estimatedTime && (
            <Progress
              label={tracking.kind === 'verified' ? 'Estimated cycle progress' : 'Reminder progress'}
              value={elapsedPercent(tracking.startedAt, tracking.endsAt, ws.now)}
            />
          )}
          <dl className="activity-facts">
            <div>
              <dt>Started</dt>
              <dd>{fmtTime(tracking.startedAt)}</dd>
            </div>
            {estimatedTime && (
              <div>
                <dt>{tracking.kind === 'verified' ? 'Estimated finish' : 'Reminder time'}</dt>
                <dd>{fmtTime(tracking.endsAt)}</dd>
              </div>
            )}
          </dl>
          <label className="activity-switch-line">
            <span>
              <Bell size={16} aria-hidden="true" /> In-app{' '}
              {tracking.kind === 'verified' ? 'completion alert' : 'reminder alert'}
            </span>
            <input
              className="activity-switch"
              type="checkbox"
              checked={tracking.alerts}
              onChange={(event) => changeAlert(event.target.checked)}
            />
          </label>
        </div>
      ) : (
        <div className="activity-session-result">
          <Badge tone={notifiedCompletion ? 'green' : 'neutral'}>
            {notifiedCompletion
              ? 'Cycle finished'
              : tracking.completedAt !== undefined
                ? 'Reminder due'
                : 'Tracking stopped'}
          </Badge>
          <p>
            {notifiedCompletion
              ? 'Collect your laundry from the machine.'
              : tracking.completedAt !== undefined
                ? 'Check the machine at the shop.'
                : 'Your tracking for this machine has ended.'}
          </p>
          <span className="activity-caption">
            {fmtDate(tracking.completedAt ?? tracking.stoppedAt ?? tracking.startedAt)}
          </span>
        </div>
      )}
      <div className="activity-card-footer">
        {notifiedCompletion && machine.type === 'washer' && (
          <ActionLink to={`${shopHref(shop.id)}?type=dryer&state=available`} variant="primary">
            <Wind size={16} /> Find a free dryer
          </ActionLink>
        )}
        <ActionLink to={machineHref(machine)} variant="secondary">
          View machine
        </ActionLink>
        <ActionLink to={reportHref(machine)} variant="ghost">
          Report issue
        </ActionLink>
        {active && (
          <Button type="button" variant="ghost" onClick={onStop}>
            Stop tracking
          </Button>
        )}
      </div>
    </Panel>
  )
}

export function MyLaundry() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<'active' | 'history'>('active')
  const [stop, setStop] = useState<string>()
  const focused = ws.tracking[params.get('session') ?? '']
  const tab = focused ? (activeTracking(focused) ? 'active' : 'history') : view
  const sessions = Object.values(ws.tracking).sort((a, b) => b.startedAt - a.startedAt)
  const active = sessions.filter(activeTracking)
  const history = sessions.filter((session) => !activeTracking(session))
  const finished = history.filter(
    (session) => session.completedAt !== undefined && ws.now - session.completedAt < 30 * ONE_MINUTE,
  )

  function selectTab(next: 'active' | 'history') {
    setParams({}, { replace: true })
    setView(next)
  }

  function stopSession() {
    if (!stop) return
    const result = dispatch({ type: 'stop-tracking', id: stop })
    if (result.ok) {
      setStop(undefined)
      flash('Tracking stopped')
    } else flash(result.error, 'error')
  }

  return (
    <div className="activity-page">
      <Cover>
        <PageHeader
          title="My Laundry"
          description="Track a wash, check a drop-off or follow a repair."
          actions={
            <ActionLink to="/customer/explore" variant="secondary">
              Find laundry
            </ActionLink>
          }
        />
      </Cover>
      <LaundryTabs current="cycles" />
      <div className="activity-tabs" role="group" aria-label="Session history">
        <button type="button" aria-pressed={tab === 'active'} onClick={() => selectTab('active')}>
          Active <span>{active.length}</span>
        </button>
        <button type="button" aria-pressed={tab === 'history'} onClick={() => selectTab('history')}>
          History <span>{history.length}</span>
        </button>
      </div>
      {tab === 'active' && active.length === 0 && finished.length === 0 && (
        <EmptyState
          icon={<WashingMachine />}
          title="No active laundry sessions"
          description="Open your shop, choose your machine, then enter your receipt code or set a reminder."
          action={<ActionLink to="/customer/explore">Find your shop</ActionLink>}
        />
      )}
      {tab === 'active' && active.length > 0 && (
        <div className="activity-card-grid">
          {active.map((session) => (
            <SessionCard
              key={session.id}
              tracking={session}
              focused={focused?.id === session.id}
              onStop={() => setStop(session.id)}
            />
          ))}
        </div>
      )}
      {tab === 'active' && finished.length > 0 && (
        <section className="activity-section">
          <SectionHeading title="Recently finished" />
          <div className="activity-card-grid">
            {finished.map((session) => (
              <SessionCard
                key={session.id}
                tracking={session}
                focused={false}
                onStop={() => setStop(session.id)}
              />
            ))}
          </div>
        </section>
      )}
      {tab === 'history' &&
        (history.length ? (
          <div className="activity-card-grid">
            {history.map((session) => (
              <SessionCard
                key={session.id}
                tracking={session}
                focused={focused?.id === session.id}
                onStop={() => setStop(session.id)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Clock3 />}
            title="No session history yet"
            description="Completed reminders and sessions appear here."
          />
        ))}
      {stop && (
        <Dialog
          title="Stop tracking this session?"
          description="This stops your reminder without affecting the machine."
          onClose={() => setStop(undefined)}
        >
          <div className="activity-form-actions">
            <Button type="button" variant="secondary" onClick={() => setStop(undefined)}>
              Keep tracking
            </Button>
            <Button type="button" variant="danger" onClick={stopSession}>
              Stop tracking
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

const counterTones = { open: 'green', closed: 'neutral', paused: 'amber', full: 'red', cutoff: 'amber' } as const
const ticketTones = {
  waiting: 'amber',
  called: 'gold',
  serving: 'gold',
  'handed-over': 'green',
  cancelled: 'neutral',
  'no-show': 'neutral',
} as const

function counterMessage(status: CounterState, nextOpening: string | null) {
  switch (status) {
    case 'closed':
      return nextOpening
        ? `Next opening ${nextOpening}.`
        : 'Check the weekly counter schedule for another opening.'
    case 'paused':
      return 'Staff have paused new tickets.'
    case 'full':
      return 'All queue places are currently taken.'
    case 'cutoff':
      return 'This counter has stopped taking new tickets for the current shift.'
    case 'open':
      return 'Staff are accepting tickets.'
  }
}

function customerTickets(ws: Workspace) {
  return Object.values(ws.tickets)
    .filter((ticket) => ticket.customerId === CUSTOMER_ID)
    .sort((a, b) => b.joinedAt - a.joinedAt || b.id.localeCompare(a.id))
}

function approximateWait(minutes: number | null) {
  return minutes === null ? '—' : minutes ? `~${minutesLabel(minutes)}` : 'No wait'
}

function CounterCard({ shop, activeTicket }: { shop: Shop; activeTicket?: QueueTicket }) {
  const ws = useWorkspace((state) => state.ws)
  const counter = shop.counter
  if (!counter) return null
  const info = getQueueInfo(ws, shop)
  const hours = getHoursInfo(counter.hours, ws.now)
  const prices = counter.services.map((service) => service.pricePerBag)
  return (
    <Panel className="activity-counter-card">
      <Link className="counter-photo" to={`${DROP_OFF}/${shop.id}`} tabIndex={-1} aria-hidden="true">
        <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
      </Link>
      <div className="activity-card-top">
        <h3>{shop.name}</h3>
        <Badge tone={counterTones[info.status]}>{counterStateLabels[info.status]}</Badge>
      </div>
      <p className="counter-line">
        {prices.length > 0 && `From ${money(Math.min(...prices))} a bag · `}
        {shop.area} · {shop.distanceKm.toFixed(1)} km
      </p>
      <p className="counter-line counter-hours" data-open={hours.open}>
        <Clock3 size={16} aria-hidden="true" />
        {info.status === 'open' ? hours.label : counterMessage(info.status, info.nextOpening)}
      </p>
      <ul className="activity-counter-services" aria-label="Services">
        {counter.services.map((service) => (
          <li key={service.id}>
            {service.id === 'dry-fold' ? <Wind size={15} aria-hidden="true" /> : <WashingMachine size={15} aria-hidden="true" />}
            {service.name}
          </li>
        ))}
      </ul>
      <div className="activity-card-footer">
        <ActionLink to={`${DROP_OFF}/${shop.id}`} variant="secondary">
          View service
        </ActionLink>
        {info.status === 'open' && !activeTicket && (
          <ActionLink to={`${DROP_OFF}/${shop.id}?join=1`} variant="primary">
            Join queue
          </ActionLink>
        )}
        {activeTicket?.shopId === shop.id && (
          <ActionLink to={`${MY_QUEUE}?ticket=${encodeURIComponent(activeTicket.id)}`} variant="primary">
            View ticket
          </ActionLink>
        )}
      </div>
    </Panel>
  )
}

export function DropOffServices() {
  const ws = useWorkspace((state) => state.ws)
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const searchWords = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const phone = useMediaQuery(phoneLayout)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filtersId = useId()
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [service, setService] = useState('')
  const [sort, setSort] = useState('wait')
  const counters = Object.values(ws.shops)
    .filter((shop) => shop.counter)
    .map((shop) => ({ shop, info: getQueueInfo(ws, shop) }))
  const open = counters.filter(({ info }) => info.status === 'open')
  const estimates = open.flatMap(({ info }) => (info.etaMinutes === null ? [] : [info.etaMinutes]))
  const average = estimates.length
    ? Math.round(estimates.reduce((sum, value) => sum + value, 0) / estimates.length)
    : null
  const active = customerTickets(ws).find(isActiveTicket)
  const options = Array.from(
    new Set(counters.flatMap(({ shop }) => shop.counter?.services.map((item) => item.name) ?? [])),
  ).sort()
  const shown = counters
    .filter(
      ({ shop, info }) =>
        searchWords.every((word) => (shop.name + ' ' + shop.area + ' ' + shop.location).toLowerCase().includes(word)) &&
        (!onlyOpen || info.status === 'open') &&
        (!service || shop.counter?.services.some((item) => item.name === service)),
    )
    .sort((a, b) =>
      sort === 'distance'
        ? a.shop.distanceKm - b.shop.distanceKm
        : (a.info.etaMinutes ?? Infinity) - (b.info.etaMinutes ?? Infinity) ||
          a.shop.distanceKm - b.shop.distanceKm,
    )

  function updateSearch(value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set('q', value)
      else next.delete('q')
      return next
    }, { replace: true })
  }

  function resetFilters() {
    setOnlyOpen(false)
    setService('')
  }

  const nearestOpen = [...open].sort((a, b) => a.shop.distanceKm - b.shop.distanceKm)[0]?.shop
  const heading = (
    <PageHeader
      title="Drop-off services"
      description="Choose a shop and join the queue to leave your laundry with staff."
      actions={
        <ActionLink to={MY_QUEUE} variant="secondary">
          <Ticket size={16} /> My queue
        </ActionLink>
      }
    />
  )
  const search = (
    <div className="browse-search-row">
      <BrowseSearch
        label="Search drop-off counters"
        placeholder="Shop name or area"
        value={query}
        onChange={updateSearch}
      />
      <Button onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen} aria-controls={filtersId}>
        <SlidersHorizontal size={17} aria-hidden="true" /> <span>Filters</span>
      </Button>
    </div>
  )

  return (
    <div className="activity-page browse-page">
      {phone ? (
        <Cover edge="wave">
          {heading}
          {search}
          <Link
            className="cover-quote"
            to={active ? `${MY_QUEUE}?ticket=${encodeURIComponent(active.id)}` : nearestOpen ? `${DROP_OFF}/${nearestOpen.id}` : MY_QUEUE}
          >
            <strong>Drop the bag, keep your day</strong>
            <span>
              {active ? `Ticket ${active.id}` : nearestOpen ? 'See the nearest counter' : 'Counters are closed right now'}
              <i>
                <ArrowRight size={14} strokeWidth={2.6} aria-hidden="true" />
              </i>
            </span>
            <img src="/art/bag-light.webp" width={330} height={420} alt="" />
          </Link>
        </Cover>
      ) : (
        heading
      )}
      <Panel className="browse-controls">
        {!phone && search}
        {!filtersOpen && (onlyOpen || service) && (
          <div className="split">
            <p className="browse-filter-summary">{[onlyOpen && 'Accepting tickets', service].filter(Boolean).join(' · ')}</p>
            <Button variant="ghost" onClick={resetFilters}>Clear filters</Button>
          </div>
        )}
        <FilterOptions
          id={filtersId}
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          action={`Show ${shown.length} ${shown.length === 1 ? 'counter' : 'counters'}`}
        >
          <div className="activity-filter-bar">
            <label className="activity-open-filter">
              <input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />{' '}
              Accepting tickets
            </label>
            <Field label="Service">
              <select value={service} onChange={(event) => setService(event.target.value)}>
                <option value="">All services</option>
                {options.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </Field>
            {(onlyOpen || service) && <Button variant="ghost" onClick={resetFilters}>Clear filters</Button>}
          </div>
        </FilterOptions>
      </Panel>
      <div className="dropoff-browse-results split">
        <div>
          <p role="status"><strong>{shown.length}</strong> {shown.length === 1 ? 'counter' : 'counters'}</p>
          <p className="browse-filter-summary">
            {open.length} open of {counters.length} · Average wait {approximateWait(average)}
          </p>
          {active && (
            <Link to={`${MY_QUEUE}?ticket=${encodeURIComponent(active.id)}`} className="text-link">
              Active ticket {active.id} <ChevronRight size={16} aria-hidden="true" />
            </Link>
          )}
        </div>
        <select aria-label="Sort drop-off counters" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="wait">Shortest wait</option>
          <option value="distance">Nearest</option>
        </select>
      </div>
      {shown.length ? (
        <div className="activity-card-grid">
          {shown.map(({ shop }) => (
            <CounterCard key={shop.id} shop={shop} activeTicket={active} />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No counters match"
          description="Try a different shop name or area, or change your filters."
          action={
            <Button
              type="button"
              onClick={() => {
                resetFilters()
                updateSearch('')
              }}
            >
              Show all counters
            </Button>
          }
        />
      )}
    </div>
  )
}

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const mytDayFormatter = new Intl.DateTimeFormat('en-MY', { weekday: 'long', timeZone: 'Asia/Kuala_Lumpur' })
const clockTextFormatter = new Intl.DateTimeFormat('en-MY', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
})

function clockText(value: string) {
  const [hour, minute] = value.split(':').map(Number)
  return clockTextFormatter.format(Date.UTC(2026, 0, 1, hour, minute))
}

function CounterSchedule({ hours, now }: { hours: WeeklyHours; now: number }) {
  const today = mytDayFormatter.format(now)
  return (
    <dl className="activity-schedule">
      {[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const period = hours[day]
        return (
          <div key={day} className={weekdays[day] === today ? 'activity-today' : undefined}>
            <dt>{weekdays[day]}</dt>
            <dd>{period ? `${clockText(period.open)} – ${clockText(period.close)}` : 'Closed'}</dd>
          </div>
        )
      })}
    </dl>
  )
}

export function DropOffDetail() {
  const { shopId } = useParams()
  const [params, setParams] = useSearchParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const navigate = useNavigate()
  const [serviceId, setServiceId] = useState('')
  const [bagCount, setBagCount] = useState('1')
  const [note, setNote] = useState('')
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const shop = shopId ? ws.shops[shopId] : undefined
  const counter = shop?.counter
  if (!shop || !counter)
    return (
      <EmptyState
        icon={<Users />}
        title="Staffed counter not found"
        description="Choose a branch that offers staffed drop-off."
        action={<ActionLink to={DROP_OFF}>Browse drop-off services</ActionLink>}
      />
    )

  const info = getQueueInfo(ws, shop)
  const active = customerTickets(ws).find(isActiveTicket)
  const chosen = counter.services.find((service) => service.id === serviceId) ?? counter.services[0]
  const showJoin = params.get('join') === '1'
  const eligible = !active && info.status === 'open' && !!chosen

  function openForm() {
    setReview(false)
    setError('')
    setParams({ join: '1' }, { replace: true })
  }

  function closeForm() {
    setReview(false)
    setError('')
    setParams({}, { replace: true })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const bags = Number(bagCount)
    if (!shop || !chosen || !Number.isInteger(bags) || bags < 1 || bags > 12) {
      setError('Choose a service and enter a whole number of bags from 1 to 12.')
      return
    }
    if (!review) {
      setReview(true)
      return
    }
    if (busy.current) return
    busy.current = true
    const result = dispatch({ type: 'join-queue', shopId: shop.id, serviceId: chosen.id, bags, note: note.trim() })
    busy.current = false
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigate(result.id ? `${MY_QUEUE}?ticket=${encodeURIComponent(result.id)}` : MY_QUEUE, {
      replace: true,
      state: { joined: true },
    })
  }

  return (
    <div className="activity-page">
      <PageHeader
        title={shop.name}
        description={`${shop.location} · Staffed drop-off`}
        back={{ to: DROP_OFF, label: 'Drop-off services' }}
        actions={
          <ActionLink to={shopHref(shop.id)} variant="secondary">
            View laundromat
          </ActionLink>
        }
      />
      <div className="activity-detail-grid dropoff-detail">
        <div className="activity-section-stack">
          <Panel className="activity-content-panel">
            <SectionHeading
              title="Services"
              description="Hand your laundry to staff at the counter. Payment is at the shop."
            />
            <div className="activity-service-list">
              {counter.services.map((service) => (
                <div key={service.id}>
                  <div className="activity-card-identity">
                    <span className="activity-icon">
                      <WashingMachine size={19} aria-hidden="true" />
                    </span>
                    <h3>{service.name}</h3>
                  </div>
                  <strong>
                    {money(service.pricePerBag)} <small>/ bag</small>
                  </strong>
                </div>
              ))}
            </div>
          </Panel>
          <Panel className="activity-content-panel">
            <SectionHeading title="Staffed counter hours" description="Malaysia time" />
            <CounterSchedule hours={counter.hours} now={ws.now} />
          </Panel>
        </div>
        <Panel className="activity-side-panel activity-accent-card">
          <div className="activity-card-top">
            <span className="activity-icon">
              <Ticket size={22} aria-hidden="true" />
            </span>
            <Badge tone={counterTones[info.status]}>{counterStateLabels[info.status]}</Badge>
          </div>
          <SectionHeading title="Drop-off queue" description={counterMessage(info.status, info.nextOpening)} />
          <dl className="activity-counter-stats">
            <div>
              <dt>Waiting</dt>
              <dd>{info.waiting}</dd>
            </div>
            <div>
              <dt>Estimated counter wait</dt>
              <dd>{approximateWait(info.etaMinutes)}</dd>
            </div>
          </dl>
          <p className="activity-counter-note">
            This wait is for handing laundry to staff. Please arrive before your ticket is called.
          </p>
          {counter.cutoffMinutes > 0 && (
            <p className="activity-counter-note">
              New tickets close {minutesLabel(counter.cutoffMinutes)} before the counter closes.
            </p>
          )}
          <div className="activity-actions">
            {active ? (
              <ActionLink to={`${MY_QUEUE}?ticket=${encodeURIComponent(active.id)}`} variant="primary">
                View active ticket
              </ActionLink>
            ) : eligible ? (
              <Button type="button" variant="primary" onClick={openForm}>
                Join queue
              </Button>
            ) : (
              <>
                <ActionLink to={DROP_OFF} variant="secondary">
                  Find another counter
                </ActionLink>
                {shopMachines(ws, shop.id).length > 0 && (
                  <ActionLink to={`${shopHref(shop.id)}?state=available`} variant="secondary">
                    <WashingMachine size={16} /> Wash it yourself here
                  </ActionLink>
                )}
              </>
            )}
          </div>
        </Panel>
      </div>
      {showJoin && (
        <Dialog
          title={review ? 'Review your ticket' : 'Join drop-off queue'}
          description={shop.name}
          onClose={closeForm}
        >
          {!review && !eligible ? (
            <div className="activity-form">
              <p className="activity-error" role="alert">
                {active
                  ? `You already have an active ticket, ${active.id}.`
                  : counterMessage(info.status, info.nextOpening)}
              </p>
              <div className="activity-form-actions">
                <Button type="button" variant="secondary" onClick={closeForm}>
                  Close
                </Button>
                <ActionLink to={active ? MY_QUEUE : DROP_OFF}>
                  {active ? 'My queue' : 'Find another counter'}
                </ActionLink>
              </div>
            </div>
          ) : (
            <form className="activity-form" onSubmit={submit}>
              {review && chosen ? (
                <div className="activity-review">
                  <dl className="activity-facts">
                    <div>
                      <dt>Service</dt>
                      <dd>{chosen.name}</dd>
                    </div>
                    <div>
                      <dt>Approximate load</dt>
                      <dd>
                        {bagCount} {Number(bagCount) === 1 ? 'bag' : 'bags'}
                      </dd>
                    </div>
                    <div>
                      <dt>Estimated counter wait</dt>
                      <dd>{approximateWait(info.etaMinutes)}</dd>
                    </div>
                  </dl>
                  {note.trim() && <p>{note.trim()}</p>}
                  <p className="activity-caption">Be present when called. Pay at the shop.</p>
                </div>
              ) : (
                <>
                  <Field label="Service">
                    <select
                      required
                      value={chosen?.id ?? ''}
                      onChange={(event) => setServiceId(event.target.value)}
                    >
                      {counter.services.map((service) => (
                        <option value={service.id} key={service.id}>
                          {service.name} · {money(service.pricePerBag)}/bag
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Approximate bag count">
                    <input
                      type="number"
                      min={1}
                      max={12}
                      required
                      value={bagCount}
                      onChange={(event) => setBagCount(event.target.value)}
                    />
                  </Field>
                  <Field label="Note (optional)">
                    <textarea
                      rows={2}
                      value={note}
                      maxLength={160}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="e.g. One bag of bedding"
                    />
                  </Field>
                </>
              )}
              {error && (
                <p className="activity-error" role="alert">
                  {error}
                </p>
              )}
              <div className="activity-form-actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={
                    review
                      ? () => {
                          setReview(false)
                          setError('')
                        }
                      : closeForm
                  }
                >
                  {review ? 'Edit details' : 'Cancel'}
                </Button>
                <Button type="submit" variant="primary">
                  {review ? 'Confirm and join' : 'Review ticket'}
                </Button>
              </div>
            </form>
          )}
        </Dialog>
      )}
    </div>
  )
}

function TicketCard({ ticket, onCancel }: { ticket: QueueTicket; onCancel: () => void }) {
  const ws = useWorkspace((state) => state.ws)
  const shop = ws.shops[ticket.shopId]
  if (!shop) return null
  const info = getQueueInfo(ws, shop)
  const progress = getTicketProgress(ws, ticket)
  const queueUpdatedAt = getQueue(ws, shop.id).reduce((latest, entry) => Math.max(latest, entry.updatedAt), ticket.updatedAt)
  return (
    <Panel className="activity-ticket">
      <div className="activity-ticket-main">
        <div className="activity-ticket-branch">
          <MapPin size={17} aria-hidden="true" /> {shop.name}
        </div>
        <strong className="activity-ticket-id">{ticket.id}</strong>
        <div className="activity-ticket-service">
          {ticket.serviceName} · {ticket.bags} {ticket.bags === 1 ? 'bag' : 'bags'}
        </div>
        <div className="activity-ticket-actions">
          <ActionLink to={`${DROP_OFF}/${shop.id}`} variant="secondary">
            View counter
          </ActionLink>
          {(ticket.status === 'waiting' || ticket.status === 'called') && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel ticket
            </Button>
          )}
        </div>
      </div>
      <div className="activity-ticket-status" aria-live="polite">
        <div className="ticket-steps" aria-hidden="true">
          {(['waiting', 'called', 'serving'] as const).map((step, index, steps) => (
            <i key={step} data-on={index <= steps.indexOf(ticket.status as (typeof steps)[number])} />
          ))}
        </div>
        <Badge tone={ticketTones[ticket.status]}>{ticketStatusLabels[ticket.status]}</Badge>
        {ticket.status === 'waiting' ? (
          <>
            <dl className="activity-counter-stats">
              <div>
                <dt>People ahead</dt>
                <dd>{progress.ahead}</dd>
              </div>
              <div>
                <dt>Estimated counter wait</dt>
                <dd>{approximateWait(progress.etaMinutes)}</dd>
              </div>
            </dl>
            <p>Keep this ticket handy and be at the counter when called.</p>
          </>
        ) : (
          <p className="activity-callout">
            <BellRing size={18} aria-hidden="true" />
            {ticket.status === 'called'
              ? 'It’s your turn. Show this ticket to the counter staff.'
              : 'Staff are registering your laundry.'}
          </p>
        )}
        {info.status === 'closed' || info.status === 'cutoff' ? (
          <p>Intake has closed. Staff will still serve your accepted ticket.</p>
        ) : null}
        {info.status === 'paused' && <p>New tickets are paused. Staff will still serve your accepted ticket.</p>}
        <span className="activity-caption">Queue updated {fmtTime(queueUpdatedAt)}</span>
      </div>
    </Panel>
  )
}

function OrderCard({ order, shop }: { order: DropOffOrder; shop: Shop | undefined }) {
  return (
    <Panel className="activity-order-card">
      <div className="activity-card-top">
        <div className="activity-card-identity">
          <span className="activity-icon">
            <ClipboardList size={19} aria-hidden="true" />
          </span>
          <div>
            <h3>{order.id}</h3>
            <p>
              {shop?.name ?? 'Drop-off counter'} · Ticket {order.ticketId}
            </p>
          </div>
        </div>
        <Badge tone={order.status === 'ready' || order.status === 'collected' ? 'green' : 'gold'}>
          {orderStatusLabels[order.status]}
        </Badge>
      </div>
      <p className="activity-order-info">
        {order.serviceName} · {order.bags} {order.bags === 1 ? 'bag' : 'bags'} · Received{' '}
        {fmtDate(order.createdAt)}
      </p>
    </Panel>
  )
}

export function MyQueue() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const location = useLocation()
  const [params] = useSearchParams()
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const tickets = customerTickets(ws)
  const active = tickets.find(isActiveTicket)
  const previous = tickets.filter((ticket) => !isActiveTicket(ticket))
  const orders = Object.values(ws.orders)
    .filter((order) => order.customerId === CUSTOMER_ID)
    .sort((a, b) => b.createdAt - a.createdAt)
  const selected = params.get('ticket')
  const hasHistory = previous.length > 0 || orders.length > 0

  function cancel() {
    if (!active) return
    const result = dispatch({ type: 'cancel-own-ticket', id: active.id })
    if (result.ok) {
      setCancelling(false)
      flash('Ticket cancelled')
    } else setError(result.error)
  }

  return (
    <div className="activity-page">
      <Cover>
        <PageHeader
          title="My Laundry"
          description="Track a wash, check a drop-off or follow a repair."
          actions={!active && hasHistory && (
            <ActionLink to={DROP_OFF} variant="secondary">
              Browse counters
            </ActionLink>
          )}
        />
      </Cover>
      <LaundryTabs current="drop-off" />
      {active && location.state?.joined && (
        <div className="activity-confirmation" role="status">
          <Check size={18} aria-hidden="true" />
          <span>
            <strong>Ticket confirmed.</strong> You’ve joined the queue at{' '}
            {ws.shops[active.shopId]?.name ?? 'the counter'}.
          </span>
        </div>
      )}
      {active && (
        <TicketCard
          ticket={active}
          onCancel={() => {
            setError('')
            setCancelling(true)
          }}
        />
      )}
      {!active && !hasHistory && (
        <EmptyState
          icon={<Ticket />}
          title="No active ticket"
          description="Choose an open counter to join a drop-off queue."
          action={<ActionLink to={DROP_OFF}>Browse drop-off services</ActionLink>}
        />
      )}
      {orders.length > 0 && (
        <section className="activity-section">
          <SectionHeading title="Drop-off receipts" />
          <div className="activity-card-grid">
            {orders.map((order) => (
              <OrderCard key={order.id} order={order} shop={ws.shops[order.shopId]} />
            ))}
          </div>
        </section>
      )}
      {previous.length > 0 && (
        <section className="activity-section">
          <SectionHeading title="Previous tickets" />
          <Panel className="activity-table-panel">
            <ScrollRegion label="Previous tickets">
              <table className="table activity-table">
                <thead>
                  <tr>
                    <th scope="col">Ticket</th>
                    <th scope="col">Counter</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {previous.map((ticket) => (
                    <tr key={ticket.id} className={ticket.id === selected ? 'activity-selected-row' : undefined}>
                      <td>
                        <strong>{ticket.id}</strong>
                        {ticket.reason && <span className="activity-caption activity-block">{ticket.reason}</span>}
                      </td>
                      <td>
                        <Link to={`${DROP_OFF}/${ticket.shopId}`}>
                          {ws.shops[ticket.shopId]?.name ?? 'Drop-off counter'}
                        </Link>
                      </td>
                      <td>{fmtDate(ticket.joinedAt)}</td>
                      <td>
                        <Badge tone={ticketTones[ticket.status]}>{ticketStatusLabels[ticket.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </Panel>
        </section>
      )}
      {cancelling && (
        <Dialog
          title="Cancel this queue ticket?"
          description="Your place will be released. You can join again if the counter is accepting tickets."
          onClose={() => setCancelling(false)}
        >
          {error && (
            <p className="activity-error" role="alert">
              {error}
            </p>
          )}
          <div className="activity-form-actions">
            <Button type="button" variant="secondary" onClick={() => setCancelling(false)}>
              Keep ticket
            </Button>
            <Button type="button" variant="danger" onClick={cancel}>
              Cancel ticket
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

const faultCategories = [
  'Not starting',
  'Door error',
  'Leakage',
  'Unusual noise',
  'Payment issue',
  'Incorrect status',
  'Smoke or electrical hazard',
  'Other',
]

async function makePhotoPreview(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG or WebP photo under 5 MB.')
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened. Try a different image.')
  })
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The photo preview is unavailable in this browser.')
    for (const [maxEdge, quality] of [
      [520, 0.78],
      [400, 0.68],
      [280, 0.58],
    ]) {
      const scale = Math.min(1, maxEdge / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const preview = canvas.toDataURL('image/jpeg', quality)
      if (preview.length <= 64_000) return preview
    }
    throw new Error('This photo is too large to upload. Take a closer photo or continue without it.')
  } finally {
    image.close()
  }
}

export function NewReport() {
  const [params] = useSearchParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const navigate = useNavigate()
  const initialMachine = ws.machines[params.get('machine') ?? params.get('machineId') ?? '']
  const initialShop = ws.shops[params.get('shop') ?? params.get('shopId') ?? initialMachine?.shopId ?? '']
  const [shopId, setShopId] = useState(initialShop?.id ?? '')
  const [machineId, setMachineId] = useState(
    initialMachine?.shopId === initialShop?.id ? (initialMachine?.id ?? '') : '',
  )
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [photo, setPhoto] = useState<string>()
  const [photoError, setPhotoError] = useState('')
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const reviewTitle = useRef<HTMLHeadingElement>(null)
  const photoVersion = useRef(0)
  const submitLock = useRef(false)
  const photoId = useId()
  const shop = ws.shops[shopId]
  const machine = ws.machines[machineId]
  const shops = Object.values(ws.shops).sort((a, b) => a.name.localeCompare(b.name))
  const machines = shop ? shopMachines(ws, shop.id) : []

  useEffect(() => {
    if (review) reviewTitle.current?.focus()
  }, [review])

  async function attachPhoto(file: File | undefined) {
    if (!file) return
    const version = ++photoVersion.current
    setLoadingPhoto(true)
    setPhotoError('')
    setPhoto(undefined)
    try {
      const preview = await makePhotoPreview(file)
      if (version === photoVersion.current) setPhoto(preview)
    } catch (failure) {
      if (version === photoVersion.current) {
        setPhotoError(failure instanceof Error ? failure.message : 'Choose a different photo.')
        if (inputRef.current) inputRef.current.value = ''
      }
    } finally {
      if (version === photoVersion.current) setLoadingPhoto(false)
    }
  }

  function removePhoto() {
    photoVersion.current += 1
    setPhoto(undefined)
    setLoadingPhoto(false)
    setPhotoError('')
    if (inputRef.current) inputRef.current.value = ''
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!shop || !machine || machine.shopId !== shop.id || !category || description.trim().length < 4) {
      setError('Choose the laundromat, machine and category. Describe the issue in at least four characters.')
      return
    }
    if (!review) {
      setReview(true)
      return
    }
    if (submitLock.current) return
    submitLock.current = true
    const result = dispatch({
      type: 'submit-report',
      machineId: machine.id,
      category,
      description: description.trim(),
      photo,
    })
    if (!result.ok) {
      submitLock.current = false
      setError(result.error)
      return
    }
    navigate(result.id ? `${REPORTS}/${encodeURIComponent(result.id)}` : REPORTS, {
      replace: true,
      state: { submitted: true },
    })
  }

  return (
    <div className="activity-page">
      <PageHeader
        title="Report a machine issue"
        description="Send the details to the laundromat operator for review."
        back={{ to: REPORTS, label: 'My Laundry · Reports' }}
      />
      <Panel className="activity-report-form-panel">
        <form className="activity-form" onSubmit={submit}>
          {review ? (
            <>
              <h2 tabIndex={-1} ref={reviewTitle}>
                Review report
              </h2>
              <div className="activity-review">
                <dl className="activity-facts">
                  <div>
                    <dt>Laundromat</dt>
                    <dd>{shop?.name}</dd>
                  </div>
                  <div>
                    <dt>Machine</dt>
                    <dd>{machine?.label}</dd>
                  </div>
                  <div>
                    <dt>Issue category</dt>
                    <dd>{category}</dd>
                  </div>
                </dl>
                <p className="activity-text-wrap">{description.trim()}</p>
                {photo && <img className="activity-photo" src={photo} alt="Selected photo of the machine issue" />}
              </div>
            </>
          ) : (
            <>
              <h2>Issue details</h2>
              <div className="activity-form-grid">
                <Field label="Laundromat">
                  <select
                    required
                    value={shopId}
                    onChange={(event) => {
                      setShopId(event.target.value)
                      setMachineId('')
                      setError('')
                    }}
                  >
                    <option value="">Select a laundromat</option>
                    {shops.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Machine">
                  <select
                    required
                    value={machineId}
                    disabled={!shopId}
                    onChange={(event) => {
                      setMachineId(event.target.value)
                      setError('')
                    }}
                  >
                    <option value="">Select a machine</option>
                    {machines.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label} · {item.capacityKg} kg
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Issue category">
                <select
                  required
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value)
                    setError('')
                  }}
                >
                  <option value="">Select a category</option>
                  {faultCategories.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </Field>
              <Field label="Describe the issue" hint="Include what happened and any error shown on the machine.">
                <textarea
                  placeholder="e.g. The display shows an error after pressing Start…"
                  required
                  minLength={4}
                  maxLength={1000}
                  rows={5}
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value)
                    setError('')
                  }}
                />
              </Field>
              <div className="activity-photo-field">
                <label htmlFor={photoId}>
                  <Camera size={17} aria-hidden="true" /> Photo (optional)
                </label>
                <input
                  id={photoId}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  ref={inputRef}
                  onChange={(event) => void attachPhoto(event.target.files?.[0])}
                />
                {loadingPhoto && (
                  <p className="activity-caption" role="status">
                    Preparing preview…
                  </p>
                )}
                {photoError && (
                  <p className="activity-error" role="alert">
                    {photoError}
                  </p>
                )}
                {photo && (
                  <div className="activity-photo-preview">
                    <img className="activity-photo" src={photo} alt="Selected photo of the machine issue" />
                    <Button type="button" variant="ghost" onClick={removePhoto}>
                      Remove photo
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
          {category === 'Smoke or electrical hazard' && (
            <p className="activity-warning" role="alert">
              <CircleAlert size={19} aria-hidden="true" /> Stop using the equipment and notify on-site staff
              immediately.
            </p>
          )}
          {error && (
            <p className="activity-error" role="alert">
              {error}
            </p>
          )}
          <div className="activity-form-actions">
            {review ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setReview(false)
                  setError('')
                }}
              >
                Edit details
              </Button>
            ) : (
              <ActionLink to={machine ? machineHref(machine) : REPORTS} variant="secondary">
                Cancel
              </ActionLink>
            )}
            <Button type="submit" variant="primary" disabled={loadingPhoto}>
              {review ? 'Submit report' : 'Review report'}
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  )
}

const caseTones = {
  pending: 'amber',
  investigating: 'gold',
  progress: 'gold',
  verification: 'violet',
  resolved: 'green',
  duplicate: 'neutral',
  unconfirmed: 'neutral',
} as const

function reportGroup(status: MaintenanceCase['status'] | undefined) {
  if (!status || status === 'pending') return 'pending'
  if (status === 'resolved') return 'resolved'
  if (status === 'duplicate' || status === 'unconfirmed') return 'closed'
  return 'active'
}

function ReportDetail({ report, submitted }: { report: FaultReport; submitted: boolean }) {
  const ws = useWorkspace((state) => state.ws)
  const shop = ws.shops[report.shopId]
  const machine = ws.machines[report.machineId]
  const { original, current } = linkedReportCase(ws, report)
  const status = current?.status ?? 'pending'
  const duplicate = original?.status === 'duplicate'
  const items = [
    {
      at: report.createdAt,
      label: 'Report submitted',
      publicNote: 'Your report was sent to the laundromat operator.',
    },
    ...(duplicate
      ? original.timeline.filter(
          (event) => event.at >= report.createdAt && (event.publicNote || /duplicat|link/i.test(event.label)),
        )
      : []),
    ...(current?.timeline.filter(
      (event) =>
        event.label !== 'Report received' &&
        (event.publicNote || /investigat|repair|verif|resolv|review|restrict|closed|progress/i.test(event.label)),
    ) ?? []),
  ].sort((a, b) => a.at - b.at)

  return (
    <div className="activity-page">
      <PageHeader
        title={`Report ${report.id}`}
        description={`${shop?.name ?? 'Laundromat'} · ${machine?.label ?? 'Machine report'}`}
        back={{ to: REPORTS, label: 'My Laundry · Reports' }}
        actions={
          <>
            {machine && status !== 'resolved' && (
              <ActionLink to={alternativesHref(machine)} variant={submitted ? 'primary' : 'secondary'}>
                Find another {machine.type}
              </ActionLink>
            )}
            {shop && (
              <ActionLink to={shopHref(shop.id)} variant="secondary">
                Back to shop
              </ActionLink>
            )}
          </>
        }
      />
      {submitted && (
        <div className="activity-confirmation" role="status">
          <Check size={18} aria-hidden="true" />
          <span>
            <strong>Report submitted.</strong> Use reference {report.id} to check its progress.
          </span>
        </div>
      )}
      <div className="activity-detail-grid">
        <Panel className="activity-content-panel">
          <div className="activity-card-top">
            <SectionHeading title="Report details" />
            <Badge tone={caseTones[status]}>{caseStatusLabels[status]}</Badge>
          </div>
          <dl className="activity-facts">
            <div>
              <dt>Issue</dt>
              <dd>{report.category}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd>
                {fmtDate(report.createdAt)} · {fmtTime(report.createdAt)}
              </dd>
            </div>
          </dl>
          <p className="activity-text-wrap">{report.description}</p>
          {report.photo && (
            <img className="activity-photo" src={report.photo} alt="Attached photo of the machine issue" />
          )}
          {duplicate && (
            <p className="activity-callout">
              <CircleAlert size={18} aria-hidden="true" /> The operator linked your report to an existing
              maintenance case. Updates appear here.
            </p>
          )}
          {status === 'unconfirmed' && (
            <p className="activity-callout">
              <CircleAlert size={18} aria-hidden="true" /> The operator could not confirm the issue. If the problem
              returns, you can submit a new report.
            </p>
          )}
        </Panel>
        <Panel className="activity-side-panel">
          <SectionHeading title="Progress" />
          <ol className="activity-timeline">
            {items.map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <span className="activity-timeline-dot" />
                <div>
                  <strong>{event.label}</strong>
                  {event.publicNote && <p>{event.publicNote}</p>}
                  <span className="activity-caption">
                    {fmtDate(event.at)} · {fmtTime(event.at)}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  )
}

export function Reports() {
  const { id } = useParams()
  const location = useLocation()
  const ws = useWorkspace((state) => state.ws)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const reports = Object.values(ws.reports).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))

  if (id) {
    const report = ws.reports[id]
    return report ? (
      <ReportDetail report={report} submitted={location.state?.submitted === true} />
    ) : (
      <EmptyState
        title="Report not found"
        description="This reference isn’t in the current workspace."
        action={<ActionLink to={REPORTS}>View my reports</ActionLink>}
      />
    )
  }

  const query = search.trim().toLowerCase()
  const filtered = reports.filter((report) => {
    const { current } = linkedReportCase(ws, report)
    const searchable =
      `${report.id} ${report.category} ${ws.shops[report.shopId]?.name ?? ''} ${ws.machines[report.machineId]?.label ?? ''}`.toLowerCase()
    return searchable.includes(query) && (!filter || reportGroup(current?.status) === filter)
  })

  return (
    <div className="activity-page">
      <Cover>
        <PageHeader
          title="My Laundry"
          description="Track a wash, check a drop-off or follow a repair."
          actions={
            <ActionLink to={`${REPORTS}/new`} variant="primary">
              <CircleAlert size={17} /> Report an issue
            </ActionLink>
          }
        />
      </Cover>
      <LaundryTabs current="reports" />
      {reports.length > 0 && (
        <Panel className="activity-filter-panel">
          <div className="activity-filter-bar">
            <Field label="Search reports">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Reference, shop or issue"
              />
            </Field>
            <Field label="Status">
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="">All statuses</option>
                <option value="pending">Pending</option>
                <option value="active">Active</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </Field>
          </div>
          <span className="activity-caption" role="status">
            {filtered.length} {filtered.length === 1 ? 'report' : 'reports'}
          </span>
        </Panel>
      )}
      {filtered.length > 0 ? (
        <Panel className="activity-table-panel">
          <ScrollRegion label="Reports">
            <table className="table activity-table">
              <thead>
                <tr>
                  <th scope="col">Reference</th>
                  <th scope="col">Laundromat</th>
                  <th scope="col">Issue</th>
                  <th scope="col">Status</th>
                  <th scope="col">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((report) => {
                  const { current } = linkedReportCase(ws, report)
                  const status = current?.status ?? 'pending'
                  return (
                    <tr key={report.id}>
                      <td>
                        <Link to={`${REPORTS}/${encodeURIComponent(report.id)}`}>
                          <strong>{report.id}</strong>
                        </Link>
                      </td>
                      <td>
                        {ws.shops[report.shopId]?.name ?? 'Laundromat'}
                        <span className="activity-caption activity-block">
                          {ws.machines[report.machineId]?.label}
                        </span>
                      </td>
                      <td>{report.category}</td>
                      <td>
                        <Badge tone={caseTones[status]}>{caseStatusLabels[status]}</Badge>
                      </td>
                      <td>{fmtDate(report.createdAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </Panel>
      ) : reports.length > 0 ? (
        <EmptyState
          title="No matching reports"
          description="Try a different reference, shop or status."
          action={
            <Button
              type="button"
              onClick={() => {
                setSearch('')
                setFilter('')
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={<ClipboardList />}
          title="No reports yet"
          description="Submitted reports will appear here with their latest status."
          action={<ActionLink to={`${REPORTS}/new`}>Report an issue</ActionLink>}
        />
      )}
    </div>
  )
}
