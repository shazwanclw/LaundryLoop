import { create } from 'zustand'
import { ownedShops } from './domain/selectors'
import type { Workspace } from './domain/types'
import { useWorkspace } from './store'

export type Account = { kind: 'guest' } | { kind: 'customer'; name: string } | { kind: 'owner'; username: string }

/** Accounts given to laundromat owners. One with a shopId only sees that shop. */
const SHOP_OWNER = 'admin'
const businessAccounts: Record<string, { password: string; shopId?: string }> = {
  [SHOP_OWNER]: { password: 'admin', shopId: 'loop-lagoon' },
  group: { password: 'group' },
}

const STORE = 'laundryloop-account'
export const SHORTEST_PASSWORD = 8

interface Saved {
  account?: Account
  /** Names people registered on this device, by username. Passwords are never kept. */
  registered: Record<string, string>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function readAccount(value: unknown): Account | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === 'guest') return { kind: 'guest' }
  if (value.kind === 'customer' && typeof value.name === 'string') return { kind: 'customer', name: value.name }
  if (value.kind === 'owner' && typeof value.username === 'string' && Object.hasOwn(businessAccounts, value.username))
    return { kind: 'owner', username: value.username }
  return undefined
}

function readSaved(): Saved {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '{}')
    if (!isRecord(saved)) return { registered: {} }
    const registered = isRecord(saved.registered) ? Object.entries(saved.registered) : []
    return {
      account: readAccount(saved.account),
      registered: Object.fromEntries(registered.filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    }
  } catch {
    return { registered: {} }
  }
}

interface AccountStore extends Saved {
  /** True after Log out, so that the next person starts from the home page. */
  left: boolean
}

export const useAccount = create<AccountStore>(() => ({ ...readSaved(), left: false }))

function save(next: Saved, left = false) {
  useAccount.setState({ ...next, left }, true)
  try {
    localStorage.setItem(STORE, JSON.stringify(next))
  } catch {
    // Without storage, the person stays logged in until the page is reloaded.
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === STORE) useAccount.setState({ account: undefined, ...readSaved() })
})

const usernameOf = (typed: string) => typed.trim().toLowerCase()

function enterAsCustomer(name: string, registered: Saved['registered']) {
  const { ws, dispatch } = useWorkspace.getState()
  dispatch({ type: 'save-preferences', preferences: { ...ws.preferences, displayName: name } })
  save({ account: { kind: 'customer', name }, registered })
}

export function logIn(typedUsername: string, password: string) {
  const username = usernameOf(typedUsername)
  const { registered } = useAccount.getState()
  const business = Object.hasOwn(businessAccounts, username) ? businessAccounts[username] : undefined
  if (business) {
    if (business.password !== password) return false
    useWorkspace.getState().setBranch('')
    save({ account: { kind: 'owner', username }, registered })
    return true
  }
  // Passwords are not kept, so a registered name only needs one of the right length.
  if (!Object.hasOwn(registered, username) || password.length < SHORTEST_PASSWORD) return false
  enterAsCustomer(registered[username], registered)
  return true
}

export const usernameTaken = (typed: string) => {
  const username = usernameOf(typed)
  return Object.hasOwn(businessAccounts, username) || Object.hasOwn(useAccount.getState().registered, username)
}

export function register(name: string, typedUsername: string) {
  const { registered } = useAccount.getState()
  enterAsCustomer(name.trim(), { ...registered, [usernameOf(typedUsername)]: name.trim() })
}

export const continueAsGuest = () =>
  save({ account: { kind: 'guest' }, registered: useAccount.getState().registered })

export const logOut = () => save({ registered: useAccount.getState().registered }, true)

export const accountHome = (account: Account) => (account.kind === 'owner' ? '/operator/overview' : '/customer/overview')

/** The shops in the business view. Without a business login, View as opens the same shop as SHOP_OWNER. */
export function businessShops(ws: Workspace, ownerId: string, account: Account | undefined) {
  const { shopId } = businessAccounts[account?.kind === 'owner' ? account.username : SHOP_OWNER]
  return ownedShops(ws, ownerId).filter((shop) => !shopId || shop.id === shopId)
}
