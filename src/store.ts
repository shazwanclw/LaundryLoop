import { create } from 'zustand'
import { applyCommand } from './domain/commands'
import { addExamples } from './domain/examples'
import { simplifyCases } from './domain/olderCases'
import { reportPlaces } from './domain/issues'
import { accepted, rejected } from './domain/mutations'
import { createSeed, MINUTE } from './domain/seed'
import { clockSpeeds } from './domain/simulation'
import type { Command, PlaceId, Result, Workspace } from './domain/types'
import { localDemo } from './team/mode'

const STORAGE_KEY = 'laundryloop.workspace.v1'
const MAX_SNAPSHOT = 3_500_000
const OWNER_DEFAULT = 'owner-01'

type StorageStatus = 'saved' | 'memory' | 'cloud'
type FlashTone = 'success' | 'error' | 'alert'

interface Snapshot {
  ws: Workspace
  /** Every business account belongs to this owner. */
  ownerId: string
  branchId: string
  savedAt?: number
}
interface WorkspaceStore extends Snapshot {
  storageStatus: StorageStatus
  workspaceRevision: number
  teamConflict: boolean
  toast?: { message: string; tone: FlashTone; id: number; detail?: string; href?: string }
  dispatch: (command: Command) => Result
  setBranch: (id: string) => void
  flash: (message: string, tone?: FlashTone, more?: { detail: string; href?: string }) => void
  dismissToast: () => void
  /** Counts how often everything went back to the start. */
  restarts: number
  /** Only one tab moves the clock, so that two open tabs do not save over each other. */
  runsClock: boolean
  /** Puts everything back to the start, with the clock waiting or already running. */
  reset: (running?: boolean) => Result
  exportSnapshot: () => string
  importSnapshot: (raw: string) => Result
  tick: (elapsedMilliseconds: number) => void
}

let lastTickSaved = 0

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringList(value: unknown) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function hasHours(value: unknown) {
  return (
    record(value) &&
    Object.values(value).every(
      (hours) => record(hours) && typeof hours.open === 'string' && typeof hours.close === 'string',
    )
  )
}

function hasCounter(value: unknown) {
  return (
    value === undefined ||
    (record(value) &&
      hasHours(value.hours) &&
      typeof value.accepting === 'boolean' &&
      Number.isFinite(value.capacity) &&
      Number.isFinite(value.minutesPerHandover) &&
      Number.isFinite(value.cutoffMinutes) &&
      Array.isArray(value.services) &&
      value.services.every(
        (service) =>
          record(service) &&
          typeof service.id === 'string' &&
          typeof service.name === 'string' &&
          Number.isFinite(service.pricePerBag),
      ))
  )
}

/** Older saves hold event text written before the wording changed. */
const retiredWording = [
  [' · simulated feed', ''],
  ['Simulated controller reported', 'The machine controller reported'],
  ['The simulated integration reported', 'The machine feed reported'],
  ['Check the simulated source and', 'Check the source and'],
] as const

/** What a new visitor starts with. */
export function startingWorkspace() {
  const ws = createSeed()
  addExamples(ws)
  return ws
}

/** A report or case is about a machine that exists, or about a place in the shop. */
const hasSubject = (ws: Workspace, item: { machineId?: string; place?: PlaceId }) =>
  item.place ? Object.hasOwn(reportPlaces, item.place) : Boolean(ws.machines[item.machineId ?? ''])

