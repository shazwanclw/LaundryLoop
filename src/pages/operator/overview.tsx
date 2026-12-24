import { type ReactNode } from 'react'
import { Cable, ListOrdered, WashingMachine, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  getHoursInfo,
  getQueueInfo,
  machineState,
  machineStateLabels,
  shopMachines,
  subjectLabel,
} from '../../domain/selectors'
import type { Shop, Workspace } from '../../domain/types'
import { Badge, PageHeader, Panel, SectionHeading } from '../../ui'
import { CheckList } from './checks'
import { AttentionChart } from './reports'
import {
  priorityRank,
  stateOrder,
  activeCase,
  inRepair,
  caseHref,
  useOperator,
  PriorityBadge,
  CounterBadge,
  BranchLink,
} from './shared'

function MetricLink({
  to,
  label,
  value,
  hint,
  icon,
}: {
  to: string
  label: string
  value: number | string
  hint?: string
  icon: ReactNode
}) {
  return (
    <Link to={to} className="op-metric">
      <span className="op-metric-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="op-metric-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </span>
    </Link>
  )
}

function BranchRows({ ws, branches }: { ws: Workspace; branches: Shop[] }) {
  return (
    <ul className="op-list">
      {branches.map((shop) => {
        const machines = shopMachines(ws, shop.id)
        const available = machines.filter(
          (machine) => machineState(ws, machine) === 'available',
        ).length
        const hours = getHoursInfo(shop.hours, ws.now)
        const online = ws.integrations[shop.id]?.connected
        return (
          <li key={shop.id}>
            <BranchLink className="op-list-link" path="machines" shopId={shop.id}>
              <strong>{shop.name}</strong>
              <span>
                {shop.area} · {available}/{machines.length} available
              </span>
            </BranchLink>
            <div className="row wrap">
              <Badge tone={hours.open ? 'green' : 'neutral'}>
                {hours.open ? 'Open' : 'Closed'}
              </Badge>
              {!online && <Badge tone="amber">Check machine connection</Badge>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const nextStep = {
  pending: 'Check',
  investigating: 'Continue checking',
  progress: 'Check repair progress',
  verification: 'Verify repair',
  resolved: 'View repair',
  duplicate: 'View linked case',
  unconfirmed: 'View report',
}

export function OperatorOverview() {
  const { ws, ownerId, branches, machines, cases } = useOperator()
  const openCases = cases
    .filter(activeCase)
    .sort(
      (a, b) => priorityRank[b.priority] - priorityRank[a.priority] || a.createdAt - b.createdAt,
    )
  // New customer reports are in the chart. This list is the work already under way.
  const repairs = openCases.filter((entry) => entry.source !== 'Customer' || inRepair(entry))
  const staffed = branches.filter((shop) => shop.counter)
  const waiting = staffed.reduce((total, shop) => total + getQueueInfo(ws, shop).waiting, 0)
  const offline = branches.filter((shop) => !ws.integrations[shop.id]?.connected)
  const states = stateOrder.map((state) => ({
    state,
    count: machines.filter((machine) => machineState(ws, machine) === state).length,
  }))
  const available = states[0].count
  const urgent = openCases.filter((entry) => entry.priority === 'urgent').length
  return (
    <div className="stack op-page">
      <PageHeader
        title="Operations overview"
        eyebrow={ws.owners[ownerId]?.name}
        description={urgent
          ? `${urgent} urgent ${urgent === 1 ? 'problem needs' : 'problems need'} attention.`
          : 'Check reports, repairs and counter queues across your branches.'}
      />
      <div className="op-metrics">
        <MetricLink
          to="/operator/machines?status=available"
          label="Machines available"
          value={available}
          hint={`of ${machines.length} monitored`}
          icon={<WashingMachine size={19} />}
        />
        <MetricLink
          to="/operator/maintenance?status=open"
          label="Open problems"
          value={openCases.length}
          hint={`${openCases.filter((entry) => entry.priority !== 'normal').length} high priority`}
          icon={<Wrench size={19} />}
        />
        <MetricLink
          to="/operator/queues"
          label="Waiting at counters"
          value={waiting}
          hint={`${staffed.length} staffed ${staffed.length === 1 ? 'branch' : 'branches'}`}
          icon={<ListOrdered size={19} />}
        />
        <MetricLink
          to="/operator/integrations"
          label="Branches offline"
          value={offline.length}
          hint={`${branches.length - offline.length} connected`}
          icon={<Cable size={19} />}
        />
      </div>
      <div className="op-overview-grid">
        <Panel className="op-panel">
          <SectionHeading
            title="Needs attention"
            description="Most reported first"
            action={
              <Link className="op-text-link" to="/operator/maintenance">
                All reports
              </Link>
            }
          />
          <AttentionChart ws={ws} cases={cases} limit={4} />
        </Panel>
        <Panel className="op-panel">
          <SectionHeading
            title="Machine check"
            description="Visit the shop and try every machine"
            action={
              <Link className="op-text-link" to="/operator/checks">
                All checks
              </Link>
            }
          />
          <CheckList ws={ws} shops={branches} limit={3} />
        </Panel>
      </div>
      <div className="op-overview-grid">
        <Panel className="op-panel">
          <SectionHeading title="Repairs to finish" />
          {repairs.length || offline.length ? (
            <ul className="op-list">
              {repairs.slice(0, 4).map((entry) => (
                <li key={entry.id}>
                  <Link className="op-list-link" to={caseHref(entry.id)}>
                    <strong>{nextStep[entry.status]} &middot; {entry.category}</strong>
                    <span>
                      {ws.shops[entry.shopId]?.name} · {subjectLabel(ws, entry)} ·{' '}
                      {entry.id}
                    </span>
                  </Link>
                  <PriorityBadge priority={entry.priority} />
                </li>
              ))}
              {offline.slice(0, 2).map((shop) => (
                <li key={shop.id}>
                  <BranchLink className="op-list-link" path="integrations" shopId={shop.id}>
                    <strong>Feed offline</strong>
                    <span>{shop.name}</span>
                  </BranchLink>
                  <Badge tone="amber">Connection</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="op-panel-empty">
              All branches are connected and there are no open repairs.
            </p>
          )}
        </Panel>
        <Panel className="op-panel">
          <SectionHeading
            title="Machine states"
            action={
              <Link className="op-text-link" to="/operator/machines">
                View machines
              </Link>
            }
          />
          {!!machines.length && (
            <div className="op-state-bar" aria-hidden="true">
              {states
                .filter((item) => item.count)
                .map(({ state, count }) => (
                  <span className={`op-state-${state}`} key={state} style={{ flex: count }} />
                ))}
            </div>
          )}
          <dl className="op-state-key">
            {states.map(({ state, count }) => (
              <div key={state}>
                <dt>
                  <i className={`op-state-${state}`} />
                  {machineStateLabels[state]}
                </dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
      <div className="grid-two">
        <Panel className="op-panel">
          <SectionHeading
            title="Branch activity"
            action={
              <Link to="/operator/branches" className="op-text-link">
                All branches
              </Link>
            }
          />
          <BranchRows ws={ws} branches={branches} />
        </Panel>
        <Panel className="op-panel">
          <SectionHeading
            title="Staffed counters"
            action={
              <Link to="/operator/queues" className="op-text-link">
                Manage queues
              </Link>
            }
          />
          {staffed.length ? (
            <ul className="op-list">
              {staffed.map((shop) => {
                const queue = getQueueInfo(ws, shop)
                return (
                  <li key={shop.id}>
                    <BranchLink className="op-list-link" path="queues" shopId={shop.id}>
                      <strong>{shop.name}</strong>
                      <span>
                        {queue.waiting} waiting · {queue.active - queue.waiting} called or serving
                      </span>
                    </BranchLink>
                    <CounterBadge status={queue.status} />
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="op-panel-empty">
              Choose a branch with a staffed service to see its counter queue.
            </p>
          )}
        </Panel>
      </div>
    </div>
  )
}
