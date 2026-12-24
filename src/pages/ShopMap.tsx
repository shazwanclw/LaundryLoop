import { LocateFixed, WashingMachine } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { getHoursInfo, money, shopAvailability, shopHref, shopMachines } from '../domain/selectors'
import type { Shop, Workspace } from '../domain/types'
import { shopPhoto } from '../shopPhoto'

const plural = (n: number, one: string) => (n === 1 ? one : `${one}s`)
/** Where the customer is, in phone map pixels. */
const you = { x: 385, y: 348 }

/** What a customer needs to know before anything else: is it open, and is anything free? */
export function shopStatus(ws: Workspace, shop: Shop) {
  const counts = shopAvailability(ws, shop)
  const free = counts.washer.free + counts.dryer.free
  if (!getHoursInfo(shop.hours, ws.now).open) return { tone: 'closed', label: 'Closed' }
  if (counts.unknown === counts.washer.total + counts.dryer.total)
    return { tone: 'closed', label: 'Status unknown' }
  return free ? { tone: 'free', label: `${free} free` } : { tone: 'busy', label: 'None free' }
}

function pinState(ws: Workspace, shop: Shop, matches?: Map<string, number>) {
  const counts = shopAvailability(ws, shop)
  const open = getHoursInfo(shop.hours, ws.now).open
  const free = matches?.get(shop.id) ?? counts.washer.free + counts.dryer.free
  const unknown = counts.unknown === counts.washer.total + counts.dryer.total
  return {
    tone: !open ? 'closed' : unknown ? 'unknown' : free > 0 ? 'free' : 'busy',
    description: !open ? 'Closed' : unknown ? 'Status unknown' : `${free} ${matches ? 'matches' : 'free machines'}`,
  }
}

function Pin({ size = 18 }: { size?: number }) {
  return (
    <>
      <svg className="map-pin-shape" viewBox="0 0 40 48" aria-hidden="true">
        <path d="M20 1a19 19 0 0 1 19 19c0 9.5-6.2 14.5-12.5 19.2L20 46.5l-6.5-7.3C7.2 34.5 1 29.5 1 20A19 19 0 0 1 20 1Z" />
      </svg>
      <WashingMachine size={size} strokeWidth={2.1} aria-hidden="true" />
    </>
  )
}

