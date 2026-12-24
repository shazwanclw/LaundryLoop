import { useState } from 'react'
import { AlertTriangle, Wrench } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import {
  ageLabel,
  currentCycle,
  fmtDate,
  fmtTime,
  machineState,
  machineStateLabels,
  observedAt,
} from '../../domain/selectors'
import type { Machine, Workspace } from '../../domain/types'
import { Select } from '../../Select'
import {
  ActionLink,
  Button,
  EmptyState,
  Field,
  MachineBadge,
  PageHeader,
  Panel,
  ScrollRegion,
  SectionHeading,
  useMediaQuery,
} from '../../ui'
import {
  stateOrder,
  activeCase,
  caseHref,
  monitorHref,
  branchHref,
  useOperator,
  useFilters,
  CaseBadge,
  OperatorEmpty,
  TableSearch,
} from './shared'
import { CreateCaseDialog } from './maintenance'

const machineCountdown = (ws: Workspace, machine: Machine) => {
  const cycle = currentCycle(ws, machine)
  if (!cycle || !machine.supportsTimer || machineState(ws, machine) !== 'in-use') return '—'
  const minutes = Math.max(0, Math.ceil((cycle.endsAt - ws.now) / 60_000))
  return minutes ? `~${minutes} min` : 'Finishing'
}

