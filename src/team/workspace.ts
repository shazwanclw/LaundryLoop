import { create } from 'zustand'
import { applyTeamWorkspace, useWorkspace } from '../store'
import { localDemo } from './mode'
import { openCloudWorkspace } from './supabase'
import { createTeamSync, type TeamSyncView } from './sync'
import { newId } from '../id'

type Connection = Awaited<ReturnType<typeof openCloudWorkspace>>
type TeamController = ReturnType<typeof createTeamSync<Connection['initial']['state']>>
let active: TeamController | undefined
let started = false

interface CloudWorkspaceState {
  connection: 'loading' | 'ready' | 'unavailable'
  error?: string
  sync: TeamSyncView
  retryConnection: () => Promise<void>
  retrySave: () => Promise<void> | undefined
  loadLatest: () => Promise<void> | undefined
}

function attach(connection: Connection) {
  const controller = createTeamSync(connection.repository, applyTeamWorkspace, newId)
  active = controller
  controller.load(connection.initial)
  controller.subscribe(() => {
    const sync = controller.getSnapshot()
    useWorkspace.setState({ teamConflict: sync.phase === 'conflict' })
    useCloudWorkspace.setState({ sync })
  })
  useCloudWorkspace.setState({
    connection: 'ready',
    error: undefined,
    sync: controller.getSnapshot(),
  })
}

async function connect() {
  useCloudWorkspace.setState({ connection: 'loading', error: undefined })
  try {
    attach(await openCloudWorkspace())
  } catch (error) {
    useCloudWorkspace.setState({
      connection: 'unavailable',
      error: error instanceof Error ? error.message : 'Your saved information couldn’t be opened.',
    })
  }
}

export const useCloudWorkspace = create<CloudWorkspaceState>(() => ({
  connection: 'loading',
  sync: { phase: 'saved' },
  retryConnection: async () => {
    if (useCloudWorkspace.getState().connection === 'unavailable') await connect()
  },
  retrySave: () => active?.retry(),
  loadLatest: () => active?.loadLatest(),
}))

export function startCloudWorkspace() {
  if (localDemo || started) return
  started = true
  void connect()

  // The first open tab moves the clock. When it closes, the browser hands over to the next one.
  const runClock = () => useWorkspace.setState({ runsClock: true })
  if ('locks' in navigator)
    void navigator.locks.request('laundryloop-clock', () => {
      runClock()
      return new Promise(() => {})
    })
  else runClock()

  const unsubscribe = useWorkspace.subscribe((state, previous) => {
    if (state.workspaceRevision !== previous.workspaceRevision) void active?.change(state.ws)
  })
  function refresh() {
    if (document.visibilityState === 'visible') void active?.refresh()
  }
  function warnUnsaved(event: BeforeUnloadEvent) {
    const { phase } = useCloudWorkspace.getState().sync
    if (phase === 'saving' || phase === 'error' || phase === 'conflict') {
      event.preventDefault()
      event.returnValue = ''
    }
  }
  const polling = window.setInterval(refresh, 3500)
  window.addEventListener('focus', refresh)
  window.addEventListener('beforeunload', warnUnsaved)
  import.meta.hot?.dispose(() => {
    unsubscribe()
    window.clearInterval(polling)
    window.removeEventListener('focus', refresh)
    window.removeEventListener('beforeunload', warnUnsaved)
  })
}
