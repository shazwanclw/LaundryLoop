import { useEffect, useLayoutEffect, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'

/** What a page looked like when the user left it, so going back puts them where they were. */
interface Visit {
  key: string
  path: string
  y: number
  /** Sideways position of each row marked with data-keep-scroll. */
  rows: Record<string, number>
  /** Filters, tabs and searches held with useKept. */
  kept: Record<string, unknown>
}

const STORE = 'laundryloop-visits'
const RESTORE_MS = 2500

/** The place of the current page in this tab's history, counted by the router. */
const position = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

function readVisits(): Record<number, Visit> {
  const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  if (load?.type === 'navigate') return {}
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<number, Visit>
  } catch {
    return {}
  }
}

const visits = readVisits()
let current = position()
let restoring = false
let returned = false
let handled = ''

/** Forgets where the user was on earlier pages, for when everything starts again. */
export function forgetVisits() {
  for (const index of Object.keys(visits).map(Number)) if (index !== current) delete visits[index]
}

/** True when the user came back to this page, rather than opening it afresh. */
export const cameBack = () => returned

const rowsOnPage = () => document.querySelectorAll<HTMLElement>('[data-keep-scroll]')

function restore(visit: Visit) {
  const started = performance.now()
  let frame = 0
  const root = document.documentElement
  restoring = true
  root.dataset.restoring = ''
  function stop() {
    cancelAnimationFrame(frame)
    restoring = false
    delete root.dataset.restoring
    for (const event of ['wheel', 'touchstart', 'keydown'] as const) window.removeEventListener(event, stop)
  }
  function step() {
    window.scrollTo({ top: visit.y, behavior: 'instant' })
    let settled = Math.abs(window.scrollY - visit.y) < 2
    for (const row of rowsOnPage()) {
      const left = visit.rows[row.dataset.keepScroll ?? '']
      if (left === undefined) continue
      row.scrollTo({ left, behavior: 'instant' })
      if (Math.abs(row.scrollLeft - left) > 2) settled = false
    }
    if (settled || performance.now() - started > RESTORE_MS) frame = requestAnimationFrame(stop)
    else frame = requestAnimationFrame(step)
  }
  for (const event of ['wheel', 'touchstart', 'keydown'] as const)
    window.addEventListener(event, stop, { passive: true })
  step()
  return stop
}

/** Remembers the scroll position of every page in this tab and restores it on the way back. */
export function useRememberedScroll() {
  const { key, pathname } = useLocation()
  const action = useNavigationType()

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    function save({ target }: Event) {
      const visit = visits[current]
      if (restoring || !visit) return
      if (target === document) visit.y = window.scrollY
      else if (target instanceof HTMLElement && target.dataset.keepScroll)
        visit.rows[target.dataset.keepScroll] = target.scrollLeft
    }
    function store() {
      try {
        sessionStorage.setItem(STORE, JSON.stringify(visits))
      } catch {
        // Without storage, positions still last until the page is reloaded.
      }
    }
    document.addEventListener('scroll', save, { capture: true, passive: true })
    window.addEventListener('pagehide', store)
    return () => {
      document.removeEventListener('scroll', save, { capture: true })
      window.removeEventListener('pagehide', store)
    }
  }, [])

  useLayoutEffect(() => {
    // React runs effects twice in development. The second run must not look like coming back.
    if (handled === key) return returned ? restore(visits[current]) : undefined
    handled = key
    const from = visits[current]
    current = position()
    const visit = visits[current]
    returned = action === 'POP' && visit?.key === key
    if (returned) return restore(visit)
    if (action === 'REPLACE' && visit?.path === pathname) {
      visit.key = key
      return
    }
    if (action === 'PUSH')
      for (const index of Object.keys(visits).map(Number)) if (index > current) delete visits[index]
    const samePage = action === 'PUSH' && from?.path === pathname
    visits[current] = { key, path: pathname, y: samePage ? window.scrollY : 0, rows: {}, kept: {} }
    if (!samePage) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [key, pathname, action])
}

/** useState for filters, tabs and searches that should still be set when the user comes back. */
export function useKept<T>(name: string, initial: T | (() => T)) {
  const { key } = useLocation()
  const state = useState<T>(() => {
    const visit = visits[position()]
    if (visit?.key === key && name in visit.kept) return visit.kept[name] as T
    return initial instanceof Function ? initial() : initial
  })
  const [value] = state
  useEffect(() => {
    const visit = visits[current]
    if (visit) visit.kept[name] = value
  }, [name, value])
  return state
}

/** Leaves a page that is finished with: back to the last page, or to `to` when there is none. */
export function useGoBack(to: string) {
  const navigate = useNavigate()
  return () => void (visits[position() - 1] ? navigate(-1) : navigate(to, { replace: true }))
}

/** Goes to the page the user was on. Opens `to` when there is none, for example from a shared link. */
export function BackLink({
  to,
  label,
  className,
  children,
}: {
  to: string
  label: string
  className: string
  /** Receives the label, or "Back" when the last page was a different one. */
  children: (name: string) => ReactNode
}) {
  const navigate = useNavigate()
  const from = visits[position() - 1]
  const name = !from || from.path === to ? label : 'Back'
  function goBack(event: MouseEvent) {
    if (!from || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return
    event.preventDefault()
    navigate(-1)
  }
  return (
    <Link className={className} to={to} replace={!from} onClick={goBack}>
      {children(name)}
    </Link>
  )
}
