import type { SupabaseClient } from '@supabase/supabase-js'
import type { Workspace } from '../domain/types'
import { decodeTeamWorkspace, readPreviousBrowserWorkspace } from '../store'
import { createSeed } from '../domain/seed'
import type { TeamRepository, TeamVersion } from './sync'

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const fields = 'id,state,version,write_id'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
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
      'Set the Supabase project URL and publishable key before opening the team workspace.',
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
    return new Error('The shared workspace tables aren’t available in this Supabase project.')
  }
  if (error?.message && /invite code|join code|workspace code/i.test(error.message))
    return new Error('That code didn’t match a team workspace. Check it with your teammate.')
  return new Error('The team workspace is unavailable. Check your connection and try again.')
}

async function session(createGuest: boolean) {
  const supabase = await getClient()
  const current = await supabase.auth.getSession()
  if (current.error)
    throw new Error('Supabase couldn’t restore this browser’s guest session. Try again.')
  if (current.data.session) return supabase
  if (!createGuest) return null
  const guest = await supabase.auth.signInAnonymously()
  if (!guest.data.session || guest.error) {
    throw new Error(
      guest.error?.code === 'anonymous_provider_disabled'
        ? 'Guest sign-ins are disabled in the Supabase project.'
        : 'Supabase couldn’t open a guest session. Wait a moment and try again.',
    )
  }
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
    throw new Error('Supabase returned an invalid LaundryLoop workspace.')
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
  if (!initial)
    throw new Error(
      'This browser can’t read the team workspace. Check the join code with your teammate.',
    )
  return { id, repository, initial }
}

export async function restoreTeamSession() {
  const supabase = await session(false)
  if (!supabase) return null
  const { data, error } = await supabase
    .from('team_workspace_members')
    .select('workspace_id')
    .maybeSingle()
  if (error) throw workspaceError(error)
  return data ? open(supabase, data.workspace_id as string) : null
}

export async function joinTeamWorkspace(inviteCode: string) {
  const code = inviteCode.trim().toLowerCase()
  if (!uuid.test(code)) throw new Error('Paste the full workspace code from your teammate.')
  const supabase = (await session(true))!
  const { data, error } = await supabase.rpc('join_laundryloop_workspace', { invite_code: code })
  if (error || typeof data !== 'string') throw workspaceError(error ?? undefined)
  return open(supabase, data)
}

export async function createTeamWorkspace() {
  const supabase = (await session(true))!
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
