import type { SupabaseClient } from '@supabase/supabase-js'
import type { Workspace } from '../domain/types'
import { decodeTeamWorkspace, readPreviousBrowserWorkspace } from '../store'
import { createSeed } from '../domain/seed'
import type { TeamRepository, TeamVersion } from './sync'

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const fields = 'id,state,version,write_id'
let client: Promise<SupabaseClient> | undefined

function configured() {
  if (!projectUrl || !publishableKey?.startsWith('sb_publishable_')) return false
  try {
    const url = new URL(projectUrl)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  } catch {
    return false
  }
}

async function getClient() {
  if (!configured())
    throw new Error(
      'LaundryLoop isn’t set up on this computer yet. Follow the setup steps in the README.',
    )
  client ??= import('@supabase/supabase-js')
    .then(({ createClient }) => createClient(projectUrl!, publishableKey!))
    .catch((error) => {
      client = undefined
      throw error
    })
  return client
}

function workspaceError(error?: { code?: string; message?: string }) {
  if (error?.code === 'PGRST205' || error?.code === 'PGRST202' || error?.code === '42P01') {
    return new Error('LaundryLoop’s storage isn’t set up yet. Follow the setup steps in the README.')
  }
  return new Error('Your saved information is unavailable. Check your connection and try again.')
}

async function session() {
  const supabase = await getClient()
  async function ensureGuest() {
    const current = await supabase.auth.getSession()
    if (current.error)
      throw new Error('LaundryLoop couldn’t restore your session. Try again.')
    if (current.data.session) return
    const guest = await supabase.auth.signInAnonymously()
    if (!guest.data.session || guest.error) {
      throw new Error(
        guest.error?.code === 'anonymous_provider_disabled'
          ? 'Guest access is turned off. Follow the setup steps in the README.'
          : 'LaundryLoop couldn’t start a session. Wait a moment and try again.',
      )
    }
  }
  // Two first-time tabs must wait for the same browser session before creating records.
  if (navigator.locks) await navigator.locks.request('laundryloop-guest-session', ensureGuest)
  else await ensureGuest()
  return supabase
}

interface CloudRow {
  id?: string
  state?: unknown
  version: number
  write_id?: string | null
}

function asVersion(row: CloudRow, savedState?: Workspace): TeamVersion<Workspace> {
  const state = savedState ?? decodeTeamWorkspace(row.state)
  if (!state || !Number.isSafeInteger(row.version) || row.version < 1) {
    throw new Error('The saved information couldn’t be read.')
  }
  return { state, version: row.version, writeId: row.write_id ?? null }
}

function teamRepository(supabase: SupabaseClient, id: string): TeamRepository<Workspace> {
  return {
    async read(after) {
      const query = supabase.from('team_workspaces').select(fields).eq('id', id)
      const { data, error } = await (
        after === undefined ? query : query.gt('version', after)
      ).maybeSingle()
      if (error) throw workspaceError(error)
      return data ? asVersion(data) : null
    },
    async save(state, version, writeId) {
      const { data, error } = await supabase
        .from('team_workspaces')
        .update({ state, write_id: writeId })
        .eq('id', id)
        .eq('version', version)
        .select('version,write_id')
        .maybeSingle()
      if (error) throw workspaceError(error)
      return data ? asVersion(data, state) : null
    },
  }
}

async function open(supabase: SupabaseClient, id: string) {
  const repository = teamRepository(supabase, id)
  const initial = await repository.read()
  if (!initial) throw new Error('Your saved information couldn’t be loaded. Try again.')
  return { repository, initial }
}

export async function openCloudWorkspace() {
  const supabase = await session()
  const { data, error } = await supabase
    .from('team_workspace_members')
    .select('workspace_id')
    .maybeSingle()
  if (error) throw workspaceError(error)
  return data ? open(supabase, data.workspace_id as string) : createWorkspace(supabase)
}

async function createWorkspace(supabase: SupabaseClient) {
  let initial = readPreviousBrowserWorkspace()
  if (!initial) {
    const previous = await supabase.from('demo_workspaces').select('state').maybeSingle()
    if (previous.error) throw workspaceError(previous.error)
    initial = decodeTeamWorkspace(previous.data?.state?.ws)
  }
  // The old workspace might have been left in automatic mode in another tab.
  const state: Workspace = {
    ...(initial ?? createSeed()),
    clockMode: 'presentation',
    clockDriverId: undefined,
  }
  const { data, error } = await supabase.rpc('create_laundryloop_workspace', { initial_state: state })
  if (error || typeof data !== 'string') throw workspaceError(error ?? undefined)
  return open(supabase, data)
}
