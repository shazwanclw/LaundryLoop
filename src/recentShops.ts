import { useEffect } from 'react'
import { CUSTOMER_ID } from './domain/selectors'
import type { Shop, Workspace } from './domain/types'
import { useWorkspace } from './store'

const STORE = 'laundryloop-recent-shops'
const LIMIT = 8

/** When each shop was last opened on this device. */
function readViewed(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    return saved && typeof saved === 'object' ? (saved as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function rememberShop(shopId: string, at: number) {
  const { [shopId]: _, ...others } = readViewed()
  const newest = Object.entries(others).slice(-(LIMIT * 2 - 1))
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries([...newest, [shopId, at]])))
  } catch {
    // The list is only a shortcut, so a browser that blocks storage simply goes without it.
  }
}

export function forgetRecentShops() {
  try {
    localStorage.removeItem(STORE)
  } catch {
    // Nothing was kept.
  }
}

/** Adds the shop on this page to Recently viewed. */
export function useRememberShop(shopId: string | undefined) {
  const known = useWorkspace((state) => Boolean(shopId && state.ws.shops[shopId]))
  useEffect(() => {
    if (shopId && known) rememberShop(shopId, useWorkspace.getState().ws.now)
  }, [shopId, known])
}

/** Shops the customer opened, washed at or dropped laundry at, newest first. */
export function recentShops(ws: Workspace): { shop: Shop; visited: boolean }[] {
  const latest = new Map(Object.entries(readViewed()))
  const visited = new Set<string>()
  function visit(shopId: string, at: number) {
    visited.add(shopId)
    latest.set(shopId, Math.max(at, latest.get(shopId) ?? 0))
  }
  for (const item of Object.values(ws.tracking))
    if (item.completedAt !== undefined) visit(ws.machines[item.machineId].shopId, item.completedAt)
  for (const ticket of Object.values(ws.tickets))
    if (ticket.customerId === CUSTOMER_ID && ticket.status === 'handed-over') visit(ticket.shopId, ticket.updatedAt)
  return [...latest]
    .reverse()
    .sort(([, a], [, b]) => b - a)
    .flatMap(([id]) => (ws.shops[id] ? [{ shop: ws.shops[id], visited: visited.has(id) }] : []))
    .slice(0, LIMIT)
}
