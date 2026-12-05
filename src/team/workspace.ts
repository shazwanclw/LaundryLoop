import { create } from 'zustand'
import { applyTeamWorkspace, useWorkspace } from '../store'
import { localDemo } from './mode'
import { createTeamWorkspace, joinTeamWorkspace, restoreTeamSession } from './supabase'
import { createTeamSync, type TeamSyncView } from './sync'

type Connection = NonNullable<Awaited<ReturnType<typeof restoreTeamSession>>>
type TeamController = ReturnType<typeof createTeamSync<Connection['initial']['state']>>
let active: TeamController | undefined
let started = false

interface TeamWorkspaceState {
  connection: 'loading' | 'join' | 'working' | 'ready' | 'unavailable'
  code?: string
  error?: string
  sync: TeamSyncView
  createWorkspace: () => Promise<void>
  joinWorkspace: (code: string) => Promise<void>
  retryConnection: () => Promise<void>
  retrySave: () => Promise<void> | undefined
  loadLatest: () => Promise<void> | undefined
}

function attach(connection: Connection) {
  const controller = createTeamSync(connection.repository, applyTeamWorkspace, () => crypto.randomUUID())
  active = controller
  controller.load(connection.initial)
  controller.subscribe(() => {
    const sync = controller.getSnapshot()
    useWorkspace.setState({ teamConflict: sync.phase === 'conflict' })
    useTeamWorkspace.setState({ sync })
  })
  useTeamWorkspace.setState({
    connection: 'ready',
    code: connection.id,
    error: undefined,
    sync: controller.getSnapshot(),
  })
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The Supabase workspace couldn’t be opened.'
}

async function connect(open: () => Promise<Connection>) {
  if (useTeamWorkspace.getState().connection === 'working' || active) return
  useTeamWorkspace.setState({ connection: 'working', error: undefined })
  try {
    attach(await open())
  } catch (error) {
    useTeamWorkspace.setState({ connection: 'join', error: message(error) })
  }
}

async function restore() {
  if (active) return
  useTeamWorkspace.setState({ connection: 'loading', error: undefined })
  try {
    const workspace = await restoreTeamSession()
    if (workspace) attach(workspace)
    else useTeamWorkspace.setState({ connection: 'join' })
  } catch (error) {
    useTeamWorkspace.setState({ connection: 'unavailable', error: message(error) })
  }
}

export const useTeamWorkspace = create<TeamWorkspaceState>(() => ({
  connection: 'loading',
  sync: { phase: 'saved' },
  createWorkspace: () => connect(createTeamWorkspace),
  joinWorkspace: (code) => connect(() => joinTeamWorkspace(code)),
  retryConnection: restore,
  retrySave: () => active?.retry(),
  loadLatest: () => active?.loadLatest(),
}))

export function startTeamWorkspace() {
  if (localDemo || started) return
  started = true
  void restore()

  const unsubscribe = useWorkspace.subscribe((state, previous) => {
    if (state.workspaceRevision !== previous.workspaceRevision) void active?.change(state.ws)
  })
  function refresh() {
    if (document.visibilityState === 'visible') void active?.refresh()
  }
  function warnUnsaved(event: BeforeUnloadEvent) {
    const { phase } = useTeamWorkspace.getState().sync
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
