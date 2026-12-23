import { useState, type ReactNode } from 'react'
import { useWorkspace } from '../store'
import { Badge, Button, Dialog, Panel } from '../ui'
import { localDemo } from './mode'
import { useCloudWorkspace } from './workspace'
import './team.css'

export function CloudPersistenceGate({ children }: { children: ReactNode }) {
  const { connection, error, retryConnection } = useCloudWorkspace()
  if (localDemo || connection === 'ready') return children

  return (
    <main className="cloud-loading">
      <Panel className="cloud-loading-panel stack">
        <h1 className="row cloud-loading-brand">
          <img src="/laundryloop.svg" width="44" height="44" alt="" />
          <span>LaundryLoop</span>
        </h1>
        {connection === 'loading' ? (
          <p className="muted" role="status">Loading your dashboard…</p>
        ) : (
          <>
            <p className="form-error" role="alert">{error}</p>
            <div>
              <Button variant="primary" onClick={() => void retryConnection()}>
                Retry connection
              </Button>
            </div>
          </>
        )}
      </Panel>
    </main>
  )
}

// Saving stays silent. Only a problem needs the person's attention.
const problems = {
  error: 'Not saved',
  offline: 'Connection interrupted',
  conflict: 'Newer save available',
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

export function CloudSaveStatus() {
  const { connection, sync, retrySave, loadLatest } = useCloudWorkspace()
  const [replace, setReplace] = useState(false)
  if (localDemo || connection !== 'ready' || sync.phase === 'saved' || sync.phase === 'saving') return null

  return (
    <div className="cloud-save-status">
      <span role="status">
        <Badge tone="amber">
          {problems[sync.phase]}
        </Badge>
      </span>
      {sync.message && (
        <div className="cloud-save-notice banner warning">
          <p>{sync.message}</p>
          {(sync.phase === 'error' || sync.phase === 'conflict') && (
            <div className="row wrap">
              {sync.phase === 'error' ? (
                <Button variant="primary" onClick={() => void retrySave()}>
                  Retry save
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setReplace(true)}>
                  Load latest save
                </Button>
              )}
              <Button onClick={downloadWorkspace}>Export unsaved copy</Button>
            </div>
          )}
        </div>
      )}
      {replace && (
        <Dialog
          title="Load the latest save?"
          description="This replaces the unsaved edits in this tab with the latest saved version."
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
              Load latest
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