function decodeSnapshot(raw: string): Snapshot | undefined {
  if (raw.length > MAX_SNAPSHOT) return undefined
  try {
    const text = retiredWording.reduce((all, [from, to]) => all.replaceAll(from, to), raw)
    const parsed: unknown = JSON.parse(text)
    if (!record(parsed) || !record(parsed.ws)) return undefined
    const ws = parsed.ws as unknown as Workspace
    const maps = [
      ws.owners,
      ws.shops,
      ws.machines,
      ws.integrations,
      ws.cycles,
      ws.tracking,
      ws.reports,
      ws.cases,
      ws.tickets,
      ws.orders,
      ws.notifications,
      ws.incidents,
      ws.preferences,
      ws.preferences?.alerts,
    ]
    if (
      ws.schemaVersion !== 1 ||
      !Number.isFinite(ws.now) ||
      ws.now < Date.UTC(2026, 0, 1) ||
      ws.now > Date.UTC(2100, 0, 1) ||
      !['presentation', 'auto'].includes(ws.clockMode) ||
      maps.some((map) => !record(map)) ||
      [ws.events, ws.favourites, ws.comparison, ws.follows].some((list) => !Array.isArray(list)) ||
      !Object.keys(ws.shops).length
    )
      return undefined
    if (
      [...ws.favourites, ...ws.comparison].some(
        (id) => typeof id !== 'string' || !Object.hasOwn(ws.shops, id),
      ) ||
      ws.follows.some((id) => typeof id !== 'string' || !Object.hasOwn(ws.machines, id)) ||
      ws.comparison.length > 3
    )
      return undefined
    if (
      Object.values(ws.shops).some(
        (shop) =>
          typeof shop.name !== 'string' ||
          typeof shop.location !== 'string' ||
          typeof shop.area !== 'string' ||
          !hasHours(shop.hours) ||
          !isStringList(shop.payments) ||
          !isStringList(shop.amenities) ||
          !hasCounter(shop.counter) ||
          !ws.owners[shop.ownerId] ||
          !ws.integrations[shop.id],
      ) ||
      Object.values(ws.machines).some(
        (machine) =>
          !ws.shops[machine.shopId] ||
          typeof machine.label !== 'string' ||
          !Number.isFinite(machine.capacityKg),
      ) ||
      Object.values(ws.tickets).some(
        (ticket) => !ws.shops[ticket.shopId]?.counter || typeof ticket.id !== 'string',
      ) ||
      Object.values(ws.orders).some((order) => !ws.tickets[order.ticketId]) ||
      Object.values(ws.reports).some(
        (report) => !ws.cases[report.caseId] || !hasSubject(ws, report),
      ) ||
      Object.values(ws.cases).some(
        (item) => !Array.isArray(item.timeline) || !hasSubject(ws, item),
      ) ||
      Object.values(ws.tracking).some((item) => !ws.machines[item.machineId]) ||
      typeof ws.preferences.displayName !== 'string' ||
      (ws.checks !== undefined &&
        (!record(ws.checks) || Object.values(ws.checks).some((check) => !ws.shops[check.shopId] || !Array.isArray(check.results))))
    )
      return undefined
    simplifyCases(ws)
    if (ws.clockSpeed !== undefined && !clockSpeeds.includes(ws.clockSpeed)) delete ws.clockSpeed
    // Saves from before machine checks get the same starting history as a new workspace.
    if (!ws.checks) addExamples(ws)

    const ownerId = ws.owners[OWNER_DEFAULT] ? OWNER_DEFAULT : Object.keys(ws.owners)[0]
    const branchId =
      typeof parsed.branchId === 'string' && ws.shops[parsed.branchId]?.ownerId === ownerId
        ? parsed.branchId
        : ''
    return {
      ws,
      ownerId,
      branchId,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : undefined,
    }
  } catch {
    return undefined
  }
}

function readInitial(): Snapshot & { storageStatus: StorageStatus } {
  const fallback: Snapshot = { ws: startingWorkspace(), ownerId: OWNER_DEFAULT, branchId: '' }
  if (!localDemo) return { ...fallback, storageStatus: 'cloud' }
  try {
    const snapshot = decodeSnapshot(window.localStorage.getItem(STORAGE_KEY) ?? '') ?? fallback
    if (snapshot.ws.clockMode === 'auto' && snapshot.savedAt) {
      const minutes = Math.min(1440, ((Date.now() - snapshot.savedAt) * (snapshot.ws.clockSpeed ?? 1)) / MINUTE)
      if (minutes > 0)
        snapshot.ws = applyCommand(
          snapshot.ws,
          { type: 'advance-time', minutes },
          snapshot.ownerId,
        ).workspace
    }
    return { ...snapshot, storageStatus: 'saved' }
  } catch {
    return { ...fallback, storageStatus: 'memory' }
  }
}

function persist(snapshot: Snapshot): StorageStatus {
  if (!localDemo) return 'cloud'
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ws: snapshot.ws,
        ownerId: snapshot.ownerId,
        branchId: snapshot.branchId,
        savedAt: Date.now(),
      }),
    )
    return 'saved'
  } catch {
    return 'memory'
  }
}

