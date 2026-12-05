import { describe, expect, it } from 'vitest'
import { createSeed } from '../src/domain/seed'
import { decodeTeamWorkspace, useWorkspace } from '../src/store'

describe('shared workspace import', () => {
  it('loads a valid earlier snapshot', () => {
    const state = createSeed()
    expect(decodeTeamWorkspace(state)).toEqual(state)
  })

  it('rejects a snapshot missing a required payment list without changing the current workspace', () => {
    const state = createSeed()
    Reflect.deleteProperty(state.shops['loop-lagoon'], 'payments')
    const before = useWorkspace.getState().ws
    expect(useWorkspace.getState().importSnapshot(JSON.stringify({ ws: state })).ok).toBe(false)
    expect(useWorkspace.getState().ws).toBe(before)
  })

  it('rejects a staffed counter that has no service list', () => {
    const state = createSeed()
    Reflect.deleteProperty(state.shops['loop-lagoon'].counter!, 'services')
    expect(decodeTeamWorkspace(state)).toBeUndefined()
  })
})
