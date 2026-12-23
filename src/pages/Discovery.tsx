import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Clock3,
  GitCompareArrows,
  Heart,
  Layers3,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  SlidersHorizontal,
  UsersRound,
  WashingMachine,
  Wind,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { analyticsDate, buildUsageAnalytics, earliestHistoryDate, hourLabel } from '../domain/analytics'
import { customerActivity, linkedReportCase } from '../domain/activity'
import {
  ageLabel,
  caseStatusLabels,
  counterStateLabels,
  currentCycle,
  filterMachines,
  getHoursInfo,
  getQueueInfo,
  getTicketProgress,
  machineHref,
  machineState,
  machineStateLabels,
  minutesLabel,
  money,
  shopAvailability,
  shopHref,
  shopMachines,
} from '../domain/selectors'
import type { BrowseFilters } from '../domain/selectors'
import type { Machine, Shop, Workspace } from '../domain/types'
import { useWorkspace } from '../store'
import {
  ActionLink,
  Badge,
  BrowseSearch,
  Button,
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
import './discovery.css'

const at = (path: string, params: URLSearchParams) => (params.size ? `${path}?${params}` : path)
const nearest = (a: Shop, b: Shop) => a.distanceKm - b.distanceKm
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)

function timeRange(hour: number) {
  return hourLabel(hour) + ' to ' + hourLabel((hour + 1) % 24)
}

function useShopDemand(ws: Workspace, shopId: string, day = 'all') {
  const date = analyticsDate(ws.now)
  const usage = useMemo(() => buildUsageAnalytics(ws, {
    shopIds: [shopId],
    from: earliestHistoryDate,
    to: date,
    historicalOnly: true,
    weekday: day === 'all' ? undefined : Number(day),
  }), [ws, shopId, date, day])
  const peak = usage.peakHour === null ? undefined : usage.byHour[usage.peakHour]
  const rankedHours = usage.byHour
    .filter((hour) => hour.utilization !== null && hour.hour !== peak?.hour)
    .sort((a, b) => (a.utilization ?? 0) - (b.utilization ?? 0))
  const quiet = rankedHours.find(({ hour }) => hour >= 8 && hour < 22) ?? rankedHours[0]
  return { usage, peak, quiet: quiet?.utilization !== peak?.utilization ? quiet : undefined }
}

const shopPhotos = [1, 4, 3, 5, 2]

/** Shops share one photo, cropped five ways, so neighbouring cards look different. */
function shopPhoto(ws: Workspace, shopId: string) {
  return `/shops/${shopPhotos[Object.keys(ws.shops).indexOf(shopId) % shopPhotos.length]}.jpg`
}

/** What a customer needs to know before anything else: is it open, and is anything free? */
function shopStatus(ws: Workspace, shop: Shop) {
  const counts = shopAvailability(ws, shop)
  const free = counts.washer.free + counts.dryer.free
  if (!getHoursInfo(shop.hours, ws.now).open) return { tone: 'closed', label: 'Closed' }
  if (counts.unknown === counts.washer.total + counts.dryer.total)
    return { tone: 'closed', label: 'Status unknown' }
  return free ? { tone: 'free', label: `${free} free` } : { tone: 'busy', label: 'None free' }
}

/** Free machines as tappable slots, so a customer can go from a shop to a machine in one tap. */
function MachineSlots({
  ws,
  shop,
  type,
  destination,
}: {
  ws: Workspace
  shop: Shop
  type: 'washer' | 'dryer'
  destination: string
}) {
  const machines = shopMachines(ws, shop.id).filter((machine) => machine.type === type)
  if (!machines.length) return null
  const open = getHoursInfo(shop.hours, ws.now).open
  const free = open ? machines.filter((machine) => machineState(ws, machine) === 'available') : []
  const nextEnd = Math.min(
    ...machines
      .filter((machine) => machine.supportsTimer && machineState(ws, machine) === 'in-use')
      .map((machine) => currentCycle(ws, machine)?.endsAt ?? Infinity),
  )
  const shown = free.slice(0, 3)
  return (
    <div className="slots">
      <p>
        <span>
          <strong>{type === 'washer' ? 'Washers' : 'Dryers'}</strong>
          {free.length} of {machines.length} free
        </span>
        <span>from {money(Math.min(...machines.map((machine) => machine.price)))}</span>
      </p>
      <div>
        {shown.map((machine) => (
          <Link
            key={machine.id}
            className="slot"
            to={machineHref(machine)}
            aria-label={`${machine.label} at ${shop.name}, ${machine.capacityKg} kg, ${money(machine.price)}`}
          >
            {machine.capacityKg} kg
          </Link>
        ))}
        {free.length > shown.length && (
          <Link className="slot slot-more" to={destination} aria-label={`All free machines at ${shop.name}`}>
            +{free.length - shown.length}
          </Link>
        )}
        {!free.length && (
          <span className="slot-none">
            {!open
              ? 'Shop closed'
              : Number.isFinite(nextEnd)
                ? `Next free in about ${minutesLabel(Math.ceil(Math.max(0, nextEnd - ws.now) / 60_000))}`
                : 'None free right now'}
          </span>
        )}
      </div>
    </div>
  )
}

