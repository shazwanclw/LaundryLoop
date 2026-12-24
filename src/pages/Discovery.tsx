import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Flag,
  GitCompareArrows,
  Heart,
  Layers3,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UsersRound,
  WalletCards,
  WashingMachine,
  Wind,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { analyticsDate, buildUsageAnalytics, earliestHistoryDate, hourLabel } from '../domain/analytics'
import { checkedWhen, checkStatus } from '../domain/checks'
import { customerActivity, laundryTimer, linkedReportCase } from '../domain/activity'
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
  subjectLabel,
} from '../domain/selectors'
import type { BrowseFilters } from '../domain/selectors'
import type { Machine, Shop, Workspace } from '../domain/types'
import { useWorkspace } from '../store'
import { Select } from '../Select'
import {
  ActionLink,
  Badge,
  BrowseSearch,
  Button,
  Choices,
  Cover,
  Dialog,
  EmptyState,
  Field,
  FilterOptions,
  MachineBadge,
  PageHeader,
  Panel,
  phoneLayout,
  Popup,
  ScrollRegion,
  SectionHeading,
  useMediaQuery,
  useSlides,
} from '../ui'
import { recentShops, useRememberShop } from '../recentShops'
import { shopPhoto } from '../shopPhoto'
import { BackLink, cameBack, useKept } from '../visits'
import { AreaMap, PhoneMap, shopStatus } from './ShopMap'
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