function MachineDetails({ machine }: { machine: Machine }) {
  const { ws } = useOperator()
  const [create, setCreate] = useState(false)
  const shop = ws.shops[machine.shopId]
  const integration = ws.integrations[shop.id]
  const lastObserved = observedAt(ws, machine)
  const state = machineState(ws, machine)
  const history = Object.values(ws.cases)
    .filter((entry) => entry.machineId === machine.id)
    .sort((a, b) => b.createdAt - a.createdAt)
  const restrictions = history.filter(
    (entry) => activeCase(entry) && entry.restrictedSince !== undefined,
  )
  const events = ws.events
    .filter((entry) => entry.machineId === machine.id)
    .slice()
    .sort((a, b) => b.at - a.at)
    .slice(0, 8)
  return (
    <div className="stack op-page">
      <PageHeader
        title={machine.label}
        eyebrow={shop.name}
        description={`${machine.capacityKg} kg ${machine.type} · ${machine.id}`}
        back={{ to: branchHref('machines', shop.id), label: 'Machine monitoring' }}
        actions={
          <Button onClick={() => setCreate(true)} variant="secondary">
            <Wrench size={17} />
            Create maintenance request
          </Button>
        }
      />
      {restrictions.length > 0 && (
        <div className="op-notice op-notice-warning">
          <AlertTriangle size={19} />
          <div>
            <strong>Maintenance restriction in effect</strong>
            <p>
              Verify the repair from the{' '}
              <Link to={caseHref(restrictions[0].id)}>active maintenance case</Link> before
              releasing its restriction.
            </p>
          </div>
        </div>
      )}
      <div className="grid-two">
        <Panel className="op-panel">
          <SectionHeading title="Current telemetry" action={<MachineBadge state={state} />} />
          <dl className="op-details">
            <div>
              <dt>Feed source</dt>
              <dd>{integration?.kind ?? 'Unavailable'}</dd>
            </div>
            <div>
              <dt>Last observed</dt>
              <dd>
                {lastObserved == null ? '—' : `${fmtDate(lastObserved)} · ${fmtTime(lastObserved)}`}
              </dd>
            </div>
            <div>
              <dt>Estimated cycle time left</dt>
              <dd>{machineCountdown(ws, machine)}</dd>
            </div>
            <div>
              <dt>Readiness supported</dt>
              <dd>{machine.supportsReadiness ? 'Yes' : 'Limited'}</dd>
            </div>
          </dl>
          <ActionLink to={branchHref('integrations', shop.id)} variant="secondary">
            View connection details
          </ActionLink>
        </Panel>
        <Panel className="op-panel">
          <SectionHeading title="Recent feed events" />
          {events.length ? (
            <ol className="op-timeline">
              {events.map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.label}</strong>
                  <time>
                    {fmtDate(entry.at)} · {fmtTime(entry.at)}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="op-panel-empty">
              New events for this machine will appear here.
            </p>
          )}
        </Panel>
      </div>
      <Panel className="op-panel">
        <SectionHeading title="Maintenance history" />
        {history.length ? (
          <ul className="op-list">
            {history.map((entry) => (
              <li key={entry.id}>
                <Link to={caseHref(entry.id)} className="op-list-link">
                  <strong>{entry.category}</strong>
                  <span>
                    {entry.id} · {fmtDate(entry.createdAt)}
                  </span>
                </Link>
                <CaseBadge status={entry.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="op-panel-empty">There are no cases for this machine.</p>
        )}
      </Panel>
      {create && <CreateCaseDialog machines={[machine]} onClose={() => setCreate(false)} />}
    </div>
  )
}

export function OperatorMachines() {
  const { machineId } = useParams()
  const { ws, ownerId, machines } = useOperator()
  const filters = useFilters()
  const query = filters.value('q').trim().toLowerCase()
  const type = filters.value('type', 'all')
  const status = filters.value('status', 'all')
  const connection = filters.value('connection', 'all')
  const narrow = useMediaQuery('(max-width: 650px)')
  const view = filters.value('view', narrow ? 'cards' : 'table')
  const ownedMachine = machineId ? ws.machines[machineId] : undefined
  const found = machines.filter((machine) => {
    const shop = ws.shops[machine.shopId]
    const text = `${machine.label} ${machine.id} ${shop?.name}`.toLowerCase()
    return (
      text.includes(query) &&
      (type === 'all' || machine.type === type) &&
      (status === 'all' || machineState(ws, machine) === status) &&
      (connection === 'all' ||
        (ws.integrations[machine.shopId]?.connected ? 'online' : 'offline') === connection)
    )
  })

  if (machineId)
    return ownedMachine && ws.shops[ownedMachine.shopId]?.ownerId === ownerId ? (
      <MachineDetails key={ownedMachine.id} machine={ownedMachine} />
    ) : (
      <OperatorEmpty back="/operator/machines" title="Machine unavailable" />
    )

  return (
    <div className="stack op-page">
      <PageHeader
        title="Machine monitoring"
        description="See telemetry, current status and maintenance history for your machines."
      />
      <Panel className="op-panel">
        <div className="op-filter-grid">
          <TableSearch
            label="Search machines"
            value={filters.value('q')}
            onChange={(value) => filters.set('q', value)}
            placeholder="Machine or branch"
          />
          <Field label="Machine type">
            <Select value={type} onChange={(event) => filters.set('type', event.target.value)}>
              <option value="all">All types</option>
              <option value="washer">Washer</option>
              <option value="dryer">Dryer</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(event) => filters.set('status', event.target.value)}>
              <option value="all">All statuses</option>
              {stateOrder.map((state) => (
                <option key={state} value={state}>
                  {machineStateLabels[state]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Feed">
            <Select
              value={connection}
              onChange={(event) => filters.set('connection', event.target.value)}
            >
              <option value="all">All feeds</option>
              <option value="online">Connected</option>
              <option value="offline">Offline</option>
            </Select>
          </Field>
        </div>
        <div className="op-results">
          <span role="status">
            {found.length} {found.length === 1 ? 'machine' : 'machines'}
          </span>
          <div className="row wrap">
            <div className="op-view-switch" role="group" aria-label="Machine results view">
              <Button
                variant="ghost"
                aria-pressed={view === 'table'}
                onClick={() => filters.set('view', 'table')}
              >
                Table
              </Button>
              <Button
                variant="ghost"
                aria-pressed={view === 'cards'}
                onClick={() => filters.set('view', 'cards')}
              >
                Cards
              </Button>
            </div>
            <Button variant="ghost" onClick={filters.clear}>
              Clear filters
            </Button>
          </div>
        </div>
        {found.length ? (
          view === 'cards' ? (
            <div className="grid-three">
              {found.map((machine) => (
                <div className="op-machine-card" key={machine.id}>
                  <div className="row wrap">
                    <Link className="op-text-link" to={monitorHref(machine.id)}>
                      {machine.label}
                    </Link>
                    <MachineBadge state={machineState(ws, machine)} />
                  </div>
                  <span>
                    {ws.shops[machine.shopId]?.name} · {machine.capacityKg} kg
                  </span>
                  <span className="muted">
                    {machine.id}
                    {machine.supportsTimer && machineState(ws, machine) === 'in-use'
                      ? ` · ${machineCountdown(ws, machine)}`
                      : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <ScrollRegion label="Machine results">
              <table className="table op-table">
                <thead>
                  <tr>
                    <th scope="col">Machine</th>
                    <th scope="col">Branch</th>
                    <th scope="col">Capacity</th>
                    <th scope="col">Status</th>
                    <th scope="col">Feed</th>
                    <th scope="col">Time left</th>
                  </tr>
                </thead>
                <tbody>
                  {found.map((machine) => {
                    const integration = ws.integrations[machine.shopId]
                    const update = observedAt(ws, machine)
                    return (
                      <tr key={machine.id}>
                        <th scope="row">
                          <Link className="op-text-link" to={monitorHref(machine.id)}>
                            {machine.label}
                          </Link>
                          <span className="op-table-meta">{machine.id}</span>
                        </th>
                        <td>{ws.shops[machine.shopId]?.name}</td>
                        <td>{machine.capacityKg} kg</td>
                        <td>
                          <MachineBadge state={machineState(ws, machine)} />
                        </td>
                        <td>
                          {integration?.kind ?? 'Unavailable'}
                          <span className="op-table-meta">
                            {update == null ? 'No observation' : ageLabel(ws.now, update)}
                          </span>
                        </td>
                        <td>{machineCountdown(ws, machine)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </ScrollRegion>
          )
        ) : (
          <EmptyState
            title="No matching machines"
            description="Try another search or clear the filters."
            action={
              <Button variant="secondary" onClick={filters.clear}>
                Clear filters
              </Button>
            }
          />
        )}
      </Panel>
    </div>
  )
}