function ShopCard({
  shop,
  ws,
  machineFilters,
  matchCount,
  selected,
  compact = false,
}: {
  shop: Shop
  ws: Workspace
  machineFilters?: BrowseFilters
  matchCount?: number
  selected?: boolean
  compact?: boolean
}) {
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const { quiet } = useShopDemand(ws, shop.id)
  const counts = shopAvailability(ws, shop)
  const free = counts.washer.free + counts.dryer.free
  const hours = getHoursInfo(shop.hours, ws.now)
  const machines = shopMachines(ws, shop.id)
  const from = Math.min(
    ...machines.filter((machine) => machine.type === 'washer').map((machine) => machine.price),
  )
  const query = new URLSearchParams()
  if (machineFilters?.type && machineFilters.type !== 'any') query.set('type', machineFilters.type)
  if (machineFilters?.state && machineFilters.state !== 'any') query.set('state', machineFilters.state)
  if (machineFilters?.minKg) query.set('capacity', String(machineFilters.minKg))
  const destination = at(shopHref(shop.id), query)
  const saved = ws.favourites.includes(shop.id)
  const compared = ws.comparison.includes(shop.id)
  const feed = ws.integrations[shop.id]
  const status = !hours.open
    ? 'Closed'
    : counts.unknown === machines.length
      ? 'Status unknown'
      : free
        ? 'Open now'
        : 'No machines free'
  const phone = useMediaQuery(phoneLayout)
  const saveButton = (
    <Button
      variant="ghost"
      className={`icon-button favourite-button ${saved ? 'favourite-on' : ''}`}
      aria-label={saved ? `Remove ${shop.name} from saved shops` : `Save ${shop.name}`}
      aria-pressed={saved}
      onClick={() => {
        const result = dispatch({ type: 'toggle-favourite', shopId: shop.id })
        if (result.ok) flash(saved ? 'Shop removed from saved.' : 'Shop saved.')
      }}
    >
      <Heart size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
    </Button>
  )
  function toggleComparison() {
    const result = dispatch({ type: 'toggle-comparison', shopId: shop.id })
    if (!result.ok) flash(result.error, 'error')
  }

  if (phone) {
    const summary = shopStatus(ws, shop)
    return (
      <article
        className={`place ${compact ? 'place-compact' : ''} ${selected ? 'shop-selected' : ''}`}
        id={`shop-card-${shop.id}`}
      >
        <div className="place-photo">
          <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
          <span className="place-status" data-tone={summary.tone}>
            {summary.label}
          </span>
          {saveButton}
          {!compact && (
            <Button
              variant="ghost"
              className="icon-button compare-button"
              aria-label={`${compared ? 'Remove' : 'Compare'} ${shop.name}`}
              aria-pressed={compared}
              onClick={toggleComparison}
            >
              <GitCompareArrows size={18} aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="place-head">
          <div>
            <h3>
              <Link to={destination}>{shop.name}</Link>
            </h3>
            <p>
              {shop.distanceKm.toFixed(1)} km · {shop.area}
            </p>
            {compact ? (
              <p>
                {counts.washer.free} {plural(counts.washer.free, 'washer')}, {counts.dryer.free}{' '}
                {plural(counts.dryer.free, 'dryer')} free
              </p>
            ) : (
              <p>
                {matchCount !== undefined
                  ? `${matchCount} ${plural(matchCount, 'machine')} ${matchCount === 1 ? 'matches' : 'match'}`
                  : quiet && `Quietest ${timeRange(quiet.hour)}`}
              </p>
            )}
          </div>
          {!compact && (
            <Link className="place-open" to={destination}>
              {query.size ? 'View machines' : 'View shop'}
            </Link>
          )}
        </div>
        {!compact &&
          (['washer', 'dryer'] as const)
            .filter((type) => !machineFilters?.type || machineFilters.type === 'any' || machineFilters.type === type)
            .map((type) => (
              <MachineSlots key={type} ws={ws} shop={shop} type={type} destination={destination} />
            ))}
      </article>
    )
  }

  return (
    <article
      className={`shop-card panel ${selected ? 'shop-selected' : ''}`}
      id={`shop-card-${shop.id}`}
    >
      <div className="shop-card-top">
        <div className="shop-name">
          <h3>
            <Link to={destination}>{shop.name}</Link>
          </h3>
          <p>
            <MapPin size={14} aria-hidden="true" />
            {shop.area} · {shop.distanceKm.toFixed(1)} km
          </p>
        </div>
        {saveButton}
      </div>
      <div className="shop-availability">
        <div>
          <WashingMachine size={20} aria-hidden="true" />
          <span>
            <strong>{counts.washer.free}</strong>
            <small> {plural(counts.washer.free, 'washer')} free</small>
          </span>
        </div>
        <div>
          <Wind size={20} aria-hidden="true" />
          <span>
            <strong>{counts.dryer.free}</strong>
            <small> {plural(counts.dryer.free, 'dryer')} free</small>
          </span>
        </div>
      </div>
      {quiet && (
        <p className="quiet-time">
          <Clock3 size={16} aria-hidden="true" />
          Usually quieter <strong>{timeRange(quiet.hour)}</strong>
        </p>
      )}
      <div className="shop-meta">
        <Badge tone={hours.open && free ? 'green' : status === 'Status unknown' ? 'neutral' : 'amber'}>
          {status}
        </Badge>
        <span>
          {feed.connected
            ? `Updated ${ageLabel(ws.now, feed.lastSeen)}`
            : `Last update ${ageLabel(ws.now, feed.lastSeen)}`}
        </span>
      </div>
      {matchCount !== undefined && (
        <p className="shop-match">
          <Check size={15} aria-hidden="true" />
          {matchCount} {plural(matchCount, 'machine')} {matchCount === 1 ? 'matches' : 'match'} your filters
        </p>
      )}
      {!compact && shop.counter && (
        <p className="shop-service">
          <UsersRound size={16} aria-hidden="true" />
          Staffed drop-off · {counterStateLabels[getQueueInfo(ws, shop).status]}
        </p>
      )}
      <div className="shop-card-bottom">
        <div className="shop-price">
          {Number.isFinite(from) ? (
            <>
              <small>Wash from</small>
              <strong>{money(from)}</strong>
            </>
          ) : (
            <>
              <small>Self-service</small>
              <strong>Dryers</strong>
            </>
          )}
        </div>
        <div className="row shop-actions">
          <Button
            variant={compared ? 'primary' : 'secondary'}
            title={compared ? 'Remove from comparison' : 'Add to comparison'}
            aria-label={`${compared ? 'Remove' : 'Compare'} ${shop.name}`}
            aria-pressed={compared}
            onClick={toggleComparison}
          >
            {compared ? 'Remove' : 'Compare'}
          </Button>
          <ActionLink to={destination} variant="primary">
            {query.size ? 'View machines' : 'View shop'}
          </ActionLink>
        </div>
      </div>
    </article>
  )
}

function AreaMap({
  shops,
  ws,
  selected,
  onSelect,
  compact = false,
  pins,
}: {
  shops: Shop[]
  ws: Workspace
  selected?: string
  onSelect?: (id: string) => void
  compact?: boolean
  pins?: Map<string, number>
}) {
  return (
    <div
      className={`area-map ${compact ? 'area-map-compact' : ''}`}
      aria-label="Bandar Sunway shop map"
    >
      <div className="map-body">
        <svg className="map-base" viewBox="0 0 600 350" aria-hidden="true" preserveAspectRatio="none">
          <rect width="600" height="350" fill="#edf0ea" />
          <path
            d="M15 3 170 0 153 56 99 73 53 125 2 97Z M377 0 515 0 545 67 446 63 407 43Z M330 241 418 231 500 280 473 350 320 350 301 316Z M48 254 151 271 151 350 0 350 0 312Z"
            fill="#dcebd9"
          />
          <path
            d="M101 0C94 55 115 90 83 133S40 200 55 255L78 350M582 0C539 79 574 119 542 175S519 279 554 350"
            stroke="#c6dbef"
            strokeWidth="18"
            fill="none"
          />
          <path
            d="M0 78 166 108 264 76 382 84 600 134M0 254 137 220 266 226 399 193 600 216M166 0 168 71 128 167 148 291 146 350M338 0 351 102 309 182 264 259 281 350M485 0 484 101 437 170 496 278 512 350"
            stroke="#dce1df"
            strokeWidth="13"
            fill="none"
          />
          <path
            d="M0 78 166 108 264 76 382 84 600 134M0 254 137 220 266 226 399 193 600 216M166 0 168 71 128 167 148 291 146 350M338 0 351 102 309 182 264 259 281 350M485 0 484 101 437 170 496 278 512 350"
            stroke="white"
            strokeWidth="9"
            fill="none"
          />
          <path
            d="M0 181 140 151 253 143 344 156 443 125 600 164M0 307 145 287 249 310 394 283 600 287M217 0 202 118 216 232 171 350M404 0 389 84 387 190 429 283 410 350M0 41 119 46 241 29 337 35 481 49 600 43M76 174 93 235 103 350M574 162 587 281 565 350"
            stroke="white"
            strokeWidth="4"
            fill="none"
          />
          <path
            d="M261 0 275 76 235 144 263 225 246 311M136 220 113 272 148 292M493 209 554 181M324 236 389 238 423 280M348 157 306 185 255 174 221 208"
            stroke="#fafbf9"
            strokeWidth="3"
            fill="none"
          />
        </svg>
        <span className="map-neighbourhood">BANDAR SUNWAY</span>
        <span className="map-label map-label-a">Lagoon</span>
        <span className="map-label map-label-b">Sunway Geo</span>
        <span className="map-label map-label-c">PJS 11</span>
        {shops.map((shop) => {
          const counts = shopAvailability(ws, shop)
          const open = getHoursInfo(shop.hours, ws.now).open
          const free = pins?.get(shop.id) ?? counts.washer.free + counts.dryer.free
          const unknown = counts.unknown === counts.washer.total + counts.dryer.total
          const tone = !open ? 'closed' : unknown ? 'unknown' : free > 0 ? 'free' : 'busy'
          const description = !open
            ? 'Closed'
            : unknown
              ? 'Status unknown'
              : `${free} ${pins ? 'matches' : 'free machines'}`
          const text = open && !unknown ? free : '–'
          const className = `map-pin map-pin-${tone} ${selected === shop.id ? 'map-pin-selected' : ''}`
          const style = { left: `${shop.x}%`, top: `${shop.y}%` }
          return onSelect ? (
            <button
              key={shop.id}
              type="button"
              style={style}
              className={className}
              aria-pressed={selected === shop.id}
              aria-label={`${shop.name}, ${description}`}
              title={`${shop.name} · ${description}`}
              onClick={() => onSelect(shop.id)}
            >
              {text}
            </button>
          ) : (
            <Link
              key={shop.id}
              style={style}
              className={className}
              aria-label={`${shop.name}, ${description}`}
              title={`${shop.name} · ${description}`}
              to={shopHref(shop.id)}
            >
              {text}
            </Link>
          )
        })}
      </div>
      <div className="map-footer">
        <span>
          <i className="legend-free" />
          {pins ? 'Matches' : 'Available'}
        </span>
        <span>
          <i className="legend-busy" />
          {pins ? '0 matches' : 'None free'}
        </span>
        <span>
          <i className="legend-unknown" />
          Closed / unknown
        </span>
      </div>
    </div>
  )
}

const minutesLeft = (ms: number) => `${Math.max(1, Math.ceil(ms / 60_000))} min left`

/** The customer's laundry in progress, so every task can be picked up again from Home. */
function RightNow({ ws }: { ws: Workspace }) {
  const { running, finished, ticket, openReports } = customerActivity(ws)
  const items: { key: string; to: string; icon: LucideIcon; title: string; detail: string; done?: boolean }[] = []
  for (const session of finished) {
    const machine = ws.machines[session.machineId]
    if (!machine) continue
    items.push({
      key: session.id,
      to: `/customer/my-laundry?session=${session.id}`,
      icon: Check,
      title: `${machine.label} is done`,
      detail:
        session.kind === 'verified' ? `Ready to collect · ${ws.shops[machine.shopId].name}` : 'Reminder due · check the machine',
      done: true,
    })
  }
  for (const session of running) {
    const machine = ws.machines[session.machineId]
    if (!machine) continue
    const remaining = session.endsAt - ws.now
    items.push({
      key: session.id,
      to: `/customer/my-laundry?session=${session.id}`,
      icon: machine.type === 'dryer' ? Wind : WashingMachine,
      title: machine.label,
      detail: `${remaining > 0 ? minutesLeft(remaining) : 'Finishing'} · ${ws.shops[machine.shopId].name}`,
    })
  }
  if (ticket) {
    const progress = getTicketProgress(ws, ticket)
    items.push({
      key: ticket.id,
      to: `/customer/my-queue?ticket=${ticket.id}`,
      icon: UsersRound,
      title: `Ticket ${ticket.id}`,
      detail:
        ticket.status === 'called'
          ? 'It’s your turn · go to the counter'
          : ticket.status === 'serving'
            ? 'Staff are taking your laundry'
            : `${progress.ahead} ahead · ${ws.shops[ticket.shopId].name}`,
      done: ticket.status === 'called',
    })
  }
  for (const report of openReports) {
    const status = linkedReportCase(ws, report).current?.status ?? 'pending'
    items.push({
      key: report.id,
      to: `/customer/reports/${encodeURIComponent(report.id)}`,
      icon: CircleAlert,
      title: `Report ${report.id}`,
      detail: `${caseStatusLabels[status]} · ${ws.machines[report.machineId]?.label ?? report.category}`,
    })
  }
  if (!items.length) return null
  return (
    <section className="right-now" aria-labelledby="right-now-title">
      <h2 id="right-now-title">Right now</h2>
      <ul className="right-now-list">
        {items.map(({ key, to, icon: Icon, title, detail, done }) => (
          <li key={key}>
            <Link to={to} className={`right-now-item${done ? ' right-now-done' : ''}`}>
              <span className="right-now-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <span className="right-now-text">
                <strong>{title}</strong>
                <span>{detail}</span>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function CustomerOverview() {
  const ws = useWorkspace((state) => state.ws)
  const phone = useMediaQuery(phoneLayout)
  const [search, setSearch] = useState('')
  const navigate = useNavigate()
  const shops = Object.values(ws.shops).sort(nearest)
  const available = shops.map((shop) => ({ shop, counts: shopAvailability(ws, shop) }))
  const closest = available
    .filter((item) => item.counts.washer.free + item.counts.dryer.free > 0)
    .slice(0, phone ? 5 : 2)
    .map((item) => item.shop)
  const counters = shops
    .map((shop) => ({ shop, counter: getQueueInfo(ws, shop) }))
    .filter((item) => item.shop.counter && item.counter.status === 'open')
  const staffed = counters[0]
  const filters = (type?: 'washer' | 'dryer', quickCapacity?: number) => {
    const params = new URLSearchParams({ available: '1', open: '1' })
    if (type) params.set('type', type)
    if (quickCapacity) params.set('capacity', String(quickCapacity))
    if (ws.preferences.defaultArea) params.set('area', ws.preferences.defaultArea)
    return at('/customer/explore', params)
  }

  return (
    <div className="overview stack">
      {!phone && <RightNow ws={ws} />}
      <section className="discovery-hero" aria-labelledby="overview-title">
        <div className="hero-content">
          <p className="hero-location">
            <MapPin size={16} aria-hidden="true" /> Bandar Sunway, Selangor
          </p>
          <h1 id="overview-title">Find laundry nearby</h1>
          <p>Wash it yourself or drop it off with staff.</p>
          <form
            role="search"
            className="hero-search"
            onSubmit={(event) => {
              event.preventDefault()
              const params = new URLSearchParams()
              if (search.trim()) params.set('q', search.trim())
              if (!search.trim() && ws.preferences.defaultArea) params.set('area', ws.preferences.defaultArea)
              if (ws.preferences.preferredType !== 'any')
                params.set('type', ws.preferences.preferredType)
              navigate(at('/customer/explore', params))
            }}
          >
            <Search size={19} aria-hidden="true" />
            <input
              aria-label="Search laundromats"
              placeholder="Shop name or area"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button variant="primary" type="submit" aria-label="Search">
              {phone ? <ArrowRight size={20} aria-hidden="true" /> : 'Search'}
            </Button>
          </form>
          <div className="hero-shortcuts">
            <Link to={filters('washer')}>
              <WashingMachine size={phone ? 24 : 15} aria-hidden="true" />
              {phone ? 'Washers' : 'Washers free now'}
            </Link>
            <Link to={filters('dryer')}>
              <Wind size={phone ? 24 : 15} aria-hidden="true" />
              {phone ? 'Dryers' : 'Dryers free now'}
            </Link>
            <Link to="/customer/drop-off">
              {phone && <UsersRound size={24} aria-hidden="true" />}
              Drop-off
            </Link>
            <Link to={filters('washer', 12)}>
              <Layers3 size={phone ? 24 : 15} aria-hidden="true" />
              12 kg and up
            </Link>
          </div>
        </div>
        {!phone && (
          <img className="hero-photo" src="/laundromat-evergreen.jpg" width={1536} height={1024} alt="" />
        )}
      </section>
      {phone && <RightNow ws={ws} />}
      <div className="overview-discovery">
        <section className="stack nearby-section">
          <SectionHeading
            title="Open nearby"
            description="Shops with available washers or dryers"
            action={
              <Link className="text-link" to="/customer/explore?available=1&open=1">
                See all <ArrowRight size={16} aria-hidden="true" />
              </Link>
            }
          />
          {closest.length ? (
            <div className="nearby-grid">
              {closest.map((shop) => (
                <ShopCard shop={shop} ws={ws} key={shop.id} compact />
              ))}
            </div>
          ) : (
            <Panel>
              <EmptyState
                title="No confirmed availability nearby"
                description="Check opening hours and the latest machine updates."
                action={<ActionLink to="/customer/explore">Find laundry</ActionLink>}
              />
            </Panel>
          )}
        </section>
        {!phone && <section className="stack map-section">
          <SectionHeading
            title="Nearby map"
            action={
              <Link className="text-link" to="/customer/explore?view=map">
                Open map <ArrowRight size={16} aria-hidden="true" />
              </Link>
            }
          />
          <AreaMap shops={[...shops.slice(0, 3), ...shops.slice(5, 7)]} ws={ws} compact />
        </section>}
      </div>
      {!phone && <ComparisonTray ws={ws} />}
      <div>
        <Panel className="preview-panel">
          <SectionHeading
            title="Staffed drop-off"
            description="Hand your laundry to staff during counter hours."
            action={<Badge tone={counters.length ? 'green' : 'neutral'}>{counters.length} open</Badge>}
          />
          {staffed ? (
            <div className="counter-preview">
              <span className="tile-icon tile-aqua">
                <UsersRound size={22} aria-hidden="true" />
              </span>
              <div>
                <strong>{staffed.shop.name}</strong>
                <small>
                  {staffed.counter.waiting} waiting · ~{staffed.counter.etaMinutes} min
                </small>
              </div>
              <ActionLink to={`/customer/drop-off/${staffed.shop.id}`} variant="primary">
                View counter
              </ActionLink>
            </div>
          ) : (
            <p className="banner">
              Drop-off is unavailable right now. Check counter hours and queue limits.
            </p>
          )}
          <Link className="text-link preview-action" to="/customer/drop-off">
            Browse drop-off services <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </Panel>
      </div>
    </div>
  )
}

function readFilters(params: URLSearchParams): BrowseFilters {
  const get = (key: string) => params.get(key) ?? ''
  return {
    query: get('q'),
    shopId: get('shop') || get('shopId'),
    area: get('area'),
    payment: get('payment'),
    type: get('type') === 'washer' ? 'washer' : get('type') === 'dryer' ? 'dryer' : 'any',
    minKg: Number(get('capacity') || get('minKg')) || 0,
    maxDistance: Number(get('distance')) || 0,
    maxPrice: Number(get('price')) || 0,
    state: get('available') === '1' || get('state') === 'available' ? 'available' : 'any',
    openOnly: get('open') === '1',
    dropOffOnly: get('dropoff') === '1',
    savedOnly: get('saved') === '1',
  }
}

type UpdateFilters = (updates: Record<string, string>) => void

const freeNow = (on: boolean) => ({ state: on ? 'available' : '', available: '', open: on ? '1' : '' })

/** The filters people reach for most, one tap away on phones. */
function QuickFilters({ filters, update }: { filters: BrowseFilters; update: UpdateFilters }) {
  const free = filters.state === 'available'
  const chips: { label: string; on: boolean; set: Record<string, string> }[] = [
    { label: 'Free now', on: free, set: freeNow(!free) },
    { label: 'Washers', on: filters.type === 'washer', set: { type: filters.type === 'washer' ? '' : 'washer' } },
    { label: 'Dryers', on: filters.type === 'dryer', set: { type: filters.type === 'dryer' ? '' : 'dryer' } },
    { label: '12 kg+', on: filters.minKg === 12, set: { capacity: filters.minKg === 12 ? '' : '12', minKg: '' } },
    { label: 'Saved', on: Boolean(filters.savedOnly), set: { saved: filters.savedOnly ? '' : '1' } },
  ]
  return (
    <div className="quick-filters" role="group" aria-label="Quick filters">
      {chips.map(({ label, on, set }) => (
        <button type="button" key={label} aria-pressed={on} onClick={() => update(set)}>
          {on && <Check size={14} aria-hidden="true" />}
          {label}
        </button>
      ))}
    </div>
  )
}

function FilterBar({
  ws,
  filters,
  update,
  params,
  results,
}: {
  ws: Workspace
  filters: BrowseFilters
  update: UpdateFilters
  params: URLSearchParams
  /** Shown on the phone sheet's button, for example "Show 12 laundromats". */
  results: string
}) {
  const phone = useMediaQuery(phoneLayout)
  const [expanded, setExpanded] = useState(false)
  const filtersId = useId()
  const activeFilters = [
    filters.type === 'washer' ? 'Washers' : filters.type === 'dryer' ? 'Dryers' : '',
    filters.minKg && filters.minKg + ' kg and up',
    filters.state === 'available' && 'Free now',
    filters.openOnly && 'Open now',
    filters.savedOnly && 'Saved shops',
    filters.area,
    filters.shopId && ws.shops[filters.shopId]?.name,
    filters.maxPrice && 'Up to RM ' + filters.maxPrice,
    filters.maxDistance && 'Within ' + filters.maxDistance + ' km',
    filters.payment,
    filters.dropOffOnly && 'Staffed drop-off',
  ].filter(Boolean)
  const shops = Object.values(ws.shops).sort((a, b) => a.name.localeCompare(b.name))
  const areas = [...new Set(shops.map((shop) => shop.area))].sort()
  const payments = [...new Set(shops.flatMap((shop) => shop.payments))].sort()

  function clearFilters() {
    update(Object.fromEntries(
      [...params.keys()].filter((key) => key !== 'view' && key !== 'q').map((key) => [key, '']),
    ))
  }

  return (
    <Panel className="browse-controls">
      <div className="browse-search-row">
        <BrowseSearch
          label="Search laundromats"
          placeholder="Shop name or area"
          value={filters.query ?? ''}
          onChange={(query) => update({ q: query })}
        />
        <Button onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls={filtersId}>
          <SlidersHorizontal size={17} aria-hidden="true" /> <span>Filters</span>
        </Button>
      </div>
      {phone && <QuickFilters filters={filters} update={update} />}
      {!expanded && activeFilters.length > 0 && (
        <div className="split">
          <p className="browse-filter-summary">{activeFilters.join(' · ')}</p>
          <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>
        </div>
      )}
      <FilterOptions id={filtersId} open={expanded} onClose={() => setExpanded(false)} action={`Show ${results}`}>
        <div className="filter-fields">
          <Field label="Machine type">
            <select value={filters.type} onChange={(event) => update({ type: event.target.value })}>
              <option value="any">All machines</option>
              <option value="washer">Washer</option>
              <option value="dryer">Dryer</option>
            </select>
          </Field>
          <Field label="Minimum capacity">
            <select
              value={filters.minKg || '0'}
              onChange={(event) =>
                update({ capacity: event.target.value === '0' ? '' : event.target.value, minKg: '' })
              }
            >
              <option value="0">Any capacity</option>
              {[8, 10, 12, 16].map((kg) => (
                <option key={kg} value={kg}>
                  {kg} kg or more
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="filter-quick">
          <label className="check-row">
            <input
              type="checkbox"
              checked={filters.state === 'available'}
              onChange={(event) => update(freeNow(event.target.checked))}
            />
            Free now
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={Boolean(filters.openOnly)}
              onChange={(event) => update({ open: event.target.checked ? '1' : '' })}
            />
            Open now
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={Boolean(filters.savedOnly)}
              onChange={(event) => update({ saved: event.target.checked ? '1' : '' })}
            />
            Saved shops
          </label>
          {activeFilters.length > 0 && <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>}
        </div>
        <div className="filter-advanced form-grid">
          <Field label="Neighbourhood">
            <select value={filters.area} onChange={(event) => update({ area: event.target.value })}>
              <option value="">All neighbourhoods</option>
              {areas.map((area) => (
                <option key={area}>{area}</option>
              ))}
            </select>
          </Field>
          <Field label="Maximum price (RM)">
            <input
              type="number"
              min="0"
              step="0.5"
              placeholder="Any price"
              value={filters.maxPrice || ''}
              onChange={(event) => update({ price: event.target.value })}
            />
          </Field>
          <Field label="Maximum distance (km)">
            <input
              type="number"
              min="0"
              step="0.1"
              placeholder="Any distance"
              value={filters.maxDistance || ''}
              onChange={(event) => update({ distance: event.target.value })}
            />
          </Field>
          <Field label="Payment method">
            <select
              value={filters.payment}
              onChange={(event) => update({ payment: event.target.value })}
            >
              <option value="">Any method</option>
              {payments.map((payment) => (
                <option key={payment}>{payment}</option>
              ))}
            </select>
          </Field>
          <label className="check-row">
            <input
              type="checkbox"
              checked={Boolean(filters.dropOffOnly)}
              onChange={(event) => update({ dropoff: event.target.checked ? '1' : '' })}
            />
            Offers staffed drop-off
          </label>
        </div>
      </FilterOptions>
    </Panel>
  )
}

function useFilters() {
  const [params, setParams] = useSearchParams()
  const update: UpdateFilters = (updates) => {
    // The address bar is already current when a second tap arrives before the next render.
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(updates)) {
      if (value && (key === 'q' || value !== 'any')) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }
  return { params, setParams, update, filters: readFilters(params) }
}

function ComparisonTray({ ws }: { ws: Workspace }) {
  const dispatch = useWorkspace((state) => state.dispatch)
  if (!ws.comparison.length) return null
  return (
    <div className="comparison-tray">
      <div className="row wrap">
        <GitCompareArrows size={20} aria-hidden="true" />
        <strong>{ws.comparison.length} selected</strong>
        {ws.comparison.map((id) => (
          <button
            type="button"
            className="compare-chip"
            key={id}
            onClick={() => dispatch({ type: 'toggle-comparison', shopId: id })}
            aria-label={`Remove ${ws.shops[id].name} from comparison`}
          >
            {ws.shops[id].name}
            <X size={14} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="row wrap">
        <Button variant="ghost" onClick={() => dispatch({ type: 'clear-comparison' })}>
          Clear
        </Button>
        {ws.comparison.length > 1 ? (
          <ActionLink to="/customer/compare" variant="primary">
            Compare shops
          </ActionLink>
        ) : (
          <span className="muted">Select another shop</span>
        )}
      </div>
    </div>
  )
}

function Pager({
  page,
  total,
  size,
  onPage,
}: {
  page: number
  total: number
  size: number
  onPage: (page: number) => void
}) {
  if (total <= size) return null
  const pages = Math.ceil(total / size)
  return (
    <div className="discovery-pager">
      <span>
        {(page - 1) * size + 1}–{Math.min(total, page * size)} of {total}
      </span>
      <div className="row">
        <Button disabled={page === 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button disabled={page === pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  )
}

/** The shop picked on the phone map, as a card floating over it. */
function MapPeek({ ws, shop }: { ws: Workspace; shop: Shop }) {
  const summary = shopStatus(ws, shop)
  const counts = shopAvailability(ws, shop)
  return (
    <Link className="map-peek" to={shopHref(shop.id)}>
      <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" />
      <span>
        <span className="place-status" data-tone={summary.tone}>
          {summary.label}
        </span>
        <strong>{shop.name}</strong>
        <span>
          {shop.distanceKm.toFixed(1)} km · {shop.area}
        </span>
        <span>
          {counts.washer.free} {plural(counts.washer.free, 'washer')}, {counts.dryer.free} {plural(counts.dryer.free, 'dryer')} free
        </span>
      </span>
    </Link>
  )
}

export function Explore() {
  const ws = useWorkspace((state) => state.ws)
  const phone = useMediaQuery(phoneLayout)
  const { params, setParams, update, filters } = useFilters()
  const [sort, setSort] = useState('nearest')
  const [selected, setSelected] = useState('')
  const [pagination, setPagination] = useState({ key: '', page: 1 })
  const mapMode = params.get('view') === 'map'
  const showMatches = Boolean(
    filters.state !== 'any' || filters.minKg || filters.type !== 'any' || filters.maxPrice,
  )
  const matching = filterMachines(ws, filters)
  const matches = new Map<string, number>()
  matching.forEach((machine) => matches.set(machine.shopId, (matches.get(machine.shopId) ?? 0) + 1))
  const results = Object.values(ws.shops).filter((shop) => matches.has(shop.id))
  const sortValue = (shop: Shop) => {
    const atShop = matching.filter((machine) => machine.shopId === shop.id)
    if (sort === 'price') return Math.min(...atShop.map((machine) => machine.price))
    if (sort === 'free')
      return -atShop.filter((machine) => machineState(ws, machine) === 'available').length
    if (sort === 'soonest')
      return Math.min(
        ...atShop.map((machine) =>
          machine.supportsTimer && machineState(ws, machine) === 'in-use'
            ? (currentCycle(ws, machine)?.endsAt ?? Infinity)
            : Infinity,
        ),
      )
    return shop.distanceKm
  }
  results.sort(
    (a, b) =>
      (a.id === selected ? -1 : b.id === selected ? 1 : sortValue(a) - sortValue(b)) || nearest(a, b),
  )
  const key = `${params}|${sort}|${selected}`
  const page =
    pagination.key === key ? Math.min(pagination.page, Math.max(1, Math.ceil(results.length / 8))) : 1
  const visible = results.slice((page - 1) * 8, page * 8)

  const viewSwitch = phone && results.length > 0 && (
    <button
      type="button"
      className={`map-switch ${mapMode ? 'map-switch-list' : ws.comparison.length ? 'map-switch-raised' : ''}`}
      onClick={() => {
        update({ view: mapMode ? '' : 'map' })
        window.scrollTo(0, 0)
      }}
    >
      {mapMode ? 'List' : 'Map'}
      {mapMode ? <List size={17} aria-hidden="true" /> : <MapIcon size={17} aria-hidden="true" />}
    </button>
  )

  return (
    <div className="stack browse-page">
      <PageHeader
        title="Find laundry"
        description="Choose a shop by distance, price and free machines."
      />
      <FilterBar
        ws={ws}
        params={params}
        filters={filters}
        update={update}
        results={`${results.length} ${plural(results.length, 'laundromat')}`}
      />
      <div className="discovery-results-head split">
        <p role="status">
          <strong>{results.length}</strong> {plural(results.length, 'laundromat')}
        </p>
        <div className="row wrap">
          <select
            aria-label="Sort laundromats"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="nearest">Nearest first</option>
            <option value="free">Most free machines</option>
            <option value="price">Lowest price</option>
            <option value="soonest">Soonest estimated finish</option>
          </select>
          {!phone && <div className="segmented" aria-label="Results view">
            <Button
              aria-pressed={!mapMode}
              variant={mapMode ? 'ghost' : 'secondary'}
              onClick={() => update({ view: '' })}
            >
              <List size={16} aria-hidden="true" /> <span>List</span>
            </Button>
            <Button
              aria-pressed={mapMode}
              variant={mapMode ? 'secondary' : 'ghost'}
              onClick={() => update({ view: 'map' })}
            >
              <MapIcon size={16} aria-hidden="true" /> <span>Map</span>
            </Button>
          </div>}
        </div>
      </div>
      {results.length ? (
        <div className={mapMode ? 'explore-split' : ''}>
          {mapMode && viewSwitch}
          {mapMode && phone && (
            <MapPeek ws={ws} shop={results.find((shop) => shop.id === selected) ?? results[0]} />
          )}
          <div className={`shop-results ${mapMode ? 'map-results' : ''}`}>
            {visible.map((shop) => (
              <ShopCard
                key={shop.id}
                shop={shop}
                ws={ws}
                machineFilters={filters}
                matchCount={showMatches ? matches.get(shop.id) : undefined}
                selected={shop.id === selected}
              />
            ))}
          </div>
          {mapMode && (
            <AreaMap
              shops={results}
              ws={ws}
              selected={phone ? selected || results[0].id : selected}
              onSelect={setSelected}
              pins={showMatches ? matches : undefined}
            />
          )}
        </div>
      ) : (
        <Panel>
          <EmptyState
            title={filters.savedOnly ? 'No saved shops match' : 'No laundromats match these filters'}
            description="Try another neighbourhood or a smaller capacity."
            action={
              <Button variant="primary" onClick={() => setParams({})}>
                Show all laundromats
              </Button>
            }
          />
        </Panel>
      )}
      <Pager
        page={page}
        total={results.length}
        size={8}
        onPage={(next) => setPagination({ key, page: next })}
      />
      {!mapMode && viewSwitch}
      {!(phone && mapMode) && <ComparisonTray ws={ws} />}
    </div>
  )
}

function machineTiming(ws: Workspace, machine: Machine) {
  const cycle = currentCycle(ws, machine)
  if (!machine.supportsTimer || !cycle || machineState(ws, machine) !== 'in-use') return '—'
  return `~${minutesLabel(Math.ceil(Math.max(0, cycle.endsAt - ws.now) / 60_000))}`
}

function MachineCard({
  machine,
  ws,
}: {
  machine: Machine
  ws: Workspace
}) {
  const timing = machineTiming(ws, machine)
  return (
    <Link to={machineHref(machine)} className="discovery-machine-card">
      <div className="machine-card-copy">
        <strong>{machine.label}</strong>
        <span>
          {machine.capacityKg} kg · {money(machine.price)}
        </span>
        <div className="row wrap">
          <MachineBadge state={machineState(ws, machine)} />
          {timing !== '—' && <span>{timing} left</span>}
        </div>
      </div>
      <ArrowRight className="machine-card-arrow" size={17} aria-hidden="true" />
    </Link>
  )
}

const busyHoursDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function ShopBusyHours({ ws, shopId }: { ws: Workspace; shopId: string }) {
  const [day, setDay] = useState('all')
  const [showFigures, setShowFigures] = useState(false)
  const { usage, peak, quiet } = useShopDemand(ws, shopId, day)

  return (
    <Panel className="shop-counter">
      <SectionHeading title="Typical busy hours" />
      <div className="shop-busy-summary" role="status">
        {quiet && (
          <p className="quiet-time">
            <Clock3 size={16} aria-hidden="true" />
            Usually quieter <strong>{timeRange(quiet.hour)}</strong>
          </p>
        )}
        {peak && <p><strong>Busiest:</strong> {timeRange(peak.hour)}</p>}
      </div>
      <div className="shop-busy-controls">
        <Field label="Day of week">
            <select value={day} onChange={(event) => setDay(event.target.value)}>
              <option value="all">All days</option>
              {[1, 2, 3, 4, 5, 6, 0].map((index) => (
                <option key={index} value={index}>{busyHoursDays[index]}</option>
              ))}
            </select>
        </Field>
        {peak && (
          <div className="segmented shop-busy-switch" role="group" aria-label="Busy hours view">
            <Button variant={showFigures ? 'ghost' : 'secondary'} aria-pressed={!showFigures} onClick={() => setShowFigures(false)}>
              Chart
            </Button>
            <Button variant={showFigures ? 'secondary' : 'ghost'} aria-pressed={showFigures} onClick={() => setShowFigures(true)}>
              Hourly figures
            </Button>
          </div>
        )}
      </div>
      {peak ? (
        <>
          <div className="shop-busy-view">
            {!showFigures ? <figure className="shop-busy-chart" aria-label="Typical machine use by hour">
              <div className="shop-busy-bars" aria-hidden="true">
                {usage.byHour.map(({ hour, label, utilization }) => (
                  <div
                    key={hour}
                    data-peak={hour === peak.hour}
                    data-missing={utilization === null}
                    style={{ height: Math.max(3, utilization ?? 0) + '%' }}
                    title={label + (utilization === null ? ' - No data' : ' - ' + utilization + '% in use')}
                  />
                ))}
              </div>
              <div className="shop-busy-labels" aria-hidden="true">
                {[0, 6, 12, 18].map((hour) => <span key={hour}>{hourLabel(hour)}</span>)}
              </div>
              <figcaption className="muted">Taller bars show busier times.</figcaption>
            </figure> : (
              <div className="shop-busy-details" role="region" aria-label="Hourly figures" tabIndex={0}>
              <table className="table">
                <thead><tr><th scope="col">Time</th><th scope="col">Typical use</th></tr></thead>
                <tbody>
                  {usage.byHour.map(({ hour, utilization }) => (
                    <tr key={hour}>
                      <th scope="row">{timeRange(hour)}</th>
                      <td>{utilization === null ? 'No data' : utilization + '%'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </div>
          <small className="muted">Estimated from past use at this shop.</small>
        </>
      ) : <p className="muted">This shop has no recorded usage history yet.</p>}
    </Panel>
  )
}

type ShopTab = 'machines' | 'busy' | 'info'

/** How full the shop is right now, always visible above the phone tabs. */
function ShopGlance({ ws, shop }: { ws: Workspace; shop: Shop }) {
  const counts = shopAvailability(ws, shop)
  const { quiet } = useShopDemand(ws, shop.id)
  return (
    <section className="shop-glance" aria-label="Free machines right now">
      {(['washer', 'dryer'] as const).map((type) => {
        const { free, total } = counts[type]
        const Icon = type === 'washer' ? WashingMachine : Wind
        return (
          <div key={type} data-free={free > 0}>
            <Icon size={24} strokeWidth={1.6} aria-hidden="true" />
            <p>
              <strong>{free}</strong> of {total}
              <span>{plural(total, type)} free</span>
            </p>
          </div>
        )
      })}
      {quiet && (
        <div>
          <Clock3 size={24} strokeWidth={1.6} aria-hidden="true" />
          <p>
            <strong>{hourLabel(quiet.hour)}</strong>
            <span>usually quietest</span>
          </p>
        </div>
      )}
    </section>
  )
}

export function ShopDetail() {
  const { shopId = '' } = useParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const [params] = useSearchParams()
  const linkedType = params.get('type')
  const linkedState = params.get('state')
  const [type, setType] = useState(linkedType === 'washer' || linkedType === 'dryer' ? linkedType : 'any')
  const [state, setState] = useState(linkedState && linkedState in machineStateLabels ? linkedState : 'any')
  const [size, setSize] = useState(() => readFilters(params).minKg || 0)
  const [directions, setDirections] = useState(false)
  const phone = useMediaQuery(phoneLayout)
  const location = useLocation()
  const [tab, setTab] = useState<ShopTab>(
    (location.state as { tab?: ShopTab } | null)?.tab ?? 'machines',
  )
  const hiddenOnPhone = (section: ShopTab) => phone && tab !== section
  const linkedFilter = Boolean(linkedType || linkedState || params.has('capacity'))
  useEffect(() => {
    if (!linkedFilter) return
    const frame = requestAnimationFrame(() =>
      document.getElementById('shop-machines')?.scrollIntoView({ block: 'start' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [linkedFilter, shopId])
  const shop = ws.shops[shopId]
  if (!shop)
    return (
      <Panel>
        <EmptyState
          title="Laundromat unavailable"
          action={<ActionLink to="/customer/explore">Find laundry</ActionLink>}
        />
      </Panel>
    )
  const machines = filterMachines(ws, {
    shopId,
    type: type as BrowseFilters['type'],
    state: state as BrowseFilters['state'],
    minKg: size,
  })
  const hours = getHoursInfo(shop.hours, ws.now)
  const availability = shopAvailability(ws, shop)
  const feed = ws.integrations[shop.id]
  const queue = getQueueInfo(ws, shop)
  const saved = ws.favourites.includes(shopId)
  const compared = ws.comparison.includes(shopId)
  function toggleComparison() {
    const result = dispatch({ type: 'toggle-comparison', shopId })
    if (!result.ok) flash(result.error, 'error')
  }

  return (
    <div className="stack shop-page">
      {phone ? (
        <>
          <div className="shop-photo">
            <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" fetchPriority="high" />
            <Link className="photo-button" to="/customer/explore" aria-label="Back to Find laundry">
              <ArrowLeft size={20} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="photo-button"
              aria-label={saved ? 'Saved' : 'Save'}
              aria-pressed={saved}
              onClick={() => dispatch({ type: 'toggle-favourite', shopId })}
            >
              <Heart size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
          <header className="shop-title">
            <h1>{shop.name}</h1>
            <p>
              {shop.location} · {shop.distanceKm.toFixed(1)} km away
            </p>
            <p>
              <Badge tone={hours.open ? 'green' : 'amber'}>{hours.label}</Badge>
              <span>
                {feed.connected ? 'Updated' : 'Updates stopped'} {ageLabel(ws.now, feed.lastSeen)}
              </span>
            </p>
            <div className="pill-actions">
              <Button onClick={() => setDirections(true)}>
                <LocateFixed size={17} aria-hidden="true" />
                Location
              </Button>
              <Button aria-pressed={compared} onClick={toggleComparison}>
                <GitCompareArrows size={17} aria-hidden="true" />
                {compared ? 'Selected' : 'Compare'}
              </Button>
              {shop.counter && (
                <ActionLink to={`/customer/drop-off/${shop.id}`}>
                  <UsersRound size={17} aria-hidden="true" />
                  Drop-off
                </ActionLink>
              )}
            </div>
          </header>
        </>
      ) : <PageHeader
        title={shop.name}
        description={`${shop.location} · ${shop.distanceKm.toFixed(1)} km away`}
        back={{ to: '/customer/explore', label: 'Find laundry' }}
        actions={
          <>
            <Button aria-pressed={saved} onClick={() => dispatch({ type: 'toggle-favourite', shopId })}>
              <Heart size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
              {saved ? 'Saved' : 'Save'}
            </Button>
            <Button aria-pressed={compared} onClick={toggleComparison}>
              <GitCompareArrows size={17} aria-hidden="true" />
              {compared ? 'Selected' : 'Compare'}
            </Button>
            <Button onClick={() => setDirections(true)}>
              <LocateFixed size={17} aria-hidden="true" />
              Location
            </Button>
          </>
        }
      />}
      {phone && (
        <>
          <ShopGlance ws={ws} shop={shop} />
          <div className="shop-tabs" role="group" aria-label="Shop sections">
            {([['machines', 'Machines'], ['busy', 'Busy times'], ['info', 'Shop info']] as const).map(
              ([id, label]) => (
                <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                  {label}
                </button>
              ),
            )}
          </div>
        </>
      )}
      <div className="shop-details-grid" hidden={hiddenOnPhone('busy') && hiddenOnPhone('info')}>
        <div className="stack" hidden={hiddenOnPhone('info')}>
          <Panel className="shop-facts">
            <SectionHeading
              title="Self-service"
              action={<Badge tone={hours.open ? 'green' : 'amber'}>{hours.label}</Badge>}
            />
            <div className="shop-counts">
              <div>
                <WashingMachine size={23} aria-hidden="true" />
                <strong>
                  {availability.washer.free}
                  <small> / {availability.washer.total}</small>
                </strong>
                <span>Washers free</span>
              </div>
              <div>
                <Wind size={23} aria-hidden="true" />
                <strong>
                  {availability.dryer.free}
                  <small> / {availability.dryer.total}</small>
                </strong>
                <span>Dryers free</span>
              </div>
              <div>
                <Clock3 size={23} aria-hidden="true" />
                <strong>{availability.unknown}</strong>
                <span>Status unknown</span>
              </div>
            </div>
            <p className="muted">
              {feed.kind} · {feed.connected ? 'Updated' : 'Updates stopped'}{' '}
              {ageLabel(ws.now, feed.lastSeen)}
            </p>
            <p>
              <strong>Payment at the shop</strong> · {shop.payments.join(', ')}
            </p>
            <p className="muted">{shop.amenities.join(' · ')}</p>
          </Panel>
          {shop.counter && (
            <Panel className="shop-counter">
              <SectionHeading
                title="Staffed drop-off"
                action={
                  <Badge tone={queue.status === 'open' ? 'green' : 'amber'}>
                    {counterStateLabels[queue.status]}
                  </Badge>
                }
              />
              <p>
                {queue.status === 'open'
                  ? `${queue.waiting} waiting · ~${queue.etaMinutes} min until staff can take your bag`
                  : `Next staffed opening ${queue.nextOpening ?? 'is unavailable'}`}
              </p>
              <ActionLink
                to={`/customer/drop-off/${shop.id}`}
                variant={queue.status === 'open' ? 'primary' : 'secondary'}
              >
                View counter
              </ActionLink>
            </Panel>
          )}
        </div>
        <div className="stack">
          <div className="shop-section" hidden={hiddenOnPhone('busy')}>
            <ShopBusyHours ws={ws} shopId={shopId} />
          </div>
          <div className="shop-section" hidden={hiddenOnPhone('info')}>
            <ActionLink to={`/customer/reports/new?shop=${shopId}`}>Report an issue</ActionLink>
          </div>
        </div>
      </div>
      {!availability.washer.free && !availability.dryer.free && (
        <div className="banner split">
          <span>
            {!hours.open
              ? 'This shop is currently closed.'
              : 'There are no confirmed free machines here.'}
          </span>
          <ActionLink to="/customer/explore?available=1&open=1">Find alternatives</ActionLink>
        </div>
      )}
      <div className="shop-section" hidden={hiddenOnPhone('machines')}>
      <Panel id="shop-machines">
        <SectionHeading
          title="Machines at this shop"
          description="Select a machine to track your laundry or report a problem."
        />
        <div className="row wrap shop-machine-filters">
          <select
            aria-label="Machine type"
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            <option value="any">{phone ? 'All types' : 'All machines'}</option>
            <option value="washer">Washers</option>
            <option value="dryer">Dryers</option>
          </select>
          <select
            aria-label="Machine status"
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="any">Any status</option>
            {Object.entries(machineStateLabels).map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Minimum capacity"
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
          >
            <option value="0">{phone ? 'Any size' : 'Any capacity'}</option>
            {[8, 10, 12, 16].map((kg) => (
              <option key={kg} value={kg}>
                {kg} kg or more
              </option>
            ))}
          </select>
        </div>
        {(type !== 'any' || state !== 'any' || size > 0) && (
          <div className="split">
            <span role="status">{machines.length} {plural(machines.length, 'machine')} shown</span>
            <Button variant="ghost" onClick={() => {
              setType('any')
              setState('any')
              setSize(0)
            }}>Show all machines</Button>
          </div>
        )}
        {machines.length ? (
          <div className="shop-machine-lists">
            {(['washer', 'dryer'] as const).map((kind) => {
              const group = machines.filter((machine) => machine.type === kind)
              if (!group.length) return null
              const Icon = kind === 'washer' ? WashingMachine : Wind
              return (
                <section key={kind} aria-labelledby={kind + '-heading'}>
                  <h3 id={kind + '-heading'}>
                    <Icon size={19} aria-hidden="true" />
                    {kind === 'washer' ? 'Washers' : 'Dryers'}
                  </h3>
                  {group.map((machine) => (
                    <MachineCard key={machine.id} machine={machine} ws={ws} />
                  ))}
                </section>
              )
            })}
          </div>
        ) : (
          <EmptyState
            title="No machines match"
            description="Try another size or check nearby shops."
            action={<ActionLink to={at('/customer/explore', new URLSearchParams({
              open: '1', available: '1', type, capacity: String(size),
            }))}>Find free machines nearby</ActionLink>}
          />
        )}
      </Panel>
      </div>
      <ComparisonTray ws={ws} />
      {directions && (
        <Dialog
          title={`Locate ${shop.name}`}
          description="Where the shop is in Bandar Sunway."
          onClose={() => setDirections(false)}
        >
          <AreaMap shops={[shop]} ws={ws} />
          <p className="muted">
            {shop.location} · {shop.distanceKm.toFixed(1)} km away
          </p>
          <Button variant="primary" onClick={() => setDirections(false)}>
            Done
          </Button>
        </Dialog>
      )}
    </div>
  )
}

export function Compare() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const [priority, setPriority] = useState('availability')
  const shops = ws.comparison.map((id) => ws.shops[id]).filter(Boolean)
  const data = shops.map((shop) => ({
    shop,
    counts: shopAvailability(ws, shop),
    open: getHoursInfo(shop.hours, ws.now),
    queue: getQueueInfo(ws, shop),
    machines: shopMachines(ws, shop.id),
    price: Math.min(
      ...shopMachines(ws, shop.id)
        .filter((m) => m.type === 'washer')
        .map((m) => m.price),
    ),
  }))
  const choice = [...data].sort(
    (a, b) =>
      (priority === 'distance'
        ? nearest(a.shop, b.shop)
        : priority === 'price'
          ? a.price - b.price
          : b.counts.washer.free + b.counts.dryer.free - (a.counts.washer.free + a.counts.dryer.free)) ||
      nearest(a.shop, b.shop),
  )[0]
  const rows = [
    { label: 'Distance', cells: data.map((item) => `${item.shop.distanceKm.toFixed(1)} km`) },
    {
      label: 'Washers free',
      cells: data.map((item) => `${item.counts.washer.free} of ${item.counts.washer.total}`),
    },
    {
      label: 'Dryers free',
      cells: data.map((item) => `${item.counts.dryer.free} of ${item.counts.dryer.total}`),
    },
    {
      label: 'Capacities',
      cells: data.map(
        (item) =>
          `${[...new Set(item.machines.map((machine) => machine.capacityKg))].sort((a, b) => a - b).join(', ')} kg`,
      ),
    },
    {
      label: 'Wash price from',
      cells: data.map((item) => (Number.isFinite(item.price) ? money(item.price) : '—')),
    },
    { label: 'Self-service', cells: data.map((item) => item.open.label) },
    { label: 'Payment', cells: data.map((item) => item.shop.payments.join(', ')) },
    {
      label: 'Soonest estimated finish',
      cells: data.map((item) => {
        const estimates = item.machines
          .filter((machine) => machine.supportsTimer && machineState(ws, machine) === 'in-use')
          .map((machine) => currentCycle(ws, machine)?.endsAt ?? Infinity)
        const soonest = Math.min(...estimates)
        return Number.isFinite(soonest)
          ? `~${minutesLabel(Math.ceil(Math.max(0, soonest - ws.now) / 60_000))}`
          : '—'
      }),
    },
    {
      label: 'Feed',
      cells: data.map((item) =>
        ws.integrations[item.shop.id].connected
          ? `Updated ${ageLabel(ws.now, ws.integrations[item.shop.id].lastSeen)}`
          : 'Offline',
      ),
    },
    {
      label: 'Staffed drop-off',
      cells: data.map((item) =>
        item.shop.counter
          ? `${counterStateLabels[item.queue.status]}${item.queue.etaMinutes !== null ? ` · ~${item.queue.etaMinutes} min` : ''}`
          : '—',
      ),
    },
  ]
  return (
    <div className="stack">
      <PageHeader
        title="Compare laundromats"
        description="Compare current availability and practical details side by side."
        back={{ to: '/customer/explore', label: 'Find laundry' }}
        actions={
          shops.length ? (
            <Button onClick={() => dispatch({ type: 'clear-comparison' })}>Clear comparison</Button>
          ) : undefined
        }
      />
      {shops.length < 2 ? (
        <Panel>
          <EmptyState
            title="Choose at least two laundromats"
            description="Add shops to your comparison as you browse."
            icon={<GitCompareArrows size={26} />}
            action={
              <ActionLink to="/customer/explore" variant="primary">
                Find laundry
              </ActionLink>
            }
          />
        </Panel>
      ) : (
        <Panel className="compare-panel">
          <div className="split compare-reason">
            <p>
              <strong>{choice.shop.name}</strong>{' '}
              {priority === 'distance'
                ? 'is the closest.'
                : priority === 'price'
                  ? 'has the lowest starting wash price.'
                  : `has ${choice.counts.washer.free + choice.counts.dryer.free} confirmed free machines.`}
            </p>
            <label className="row">
              <span>Prioritise</span>
              <select value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="availability">Availability</option>
                <option value="distance">Distance</option>
                <option value="price">Starting price</option>
              </select>
            </label>
          </div>
          <ScrollRegion label="Laundromat comparison">
            <table className="table compare-table">
              <thead>
                <tr>
                  <th scope="col">Details</th>
                  {shops.map((shop) => (
                    <th scope="col" key={shop.id}>
                      <div className="row">
                        <Link className="text-link" to={shopHref(shop.id)}>
                          {shop.name}
                        </Link>
                        <Button
                          className="icon-button"
                          variant="ghost"
                          aria-label={`Remove ${shop.name} from comparison`}
                          onClick={() => dispatch({ type: 'toggle-comparison', shopId: shop.id })}
                        >
                          <X size={17} aria-hidden="true" />
                        </Button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.cells.map((cell, index) => (
                      <td key={shops[index].id}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </Panel>
      )}
    </div>
  )
}