/** Two small tiles: how many washers and dryers are free, and the lowest price of each. */
function FreeTiles({ ws, shop, only }: { ws: Workspace; shop: Shop; only?: BrowseFilters['type'] }) {
  const { open } = getHoursInfo(shop.hours, ws.now)
  const tiles = (['washer', 'dryer'] as const)
    .filter((type) => !only || only === 'any' || only === type)
    .map((type) => ({ type, machines: shopMachines(ws, shop.id).filter((machine) => machine.type === type) }))
    .filter(({ machines }) => machines.length)
  return (
    <ul className="free-tiles">
      {tiles.map(({ type, machines }) => {
        const states = machines.map((machine) => machineState(ws, machine))
        // Closed shops and stopped feeds have no live count, so the tile only says what is there.
        const live = open && states.some((state) => state !== 'unknown')
        const free = live ? states.filter((state) => state === 'available').length : 0
        const count = live ? free : machines.length
        const Icon = type === 'washer' ? WashingMachine : Wind
        return (
          <li key={type} data-kind={type} data-free={free > 0}>
            <span className="glance-icon">
              <Icon size={17} strokeWidth={2.1} aria-hidden="true" />
            </span>
            <p>
              <strong>
                {count} {plural(count, type)}
                {live && ' free'}
              </strong>{' '}
              <span>from {money(Math.min(...machines.map((machine) => machine.price)))}</span>
            </p>
          </li>
        )
      })}
    </ul>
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
    if (compact)
      return (
        <article className="place place-compact" id={`shop-card-${shop.id}`}>
          <div className="place-photo">
            <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
            <span className="place-status" data-tone={summary.tone}>
              {summary.label}
            </span>
            {saveButton}
          </div>
          <div className="place-lines">
            <div>
              <h3>
                <Link to={destination}>{shop.name}</Link>
              </h3>
              <span>
                <MapPin size={15} aria-hidden="true" />
                {shop.distanceKm.toFixed(1)} km
              </span>
            </div>
            <p>
              From {money(Math.min(...machines.map((machine) => machine.price)))} · {hours.label}
            </p>
            <p className="place-free">
              <WashingMachine size={16} aria-hidden="true" />
              {counts.washer.free} {plural(counts.washer.free, 'washer')}, {counts.dryer.free}{' '}
              {plural(counts.dryer.free, 'dryer')} free
            </p>
            <p className="place-tags">
              <span>
                <WalletCards size={14} aria-hidden="true" />
                {shop.payments.join(' or ')}
              </span>
              {shop.counter && <span>Drop-off</span>}
            </p>
          </div>
        </article>
      )
    return (
      <article
        className={`place ${selected ? 'shop-selected' : ''}`}
        id={`shop-card-${shop.id}`}
      >
        <div className="place-photo">
          <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
          <span className="place-status" data-tone={summary.tone}>
            {summary.label}
          </span>
          {saveButton}
          <Button
            variant="ghost"
            className="icon-button compare-button"
            aria-label={`${compared ? 'Remove' : 'Compare'} ${shop.name}`}
            aria-pressed={compared}
            onClick={toggleComparison}
          >
            <GitCompareArrows size={18} aria-hidden="true" />
          </Button>
        </div>
        <div className="place-head">
          <div className="place-facts">
            <h3>
              <Link to={destination}>{shop.name}</Link>
            </h3>
            <p>
              {shop.distanceKm.toFixed(1)} km · {shop.area}
            </p>
            <p>
              {matchCount !== undefined
                ? `${matchCount} ${plural(matchCount, 'machine')} ${matchCount === 1 ? 'matches' : 'match'}`
                : quiet && `Quietest ${timeRange(quiet.hour)}`}
            </p>
          </div>
          <Link className="place-open" to={destination}>
            {query.size ? 'View machines' : 'View shop'}
          </Link>
        </div>
        <FreeTiles ws={ws} shop={shop} only={machineFilters?.type} />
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
        {!feed.connected && <span>Last update {ageLabel(ws.now, feed.lastSeen)}</span>}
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

const minutesLeft = (ms: number) => `${Math.max(1, Math.ceil(ms / 60_000))} min left`

/** The customer's laundry in progress, so every task can be picked up again from Home. */
function RightNow({ ws }: { ws: Workspace }) {
  const { running, finished, ticket, openReports } = customerActivity(ws)
  const items: {
    key: string
    to: string
    icon: LucideIcon
    title: string
    detail: string
    done?: boolean
    /** Running laundry can be customised from here. */
    laundryId?: string
  }[] = []
  for (const session of finished) {
    const machine = ws.machines[session.machineId]
    if (!machine) continue
    items.push({
      key: session.id,
      to: `/customer/my-laundry?session=${session.id}`,
      icon: Check,
      title: `${machine.label} is done`,
      detail:
        session.kind === 'verified' ? `Ready to collect · ${ws.shops[machine.shopId].name}` : 'Your timer ended · check the machine',
      done: true,
    })
  }
  for (const session of running) {
    const machine = ws.machines[session.machineId]
    if (!machine) continue
    const timer = laundryTimer(ws, session)
    const remaining = timer ? timer.endsAt - ws.now : 0
    const status = timer
      ? remaining > 0 ? minutesLeft(remaining) : 'Finishing'
      : machineStateLabels[machineState(ws, machine)]
    items.push({
      key: session.id,
      to: `/customer/my-laundry?session=${session.id}`,
      icon: machine.type === 'dryer' ? Wind : WashingMachine,
      title: machine.label,
      detail: `${status} · ${ws.shops[machine.shopId].name}`,
      laundryId: session.id,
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
      detail: `${caseStatusLabels[status]} · ${subjectLabel(ws, report)}`,
    })
  }
  if (!items.length) return null
  return (
    <section className="right-now" aria-labelledby="right-now-title">
      <h2 id="right-now-title">Right now</h2>
      <ul className="right-now-list">
        {items.map(({ key, to, icon: Icon, title, detail, done, laundryId }) => (
          <li key={key}>
            <Link to={to} className={`right-now-item${done ? ' right-now-done' : ''}`}>
              <span className="right-now-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <span className="right-now-text">
                <strong>{title}</strong>
                <span>{detail}</span>
              </span>
              {!laundryId && <ArrowRight size={16} aria-hidden="true" />}
            </Link>
            {laundryId && (
              <Link
                className="right-now-alerts"
                to={`/customer/notifications/customise?laundry=${encodeURIComponent(laundryId)}`}
                aria-label={`Customise notifications for ${title}`}
              >
                <BellRing size={19} aria-hidden="true" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

interface Highlight {
  title: string
  action: string
  to: string
  art: string
}

/** Short messages beside a picture. They move on by themselves until someone touches or focuses them. */
function HomeHighlights({ slides }: { slides: Highlight[] }) {
  const { track, index, show, onScroll } = useSlides(slides.length)
  const [playing, setPlaying] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => show((index + 1) % slides.length), 5500)
    return () => window.clearTimeout(timer)
  }, [playing, index, slides.length])
  return (
    <section className="highlights" aria-label="Highlights">
      <div className="highlights-track" ref={track} onScroll={onScroll} onPointerDown={() => setPlaying(false)} onFocus={() => setPlaying(false)}>
        {slides.map((slide, position) => (
          <Link key={slide.art} to={slide.to} tabIndex={position === index ? undefined : -1} aria-hidden={position !== index || undefined}>
            <span>
              <strong>{slide.title}</strong>
              <span>
                {slide.action} <ChevronRight size={17} aria-hidden="true" />
              </span>
            </span>
            <img src={`/art/${slide.art}.webp`} width={350} height={420} alt="" />
          </Link>
        ))}
      </div>
      <span className="highlights-dots" aria-hidden="true">
        {slides.map((slide, position) => (
          <i key={slide.art} data-on={position === index} />
        ))}
      </span>
    </section>
  )
}

const bannerArt = ['basket', 'bag-light', 'stack-light']

/** The staffed counters open now, one banner each. */
function CounterBanners({ counters }: { counters: { shop: Shop; detail: string }[] }) {
  const { track, index, onScroll } = useSlides(counters.length)
  if (!counters.length)
    return (
      <Link className="counter-closed" to="/customer/drop-off">
        <strong>Staffed drop-off is closed right now</strong>
        <span>See opening hours</span>
      </Link>
    )
  return (
    <section className="counter-banners" aria-label="Staffed drop-off">
      <div className="counter-track" data-keep-scroll="counters" ref={track} onScroll={onScroll}>
        {counters.map(({ shop, detail }, position) => (
          <article className="counter-banner" key={shop.id}>
            <h2>Staffed drop-off</h2>
            <p>
              {shop.name},<br />
              {detail}
            </p>
            <Link to={`/customer/drop-off/${shop.id}`}>View counter</Link>
            <img src={`/art/${bannerArt[position % bannerArt.length]}.webp`} width={527} height={435} alt="" loading="lazy" />
          </article>
        ))}
      </div>
      {counters.length > 1 && (
        <span className="counter-dots" aria-hidden="true">
          {counters.map(({ shop }, position) => (
            <i key={shop.id} data-on={position === index} />
          ))}
        </span>
      )}
    </section>
  )
}

/** Shops the customer opened, washed at or dropped laundry at, newest first. */
function RecentlyViewed({ ws }: { ws: Workspace }) {
  const shops = recentShops(ws)
  return (
    <section className="recent-section" aria-labelledby="recent-title">
      <h2 id="recent-title">Recently viewed</h2>
      {shops.length ? (
        <ul className="recent-shops" data-keep-scroll="recent">
          {shops.map(({ shop, visited }) => {
            const status = shopStatus(ws, shop)
            return (
              <li key={shop.id}>
                <Link to={shopHref(shop.id)}>
                  <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
                  <strong>{shop.name}</strong>
                  <span>
                    {shop.distanceKm.toFixed(1)} km · {status.label}
                  </span>
                  {visited && (
                    <em>
                      <Check size={13} strokeWidth={3} aria-hidden="true" /> From My Laundry
                    </em>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="recent-empty">Shops you open or use will show up here.</p>
      )}
    </section>
  )
}

export function CustomerOverview() {
  const ws = useWorkspace((state) => state.ws)
  const phone = useMediaQuery(phoneLayout)
  const [search, setSearch] = useKept('search', '')
  const navigate = useNavigate()
  const shops = Object.values(ws.shops).sort(nearest)
  const available = shops.map((shop) => ({ shop, counts: shopAvailability(ws, shop) }))
  const dispatch = useWorkspace((state) => state.dispatch)
  const area = ws.preferences.defaultArea
  const closest = available
    .filter((item) => item.counts.washer.free + item.counts.dryer.free > 0)
    .sort((a, b) => Number(b.shop.area === area) - Number(a.shop.area === area))
    .slice(0, phone ? 5 : 2)
    .map((item) => item.shop)
  const counters = shops
    .map((shop) => ({ shop, counter: getQueueInfo(ws, shop) }))
    .filter((item) => item.shop.counter && item.counter.status === 'open')
  const staffed = counters[0]
  const areas = [...new Set(shops.map((shop) => shop.area))].sort()
  const bagFrom = Math.min(
    ...shops.flatMap((shop) => shop.counter?.services.map((service) => service.pricePerBag) ?? []),
  )
  const filters = (type?: 'washer' | 'dryer', quickCapacity?: number) => {
    const params = new URLSearchParams({ available: '1', open: '1' })
    if (type) params.set('type', type)
    if (quickCapacity) params.set('capacity', String(quickCapacity))
    if (ws.preferences.defaultArea) params.set('area', ws.preferences.defaultArea)
    return at('/customer/explore', params)
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault()
    const params = new URLSearchParams()
    if (search.trim()) params.set('q', search.trim())
    if (!search.trim() && area) params.set('area', area)
    if (ws.preferences.preferredType !== 'any') params.set('type', ws.preferences.preferredType)
    navigate(at('/customer/explore', params))
  }

  if (phone)
    return (
      <div className="overview stack">
        <div className="home-top">
          <Cover edge="arc">
            <h1 className="sr-only">Find laundry nearby</h1>
            <label className="home-area">
              <MapPin size={17} aria-hidden="true" />
              <Select
                aria-label="Your area"
                value={area}
                onChange={(event) =>
                  dispatch({
                    type: 'save-preferences',
                    preferences: { ...ws.preferences, defaultArea: event.target.value },
                  })
                }
              >
                <option value="">Bandar Sunway, Selangor</option>
                {areas.map((name) => (
                  <option key={name} value={name}>
                    {name}, Bandar Sunway
                  </option>
                ))}
              </Select>
              <ChevronDown size={18} aria-hidden="true" />
            </label>
            <form role="search" className="hero-search" onSubmit={submitSearch}>
              <Search size={21} aria-hidden="true" />
              <input
                aria-label="Search laundromats"
                placeholder="Find laundry nearby"
                enterKeyHint="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <Button variant="primary" type="submit" aria-label="Search" hidden={!search.trim()}>
                <ArrowRight size={20} aria-hidden="true" />
              </Button>
            </form>
            <HomeHighlights
              slides={[
                {
                  title: 'Fresh laundry, without the wait.',
                  action: 'See what’s free now',
                  to: '/customer/explore?available=1&open=1',
                  art: 'washer-light',
                },
                {
                  title: `Leave it with staff. Wash or dry and fold from ${money(bagFrom)} a bag.`,
                  action: 'Find a counter',
                  to: '/customer/drop-off',
                  art: 'bag-light',
                },
                {
                  title: 'Duvet day? Big washers take 12 kg and up.',
                  action: 'Find a big washer',
                  to: filters('washer', 12),
                  art: 'stack-light',
                },
              ]}
            />
          </Cover>
          <nav className="home-shortcuts" aria-label="Shortcuts">
            {[
              { to: filters('washer'), art: 'washer', label: 'Washers' },
              { to: filters('dryer'), art: 'dryer', label: 'Dryers' },
              { to: '/customer/drop-off', art: 'bag', label: 'Drop-off' },
              { to: filters('washer', 12), art: 'stack', label: '12 kg and up' },
            ].map(({ to, art, label }) => (
              <Link key={art} to={to}>
                <img src={`/art/${art}.webp`} width={200} height={240} alt="" />
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <RightNow ws={ws} />
        <section className="nearby-section" aria-labelledby="nearby-title">
          <header className="home-heading">
            <h2 id="nearby-title">Open nearby</h2>
            <Link to="/customer/explore?available=1&open=1" aria-label="See all open laundromats">
              <ChevronRight size={22} aria-hidden="true" />
            </Link>
          </header>
          {closest.length ? (
            <div className="nearby-grid" data-keep-scroll="nearby">
              {closest.map((shop) => (
                <ShopCard shop={shop} ws={ws} key={shop.id} compact />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No confirmed availability nearby"
              description="Check opening hours and the latest machine updates."
              action={<ActionLink to="/customer/explore">Find laundry</ActionLink>}
            />
          )}
        </section>
        <CounterBanners
          counters={counters.slice(0, 3).map(({ shop, counter }) => ({
            shop,
            detail: counter.etaMinutes ? `about ${counter.etaMinutes} min wait` : 'no wait right now',
          }))}
        />
        <RecentlyViewed ws={ws} />
      </div>
    )

  return (
    <div className="overview stack">
      <RightNow ws={ws} />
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
            onSubmit={submitSearch}
          >
            <Search size={19} aria-hidden="true" />
            <input
              aria-label="Search laundromats"
              placeholder="Shop name or area"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button variant="primary" type="submit" aria-label="Search">
              Search
            </Button>
          </form>
          <div className="hero-shortcuts">
            <Link to={filters('washer')}>
              <WashingMachine size={15} aria-hidden="true" />
              Washers free now
            </Link>
            <Link to={filters('dryer')}>
              <Wind size={15} aria-hidden="true" />
              Dryers free now
            </Link>
            <Link to="/customer/drop-off">Drop-off</Link>
            <Link to={filters('washer', 12)}>
              <Layers3 size={15} aria-hidden="true" />
              12 kg and up
            </Link>
          </div>
        </div>
        <img className="hero-photo" src="/shops/hero.jpg" width={1536} height={1024} alt="" />
      </section>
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
        <section className="stack map-section">
          <SectionHeading
            title="Nearby map"
            action={
              <Link className="text-link" to="/customer/explore?view=map">
                Open map <ArrowRight size={16} aria-hidden="true" />
              </Link>
            }
          />
          <AreaMap shops={[...shops.slice(0, 3), ...shops.slice(5, 7)]} ws={ws} compact />
        </section>
      </div>
      <ComparisonTray ws={ws} />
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
      <RecentlyViewed ws={ws} />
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
  heading,
}: {
  heading: ReactNode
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

  const search = (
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
  )

  return (
    <>
    {phone ? <Cover>{heading}{search}</Cover> : heading}
    <Panel className="browse-controls">
      {!phone && search}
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
            <Select value={filters.type} onChange={(event) => update({ type: event.target.value })}>
              <option value="any">All machines</option>
              <option value="washer">Washer</option>
              <option value="dryer">Dryer</option>
            </Select>
          </Field>
          <Field label="Minimum capacity">
            <Select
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
            </Select>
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
            <Select value={filters.area} onChange={(event) => update({ area: event.target.value })}>
              <option value="">All neighbourhoods</option>
              {areas.map((area) => (
                <option key={area}>{area}</option>
              ))}
            </Select>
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
            <Select
              value={filters.payment}
              onChange={(event) => update({ payment: event.target.value })}
            >
              <option value="">Any method</option>
              {payments.map((payment) => (
                <option key={payment}>{payment}</option>
              ))}
            </Select>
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
    </>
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

export function Explore() {
  const ws = useWorkspace((state) => state.ws)
  const phone = useMediaQuery(phoneLayout)
  const { params, setParams, update, filters } = useFilters()
  const [sort, setSort] = useKept('sort', 'nearest')
  const [selected, setSelected] = useKept('selected', '')
  const [pagination, setPagination] = useKept('page', { key: '', page: 1 })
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
      (phone || (a.id !== selected && b.id !== selected) ? sortValue(a) - sortValue(b) : a.id === selected ? -1 : 1) ||
      nearest(a, b),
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
      <FilterBar
        heading={
          <PageHeader
            title="Find laundry"
            description="Choose a shop by distance, price and free machines."
          />
        }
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
          <Select
            aria-label="Sort laundromats"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="nearest">Nearest first</option>
            <option value="free">Most free machines</option>
            <option value="price">Lowest price</option>
            <option value="soonest">Soonest estimated finish</option>
          </Select>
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
        phone && mapMode ? (
          <div className="phone-map-frame">
            {viewSwitch}
            <PhoneMap
              ws={ws}
              shops={results}
              selected={selected}
              onSelect={setSelected}
              pins={showMatches ? matches : undefined}
            />
          </div>
        ) : (
        <div className={mapMode ? 'explore-split' : ''}>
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
              selected={selected}
              onSelect={setSelected}
              pins={showMatches ? matches : undefined}
            />
          )}
        </div>
        )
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
      {!(phone && mapMode) && (
        <Pager
          page={page}
          total={results.length}
          size={8}
          onPage={(next) => setPagination({ key, page: next })}
        />
      )}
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
    <Link to={machineHref(machine)} className="discovery-machine-card" data-state={machineState(ws, machine)}>
      <span className="machine-picture" aria-hidden="true">
        <img src={`/art/${machine.type}.webp`} width={200} height={240} alt="" loading="lazy" />
      </span>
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
  const [day, setDay] = useKept('day', 'all')
  const [showFigures, setShowFigures] = useKept('figures', false)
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
            <Select value={day} onChange={(event) => setDay(event.target.value)}>
              <option value="all">All days</option>
              {[1, 2, 3, 4, 5, 6, 0].map((index) => (
                <option key={index} value={index}>{busyHoursDays[index]}</option>
              ))}
            </Select>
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
  const share = (part: number, total: number) => `${total ? Math.round((part / total) * 100) : 0}%`
  return (
    <section className="shop-glance" aria-label="Free machines right now">
      {(['washer', 'dryer'] as const).map((type) => {
        const { free, total } = counts[type]
        const Icon = type === 'washer' ? WashingMachine : Wind
        return (
          <div key={type} data-kind={type}>
            <span className="glance-icon">
              <Icon size={22} strokeWidth={2} aria-hidden="true" />
            </span>
            <p>
              <strong>
                {free} of {total}
              </strong>
              {plural(total, type)} free
            </p>
            <i aria-hidden="true">
              <b style={{ width: share(free, total) }} />
            </i>
          </div>
        )
      })}
      {quiet && (
        <div data-kind="quiet">
          <span className="glance-icon">
            <Clock3 size={22} strokeWidth={2} aria-hidden="true" />
          </span>
          <p>
            <strong>{hourLabel(quiet.hour)}</strong>
            is quietest
          </p>
          <i aria-hidden="true">
            <b style={{ width: share(quiet.utilization ?? 0, 100) }} />
          </i>
        </div>
      )}
    </section>
  )
}

interface MachineFilterValue {
  type: string
  state: string
  size: number
}
const noFilter: MachineFilterValue = { type: 'any', state: 'any', size: 0 }

/** One small button for every machine filter. Choices apply at once, and Cancel puts back what was set before. */
function MachineFilter({
  value,
  onChange,
  count,
}: {
  value: MachineFilterValue
  onChange: (value: MachineFilterValue) => void
  count: number
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [before, setBefore] = useState<MachineFilterValue>()
  const on = Number(value.type !== 'any') + Number(value.state !== 'any') + Number(value.size > 0)
  const close = () => setBefore(undefined)
  return (
    <>
      <button
        type="button"
        ref={button}
        className="filter-button"
        aria-label={on ? `Filter machines, ${on} on` : 'Filter machines'}
        aria-haspopup="dialog"
        aria-expanded={Boolean(before)}
        data-on={on > 0 || undefined}
        onClick={() => setBefore(value)}
      >
        <SlidersHorizontal size={19} aria-hidden="true" />
        {on > 0 && <span aria-hidden="true">{on}</span>}
      </button>
      {before && (
        <Popup title="Filter machines" anchor={button} onClose={close}>
          <Choices
            label="Type"
            options={[
              { value: 'any', label: 'Any' },
              { value: 'washer', label: 'Washers' },
              { value: 'dryer', label: 'Dryers' },
            ]}
            value={value.type}
            onChange={(type) => onChange({ ...value, type })}
          />
          <Choices
            label="Status"
            options={[
              { value: 'any', label: 'Any' },
              ...Object.entries(machineStateLabels).map(([id, label]) => ({ value: id, label })),
            ]}
            value={value.state}
            onChange={(state) => onChange({ ...value, state })}
          />
          <Choices
            label="Size"
            options={[
              { value: 0, label: 'Any' },
              ...[8, 10, 12, 16].map((kg) => ({ value: kg, label: `${kg} kg+` })),
            ]}
            value={value.size}
            onChange={(size) => onChange({ ...value, size })}
          />
          <p className="popup-count" role="status">
            {count} shown
          </p>
          <div className="popup-actions">
            <Button
              onClick={() => {
                onChange(before)
                close()
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={close}>
              OK
            </Button>
          </div>
        </Popup>
      )}
    </>
  )
}

/** When the shop's own staff last looked at every machine. */
function ShopChecked({ ws, shopId }: { ws: Workspace; shopId: string }) {
  const { last } = checkStatus(ws, shopId)
  if (!last) return null
  return (
    <p className="shop-checked">
      <ShieldCheck size={18} aria-hidden="true" />
      Machines checked by the shop {checkedWhen(ws.now, last.date)}
    </p>
  )
}

export function ShopDetail() {
  const { shopId = '' } = useParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const [params] = useSearchParams()
  const linkedType = params.get('type')
  const linkedState = params.get('state')
  const [type, setType] = useKept<string>('type', linkedType === 'washer' || linkedType === 'dryer' ? linkedType : 'any')
  const [state, setState] = useKept('state', linkedState && linkedState in machineStateLabels ? linkedState : 'any')
  const [size, setSize] = useKept('size', () => readFilters(params).minKg || 0)
  const [directions, setDirections] = useState(false)
  const phone = useMediaQuery(phoneLayout)
  const location = useLocation()
  const [tab, setTab] = useKept<ShopTab>(
    'tab',
    (location.state as { tab?: ShopTab } | null)?.tab ?? 'machines',
  )
  function setFilter(next: MachineFilterValue) {
    setType(next.type)
    setState(next.state)
    setSize(next.size)
  }
  const hiddenOnPhone = (section: ShopTab) => phone && tab !== section
  const linkedFilter = Boolean(linkedType || linkedState || params.has('capacity'))
  useEffect(() => {
    if (!linkedFilter || cameBack()) return
    const frame = requestAnimationFrame(() =>
      document.getElementById('shop-machines')?.scrollIntoView({ block: 'start' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [linkedFilter, shopId])
  const shop = ws.shops[shopId]
  useRememberShop(shopId)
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
  const reportHref = `/customer/reports/new?shop=${shopId}`

  return (
    <div className="stack shop-page">
      {phone ? (
        <>
          <div className="shop-photo">
            <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" fetchPriority="high" />
            <BackLink className="photo-button" to="/customer/explore" label="Back to Find laundry">
              {(name) => (
                <>
                  <ArrowLeft size={20} aria-hidden="true" />
                  <span className="sr-only">{name}</span>
                </>
              )}
            </BackLink>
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
              {!feed.connected && <span>Updates stopped {ageLabel(ws.now, feed.lastSeen)}</span>}
            </p>
            <ShopChecked ws={ws} shopId={shop.id} />
            <div className="pill-actions">
              <Button onClick={() => setDirections(true)}>
                <LocateFixed size={17} aria-hidden="true" />
                Location
              </Button>
              {shop.counter && (
                <ActionLink to={`/customer/drop-off/${shop.id}`}>
                  <UsersRound size={17} aria-hidden="true" />
                  Drop-off
                </ActionLink>
              )}
              <ActionLink to={reportHref} className="report-action">
                <Flag size={17} aria-hidden="true" />
                <span>Report</span>
              </ActionLink>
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
            <Button onClick={() => setDirections(true)}>
              <LocateFixed size={17} aria-hidden="true" />
              Location
            </Button>
            <ActionLink to={reportHref}>
              <Flag size={17} aria-hidden="true" />
              Report
            </ActionLink>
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
            <p>
              <strong>Payment at the shop</strong> · {shop.payments.join(', ')}
            </p>
            <p className="muted">{shop.amenities.join(' · ')}</p>
            {!phone && <ShopChecked ws={ws} shopId={shop.id} />}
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
            <ActionLink to={reportHref}>Report an issue</ActionLink>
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
          description="Select a machine to add it to My Laundry or report a problem."
          action={<MachineFilter value={{ type, state, size }} onChange={setFilter} count={machines.length} />}
        />
        {(type !== 'any' || state !== 'any' || size > 0) && (
          <div className="split">
            <span role="status">{machines.length} {plural(machines.length, 'machine')} shown</span>
            <Button variant="ghost" onClick={() => setFilter(noFilter)}>Show all machines</Button>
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
  const [priority, setPriority] = useKept('priority', 'availability')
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
              <Select value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="availability">Availability</option>
                <option value="distance">Distance</option>
                <option value="price">Starting price</option>
              </Select>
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