export function decodeTeamWorkspace(value: unknown) {
  return decodeSnapshot(JSON.stringify({ ws: value }))?.ws
}

export function readPreviousBrowserWorkspace() {
  try {
    return decodeSnapshot(window.localStorage.getItem(STORAGE_KEY) ?? '')?.ws
  } catch {
    return undefined
  }
}

export function applyTeamWorkspace(ws: Workspace) {
  useWorkspace.setState((state) => {
    const ownerId = ws.owners[state.ownerId]
      ? state.ownerId
      : (Object.keys(ws.owners)[0] ?? OWNER_DEFAULT)
    return { ws, ownerId, branchId: ws.shops[state.branchId]?.ownerId === ownerId ? state.branchId : '' }
  })
}

export const useWorkspace = create<WorkspaceStore>((set, get) => ({
  ...readInitial(),
  workspaceRevision: 0,
  teamConflict: false,
  restarts: 0,
  runsClock: localDemo,
  dispatch(command) {
    const state = get()
    if (state.teamConflict) return rejected('Load the latest save before making another change.')
    const { workspace, result } = applyCommand(state.ws, command, state.ownerId)
    if (result.ok) {
      set({
        ws: workspace,
        storageStatus: persist({ ...state, ws: workspace }),
        workspaceRevision: state.workspaceRevision + 1,
      })
    }
    return result
  },
  setBranch(id) {
    const state = get()
    if (id && state.ws.shops[id]?.ownerId !== state.ownerId) return
    set({ branchId: id, storageStatus: persist({ ...state, branchId: id }) })
  },
  flash(message, tone = 'success', more) {
    set({ toast: { message, tone, id: Date.now(), ...more } })
  },
  dismissToast() {
    set({ toast: undefined })
  },
  reset(running = false) {
    const state = get()
    if (state.teamConflict) return rejected('Load the latest save before resetting the workspace.')
    const ws = startingWorkspace()
    if (running) ws.clockMode = 'auto'
    if (state.ws.clockSpeed) ws.clockSpeed = state.ws.clockSpeed
    const next = { ws, ownerId: OWNER_DEFAULT, branchId: '' }
    set({
      ...next,
      storageStatus: persist(next),
      workspaceRevision: state.workspaceRevision + 1,
      restarts: state.restarts + 1,
      toast: undefined,
    })
    return accepted()
  },
  exportSnapshot() {
    const { ws, ownerId, branchId } = get()
    return JSON.stringify({ ws, ownerId, branchId }, null, 2)
  },
  importSnapshot(raw) {
    if (get().teamConflict) return rejected('Load the latest save before importing a backup.')
    const snapshot = decodeSnapshot(raw)
    if (!snapshot) return rejected('Choose a valid LaundryLoop version 1 workspace backup.')
    set({
      ...snapshot,
      storageStatus: persist(snapshot),
      workspaceRevision: get().workspaceRevision + 1,
    })
    return accepted()
  },
  tick(elapsedMilliseconds) {
    const state = get()
    if (
      state.teamConflict ||
      state.ws.clockMode !== 'auto' ||
      !state.runsClock ||
      elapsedMilliseconds <= 0
    )
      return
    const minutes = Math.min(1440, (elapsedMilliseconds * (state.ws.clockSpeed ?? 1)) / MINUTE)
    const { workspace, result } = applyCommand(
      state.ws,
      { type: 'advance-time', minutes },
      state.ownerId,
    )
    if (!result.ok) return
    const eventChanged =
      workspace.events.at(-1)?.id !== state.ws.events.at(-1)?.id ||
      Object.keys(workspace.notifications).length !== Object.keys(state.ws.notifications).length ||
      Object.values(workspace.tracking).some(
        (item) => item.completedAt !== state.ws.tracking[item.id]?.completedAt,
      )
    const changed =
      eventChanged ||
      (Math.floor(state.ws.now / MINUTE) !== Math.floor(workspace.now / MINUTE) && Date.now() - lastTickSaved > 5000)
    if (changed) lastTickSaved = Date.now()
    set({
      ws: workspace,
      storageStatus: changed ? persist({ ...state, ws: workspace }) : state.storageStatus,
      workspaceRevision: changed ? state.workspaceRevision + 1 : state.workspaceRevision,
    })
  },
}))
