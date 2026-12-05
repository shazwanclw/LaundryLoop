export interface TeamVersion<State> {
  state: State
  version: number
  writeId: string | null
}

export interface TeamRepository<State> {
  read(after?: number): Promise<TeamVersion<State> | null>
  save(state: State, version: number, writeId: string): Promise<TeamVersion<State> | null>
}

export interface TeamSyncView {
  phase: 'saved' | 'saving' | 'error' | 'offline' | 'conflict'
  message?: string
}

export function createTeamSync<State>(
  repository: TeamRepository<State>,
  replace: (state: State) => void,
  newWriteId: () => string,
) {
  const listeners = new Set<() => void>()
  let view: TeamSyncView = { phase: 'saved' }
  let current: TeamVersion<State> | undefined
  let queued: State | undefined
  let attempt: { state: State; version: number; id: string } | undefined
  let saving = false
  let reading = false

  function show(phase: TeamSyncView['phase'], message?: string) {
    view = { phase, message }
    listeners.forEach((listener) => listener())
  }

  function load(next: TeamVersion<State>) {
    current = next
    queued = undefined
    attempt = undefined
    replace(next.state)
    show('saved')
  }

  async function flush() {
    if (saving || !current || view.phase === 'conflict') return
    saving = true
    show('saving')
    try {
      while (attempt || queued !== undefined) {
        if (!attempt) {
          attempt = { state: queued!, version: current.version, id: newWriteId() }
          queued = undefined
        }
        let result = await repository.save(attempt.state, attempt.version, attempt.id)
        if (!result) {
          result = await repository.read()
          if (!result || result.writeId !== attempt.id) {
            show(
              'conflict',
              'A teammate saved a newer version first. Your unsaved changes are still in this tab.',
            )
            return
          }
        }
        // The write ID also acknowledges a commit whose original response was lost.
        current = result
        attempt = undefined
      }
      show('saved')
    } catch {
      show('error', 'Supabase hasn’t confirmed this save. Keep this tab open and retry the save.')
    } finally {
      saving = false
    }
  }

  async function refresh() {
    if (!current || reading || saving || attempt || queued !== undefined || view.phase === 'conflict')
      return
    reading = true
    const observed = current.version
    try {
      const next = await repository.read(observed)
      if (current.version !== observed || saving || attempt || queued !== undefined) return
      if (next) load(next)
      else if (view.phase === 'offline') show('saved')
    } catch {
      if (!saving && !attempt && queued === undefined)
        show('offline', 'Supabase is unreachable. This tab is showing the last loaded team workspace.')
    } finally {
      reading = false
    }
  }

  async function loadLatest() {
    if (view.phase !== 'conflict' || reading) return
    reading = true
    try {
      const next = await repository.read()
      if (!next) throw new Error('Workspace unavailable')
      load(next)
    } catch {
      show(
        'conflict',
        'The latest team version couldn’t be loaded. Your unsaved changes are still in this tab.',
      )
    } finally {
      reading = false
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => view,
    load,
    change(state: State) {
      if (view.phase === 'conflict') return Promise.resolve()
      queued = state
      return view.phase === 'error' ? Promise.resolve() : flush()
    },
    retry: flush,
    refresh,
    loadLatest,
  }
}
