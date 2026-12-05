import { CloudCheck, Copy, UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useWorkspace } from '../store'
import { Badge, Button, Dialog, Field, Panel, SectionHeading } from '../ui'
import { localDemo } from './mode'
import { useTeamWorkspace } from './workspace'
import './team.css'

export function TeamWorkspaceGate({ children }: { children: ReactNode }) {
  const { connection, error, joinWorkspace, createWorkspace, retryConnection } = useTeamWorkspace()
  const [code, setCode] = useState('')
  if (localDemo || connection === 'ready') return children
  const busy = connection === 'working'

  return (
    <main className="team-gate">
      <Panel className="team-gate-panel stack">
        <div className="row team-gate-brand">
          <img src="/laundryloop.svg" width="44" height="44" alt="" />
          <strong>
            Laundry<span>Loop</span>
          </strong>
        </div>
        <header>
          <h1>Team workspace</h1>
          <p className="muted">
            Share the same laundry queues, reports, and demo progress with your team.
          </p>
        </header>
        {connection === 'loading' ? (
          <p className="muted" role="status">
            Opening your Supabase workspace…
          </p>
        ) : connection === 'unavailable' ? (
          <>
            <p className="form-error" role="alert">
              {error}
            </p>
            <div>
              <Button variant="primary" onClick={() => void retryConnection()}>
                Retry connection
              </Button>
            </div>
          </>
        ) : (
          <>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault()
                void joinWorkspace(code)
              }}
            >
              <Field label="Team join code">
                <input
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Paste the code from your teammate"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </Field>
              <Button variant="primary" type="submit" disabled={busy}>
                Join workspace
              </Button>
            </form>
            <div className="team-gate-create">
              <SectionHeading
                title="Starting a team workspace?"
                description="Create one and share its code. Any existing LaundryLoop demo from this browser becomes the starting copy."
              />
              <Button disabled={busy} onClick={() => void createWorkspace()}>
                Create team workspace
              </Button>
            </div>
            {busy && (
              <p role="status" className="muted">
                Connecting to Supabase…
              </p>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </Panel>
    </main>
  )
}

const labels = {
  saved: 'Saved to Supabase',
  saving: 'Saving to Supabase…',
  error: 'Save needs a retry',
  offline: 'Connection interrupted',
  conflict: 'Newer team version available',
}

function downloadWorkspace() {
  const snapshot = useWorkspace.getState().exportSnapshot()
  const url = URL.createObjectURL(new Blob([snapshot], { type: 'application/json' }))
  const file = document.createElement('a')
  file.href = url
  file.download = 'laundryloop-unsaved-workspace.json'
  file.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function TeamWorkspaceStatus() {
  const { connection, code, sync, retrySave, loadLatest } = useTeamWorkspace()
  const flash = useWorkspace((state) => state.flash)
  const [share, setShare] = useState(false)
  const [replace, setReplace] = useState(false)
  if (localDemo || connection !== 'ready' || !code) return null

  return (
    <div className="team-workspace-status">
      <div className="row team-status-heading">
        <UsersRound size={18} aria-hidden="true" />
        <strong>Team workspace</strong>
        <span role="status">
          <Badge tone={sync.phase === 'saved' ? 'green' : sync.phase === 'saving' ? 'blue' : 'amber'}>
            {labels[sync.phase]}
          </Badge>
        </span>
      </div>
      <Button variant="ghost" onClick={() => setShare(true)}>
        Share code
      </Button>
      {sync.message && (
        <div className="team-sync-notice banner warning">
          <p>{sync.message}</p>
          {(sync.phase === 'error' || sync.phase === 'conflict') && (
            <div className="row wrap">
              {sync.phase === 'error' ? (
                <Button variant="primary" onClick={() => void retrySave()}>
                  Retry save
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setReplace(true)}>
                  Load team version
                </Button>
              )}
              <Button onClick={downloadWorkspace}>Export unsaved copy</Button>
            </div>
          )}
        </div>
      )}
      {share && (
        <Dialog
          title="Share your team workspace"
          description="Send this join code to your teammates. Anyone with the code can join and edit this workspace."
          onClose={() => setShare(false)}
        >
          <div className="team-join-code">
            <Field label="Shareable team code">
              <input readOnly value={code} onFocus={(event) => event.currentTarget.select()} />
            </Field>
          </div>
          <div className="row wrap">
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code)
                  flash('Team code copied.')
                } catch {
                  flash('Select and copy the code from the field.', 'error')
                }
              }}
            >
              <Copy size={17} aria-hidden="true" />
              Copy code
            </Button>
            <Button onClick={() => setShare(false)}>Done</Button>
          </div>
        </Dialog>
      )}
      {replace && (
        <Dialog
          title="Load the latest team version?"
          description="This replaces the unsaved changes in this tab with the copy saved by your team."
          onClose={() => setReplace(false)}
        >
          <div className="row wrap">
            <Button onClick={() => setReplace(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                setReplace(false)
                void loadLatest()
              }}
            >
              <CloudCheck size={17} aria-hidden="true" />
              Load latest
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
