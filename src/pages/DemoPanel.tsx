import { CalendarClock, Pause, Play, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DEMO_START } from '../domain/seed'
import { currentCycle, fmtDate, fmtSeconds, machineHref, machineState, timeLeft } from '../domain/selectors'
import { clockSpeeds } from '../domain/simulation'
import type { Command, Workspace } from '../domain/types'
import { forgetRecentShops } from '../recentShops'
import { startingWorkspace, useWorkspace } from '../store'
import { Button, Choices, Dialog, Field, Panel, SectionHeading } from '../ui'
import { forgetVisits } from '../visits'

const states = { ready: 'Ready to start', running: 'Running', paused: 'Paused' }

/** Saved records come back with their fields in another order, so compare them field by field. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b
  const [left, right] = [a, b].map((value) => Object.entries(value).filter(([, item]) => item !== undefined))
  const other = new Map(right)
  return left.length === right.length && left.every(([key, value]) => other.has(key) && same(value, other.get(key)))
}

const untouched = (ws: Workspace) => same({ ...ws, clockSpeed: undefined }, { ...startingWorkspace(), clockSpeed: undefined })

function finishingNext(ws: Workspace) {
  return Object.values(ws.machines)
    .flatMap((machine) => {
      const cycle = currentCycle(ws, machine)
      return cycle && machine.supportsTimer && machineState(ws, machine) === 'in-use' ? [{ machine, cycle }] : []
    })
    .sort((a, b) => a.cycle.endsAt - b.cycle.endsAt)
    .slice(0, 4)
}

/** Starts the example day, counts it down live and puts it back for another take. */
export function DemoPanel() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const reset = useWorkspace((state) => state.reset)
  const flash = useWorkspace((state) => state.flash)
  const [asking, setAsking] = useState<'start' | 'reset' | null>(null)
  const [advance, setAdvance] = useState(5)
  const state = ws.clockMode === 'auto' ? 'running' : ws.now === DEMO_START ? 'ready' : 'paused'
  const next = finishingNext(ws)

  function execute(command: Command, message: string) {
    const result = dispatch(command)
    flash(result.ok ? message : result.error, result.ok ? 'success' : 'error')
  }

  function restart(action: 'start' | 'reset') {
    setAsking(null)
    const result = reset(action === 'start')
    if (!result.ok) return flash(result.error, 'error')
    forgetRecentShops()
    forgetVisits()
    flash(action === 'start' ? 'Demo started. The timers are counting down.' : 'Demo reset. Everything is back to the start.')
  }

  const ask = (action: 'start' | 'reset') => (untouched(ws) ? restart(action) : setAsking(action))

  return (
    <>
      <Panel className="demo-panel">
        <div className="demo-main">
          <div className="demo-top">
            <h2>Demo</h2>
            <span className="demo-state" data-state={state} role="status">
              <i aria-hidden="true" />
              {states[state]}
            </span>
          </div>
          <div className="demo-clock">
            <strong>{fmtSeconds(ws.now)}</strong>
            <span>{fmtDate(ws.now)}, Malaysia time</span>
          </div>
          <Choices
            label="Speed"
            options={clockSpeeds.map((value) => ({ value, label: value === 1 ? 'Normal' : `${value}×` }))}
            value={ws.clockSpeed ?? 1}
            onChange={(speed) => dispatch({ type: 'set-clock-speed', speed })}
          />
          <div className="demo-buttons">
            {state === 'ready' && (
              <Button variant="primary" onClick={() => ask('start')}>
                <Play size={18} aria-hidden="true" /> Start demo
              </Button>
            )}
            {state === 'running' && (
              <Button variant="primary" onClick={() => execute({ type: 'set-clock-mode', mode: 'presentation' }, 'Paused.')}>
                <Pause size={18} aria-hidden="true" /> Pause
              </Button>
            )}
            {state === 'paused' && (
              <Button variant="primary" onClick={() => execute({ type: 'set-clock-mode', mode: 'auto' }, 'The timers are counting down.')}>
                <Play size={18} aria-hidden="true" /> Continue
              </Button>
            )}
            <Button onClick={() => ask('reset')}>
              <RotateCcw size={18} aria-hidden="true" /> Reset demo
            </Button>
          </div>
        </div>
        <div className="demo-next">
          <SectionHeading title="Finishing next" />
          {next.length ? (
            <ul>
              {next.map(({ machine, cycle }) => (
                <li key={machine.id}>
                  <Link to={machineHref(machine)}>
                    <span>
                      <strong>{machine.label}</strong>
                      <small>{ws.shops[machine.shopId].name}</small>
                    </span>
                    <b>{timeLeft(ws, cycle.endsAt)}</b>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No machine with a timer is running.</p>
          )}
        </div>
      </Panel>
      <Panel>
        <SectionHeading title="Skip ahead" description="Anything due by then happens at once." />
        <form
          className="admin-time-form"
          onSubmit={(event) => {
            event.preventDefault()
            execute({ type: 'advance-time', minutes: advance }, 'Clock moved forward.')
          }}
        >
          <Field label="Minutes to advance">
            <input
              type="number"
              required
              min="1"
              max="1440"
              value={advance || ''}
              onChange={(event) => setAdvance(Number(event.currentTarget.value))}
            />
          </Field>
          <Button type="submit">Advance time</Button>
          <Button onClick={() => execute({ type: 'set-demo-time', preset: 'office' }, 'Clock set to office hours.')}>
            <CalendarClock size={16} aria-hidden="true" /> Office hours
          </Button>
          <Button onClick={() => execute({ type: 'set-demo-time', preset: 'after' }, 'Clock set to after hours.')}>
            <CalendarClock size={16} aria-hidden="true" /> After hours
          </Button>
        </form>
      </Panel>
      {asking && (
        <Dialog
          title={asking === 'start' ? 'Start from the beginning?' : 'Reset the demo?'}
          description="Everything added in this browser is removed: reports, checks, laundry, tickets and notifications. The example records and timers go back to the start."
          onClose={() => setAsking(null)}
        >
          <div className="row wrap admin-form-actions">
            <Button onClick={() => setAsking(null)}>Cancel</Button>
            <Button variant={asking === 'start' ? 'primary' : 'danger'} onClick={() => restart(asking)}>
              {asking === 'start' ? 'Start demo' : 'Reset demo'}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