export function AreaMap({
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
    <div className={`area-map ${compact ? 'area-map-compact' : ''}`} aria-label="Bandar Sunway shop map">
      <div className="map-body">
        <img className="map-base" src="/map.svg" alt="" />
        {shops.map((shop) => {
          const { tone, description } = pinState(ws, shop, pins)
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
              <Pin size={15} />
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
              <Pin size={15} />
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

const MAP_SIZE = 940
type Box = { left: number; top: number; right: number; bottom: number }
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

type Spot = { x: number; y: number }

/** Map positions in pixels, with crowded pins nudged apart so each one can be seen and tapped. */
function spreadPins(shops: Shop[]) {
  const gap = 52
  const spots = shops.map((shop) => ({ x: (shop.x / 100) * MAP_SIZE, y: (shop.y / 100) * MAP_SIZE }))
  for (let round = 0; round < 40; round++) {
    let settled = true
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]]
        const [dx, dy] = [b.x - a.x || 1, b.y - a.y || 1]
        const distance = Math.hypot(dx, dy)
        if (distance >= gap) continue
        settled = false
        const push = (gap - distance) / 2 / distance
        a.x -= dx * push
        a.y -= dy * push
        b.x += dx * push
        b.y += dy * push
      }
    if (settled) break
  }
  return new Map<string, Spot>(shops.map((shop, index) => [shop.id, spots[index]]))
}

/** Shop names that fit beside their pins without covering another pin or name. Nearest shops go first. */
function readableNames(shops: Shop[], spots: Map<string, Spot>) {
  const pin = ({ x, y }: Spot): Box => ({ left: x - 20, right: x + 20, top: y - 46, bottom: y + 2 })
  const taken = [...[...spots.values()].map(pin), { left: you.x - 14, right: you.x + 14, top: you.y - 14, bottom: you.y + 14 }]
  const names = new Set<string>()
  for (const shop of [...shops].sort((a, b) => a.distanceKm - b.distanceKm)) {
    const at = pin(spots.get(shop.id)!)
    const name = { left: at.right + 1, right: at.right + 8 + shop.name.length * 7.4, top: at.top + 8, bottom: at.top + 32 }
    if (name.right > MAP_SIZE - 6 || taken.some((box) => overlaps(name, box))) continue
    taken.push(name)
    names.add(shop.id)
  }
  return names
}

/** The phone map: a street map people can drag around, with shop cards to swipe along the bottom. */
export function PhoneMap({
  shops,
  ws,
  selected,
  onSelect,
  pins,
}: {
  shops: Shop[]
  ws: Workspace
  selected: string
  onSelect: (id: string) => void
  pins?: Map<string, number>
}) {
  const view = useRef<HTMLDivElement>(null)
  const cards = useRef<HTMLDivElement>(null)
  const settle = useRef<number | undefined>(undefined)
  const current = shops.find((shop) => shop.id === selected) ?? shops[0]
  const shown = shops.map((shop) => shop.id).join()
  const spots = useMemo(() => spreadPins(shops), [shown])
  const names = useMemo(() => readableNames(shops, spots), [shown])

  function centre(at: Spot, behavior: ScrollBehavior) {
    const element = view.current
    element?.scrollTo({
      left: at.x - element.clientWidth / 2,
      // Sit above the middle, so the shop cards never cover the chosen pin.
      top: at.y - element.clientHeight * 0.36,
      behavior,
    })
  }

  const moved = useRef(false)
  useEffect(() => {
    centre(spots.get(current.id)!, moved.current ? 'smooth' : 'instant')
    moved.current = true
    const track = cards.current
    const card = track?.children[shops.indexOf(current)] as HTMLElement | undefined
    if (track && card) {
      const left = card.offsetLeft - (track.clientWidth - card.clientWidth) / 2
      if (Math.abs(track.scrollLeft - left) > 4) track.scrollTo({ left, behavior: 'smooth' })
    }
  }, [current.id, shown])
  useEffect(() => () => window.clearTimeout(settle.current), [])

  function pickCentredCard() {
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const track = cards.current
      if (!track) return
      const middle = track.scrollLeft + track.clientWidth / 2
      const slides = Array.from(track.children) as HTMLElement[]
      const index = slides.findIndex((card) => middle < card.offsetLeft + card.offsetWidth + 6)
      if (shops[index]) onSelect(shops[index].id)
    }, 140)
  }

  return (
    <section className="phone-map" aria-label="Bandar Sunway shop map">
      <div className="phone-map-view" ref={view}>
        <div className="phone-map-ground" style={{ width: MAP_SIZE, height: MAP_SIZE }}>
          <img className="map-base" src="/map.svg" alt="" />
          <span className="map-you" style={{ left: you.x, top: you.y }} role="img" aria-label="You are here" />
          {shops.map((shop) => {
            const { tone, description } = pinState(ws, shop, pins)
            const chosen = shop.id === current.id
            return (
              <button
                key={shop.id}
                type="button"
                className={`map-pin map-pin-${tone} ${chosen ? 'map-pin-selected' : ''}`}
                style={{ left: spots.get(shop.id)!.x, top: spots.get(shop.id)!.y }}
                aria-pressed={chosen}
                aria-label={`${shop.name}, ${description}`}
                onClick={() => onSelect(shop.id)}
              >
                <Pin size={chosen ? 25 : 18} />
                {names.has(shop.id) && <span className="map-pin-name">{shop.name}</span>}
              </button>
            )
          })}
        </div>
      </div>
      <button type="button" className="map-locate" aria-label="Go to my location" onClick={() => centre(you, 'smooth')}>
        <LocateFixed size={22} aria-hidden="true" />
      </button>
      <div className="map-cards" ref={cards} onScroll={pickCentredCard}>
        {shops.map((shop) => {
          const status = shopStatus(ws, shop)
          const counts = shopAvailability(ws, shop)
          const hours = getHoursInfo(shop.hours, ws.now)
          return (
            <Link key={shop.id} className="map-card" to={shopHref(shop.id)} aria-current={shop.id === current.id || undefined}>
              <img src={shopPhoto(ws, shop.id)} width={960} height={600} alt="" loading="lazy" />
              <span>
                <strong>{shop.name}</strong>
                <span className="map-card-line">
                  <b data-tone={status.tone}>{status.label}</b> · {shop.distanceKm.toFixed(1)} km · {shop.area}
                </span>
                <span className="map-card-tags">
                  <i>
                    {counts.washer.free} {plural(counts.washer.free, 'washer')}
                  </i>
                  <i>
                    {counts.dryer.free} {plural(counts.dryer.free, 'dryer')}
                  </i>
                </span>
                <span className="map-card-line">
                  <em data-open={hours.open}>{hours.label}</em> · from{' '}
                  {money(Math.min(...shopMachines(ws, shop.id).map((machine) => machine.price)))}
                </span>
              </span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
