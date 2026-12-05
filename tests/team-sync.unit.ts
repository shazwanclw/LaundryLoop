import { describe, expect, it, vi } from 'vitest'
import { createTeamSync, type TeamRepository } from '../src/team/sync'

interface Workspace {
  count: number
}

function fixture() {
  let sequence = 0
  let remote = { state: { count: 0 }, version: 1, writeId: null as string | null }
  let workspace = remote.state
  const read = vi.fn<TeamRepository<Workspace>['read']>(async (after) =>
    after === undefined || remote.version > after ? remote : null,
  )
  const save = vi.fn<TeamRepository<Workspace>['save']>(async (state, version, writeId) => {
    if (remote.version !== version) return null
    remote = { state, version: version + 1, writeId }
    return remote
  })
  const controller = createTeamSync(
    { read, save },
    (state) => {
      workspace = state
    },
    () => `write-${++sequence}`,
  )
  controller.load(remote)
  return {
    controller,
    save,
    read,
    getWorkspace: () => workspace,
    getRemote: () => remote,
    makeRemoteChange: (count: number) => {
      remote = { state: { count }, version: remote.version + 1, writeId: 'elsewhere' }
    },
    change(count: number) {
      workspace = { count }
      return controller.change(workspace)
    },
  }
}

describe('shared team workspace saves', () => {
  it('loads a teammate’s newer version when there are no pending edits', async () => {
    const app = fixture()
    app.makeRemoteChange(2)
    await app.controller.refresh()
    expect(app.getWorkspace().count).toBe(2)
    expect(app.read).toHaveBeenCalledWith(1)
  })

  it('serializes writes and saves the latest edit queued during a save', async () => {
    const app = fixture()
    const start = app.change(1)
    await app.change(2)
    await start
    expect(app.save).toHaveBeenCalledTimes(2)
    expect(app.getRemote().state.count).toBe(2)
    expect(app.controller.getSnapshot().phase).toBe('saved')
  })

  it('preserves unsaved changes when another teammate saves first', async () => {
    const app = fixture()
    app.makeRemoteChange(2)
    await app.change(1)
    expect(app.controller.getSnapshot().phase).toBe('conflict')
    expect(app.getRemote().state.count).toBe(2)
    expect(app.getWorkspace().count).toBe(1)
    await app.controller.loadLatest()
    expect(app.getWorkspace().count).toBe(2)
  })

  it('retries safely when the first write committed but its response was lost', async () => {
    const app = fixture()
    const underlyingSave = app.save.getMockImplementation()!
    app.save.mockImplementationOnce(async (...args) => {
      await underlyingSave(...args)
      throw new Error('Response lost')
    })
    await app.change(1)
    expect(app.controller.getSnapshot().phase).toBe('error')
    await app.controller.retry()
    expect(app.getRemote().version).toBe(2)
    expect(app.controller.getSnapshot().phase).toBe('saved')
  })
})
