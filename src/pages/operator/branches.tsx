import {
  ageLabel,
  fmtDate,
  fmtTime,
  getHoursInfo,
  getQueueInfo,
  machineState,
  shopMachines,
} from '../../domain/selectors'
import type { Shop } from '../../domain/types'
import {
  ActionLink,
  Badge,
  Button,
  Dialog,
  EmptyState,
  PageHeader,
  Panel,
  ScrollRegion,
  SectionHeading,
} from '../../ui'
import { useKept } from '../../visits'
import { activeCase, branchHref, useOperator, useFilters, CounterBadge, BranchLink } from './shared'

export function OperatorBranches() {
  const { ws, ownerId, allBranches, oneShop } = useOperator()
  const [compare, setCompare] = useKept('compare', false)
  return (
    <div className="stack op-page">
      <PageHeader
        title={oneShop ? 'Your shop' : 'Branches'}
        eyebrow={oneShop ? undefined : ws.owners[ownerId]?.name}
        description={`Review opening status, available machines and service counters for your ${oneShop ? 'shop' : 'branches'}.`}
        actions={
          allBranches.length > 1 && (
            <Button variant="secondary" aria-pressed={compare} onClick={() => setCompare(!compare)}>
              {compare ? 'Show branch cards' : 'Compare branches'}
            </Button>
          )
        }
      />
      {!allBranches.length ? (
        <EmptyState title="No branches assigned" description="Choose an owner with branches." />
      ) : compare ? (
        <Panel className="op-panel">
          <SectionHeading
            title="Current branch comparison"
            description={`Snapshot at ${fmtTime(ws.now)} Malaysia time`}
          />
          <ScrollRegion label="Owned branches">
            <table className="table op-table">
              <thead>
                <tr>
                  <th scope="col">Branch</th>
                  <th scope="col">Available machines</th>
                  <th scope="col">Open cases</th>
                  <th scope="col">Waiting at counter</th>
                  <th scope="col">Feed</th>
                </tr>
              </thead>
              <tbody>
                {allBranches.map((shop) => {
                  const machines = shopMachines(ws, shop.id)
                  return (
                    <tr key={shop.id}>
                      <th scope="row">
                        <BranchLink className="op-text-link" path="machines" shopId={shop.id}>
                          {shop.name}
                        </BranchLink>
                      </th>
                      <td>
                        {
                          machines.filter((machine) => machineState(ws, machine) === 'available')
                            .length
                        }{' '}
                        / {machines.length}
                      </td>
                      <td>
                        {
                          Object.values(ws.cases).filter(
                            (entry) => entry.shopId === shop.id && activeCase(entry),
                          ).length
                        }
                      </td>
                      <td>{shop.counter ? getQueueInfo(ws, shop).waiting : '—'}</td>
                      <td>{ws.integrations[shop.id]?.connected ? 'Connected' : 'Offline'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </Panel>
      ) : (
        <div className="grid-two">
          {allBranches.map((shop) => {
            const machines = shopMachines(ws, shop.id)
            const open = getHoursInfo(shop.hours, ws.now)
            const available = machines.filter(
              (machine) => machineState(ws, machine) === 'available',
            ).length
            return (
              <Panel className="op-panel op-branch-card" key={shop.id}>
                <SectionHeading
                  title={shop.name}
                  description={`${shop.area} · ${shop.location}`}
                  action={
                    <Badge tone={open.open ? 'green' : 'neutral'}>
                      {open.open ? 'Open' : 'Closed'}
                    </Badge>
                  }
                />
                <dl className="op-details">
                  <div>
                    <dt>Machines available</dt>
                    <dd>
                      {available} of {machines.length}
                    </dd>
                  </div>
                  <div>
                    <dt>Integration</dt>
                    <dd>{ws.integrations[shop.id]?.connected ? 'Connected' : 'Offline'}</dd>
                  </div>
                  {shop.counter && (
                    <div>
                      <dt>Staffed counter</dt>
                      <dd>
                        <CounterBadge status={getQueueInfo(ws, shop).status} />
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="row wrap">
                  <BranchLink path="machines" shopId={shop.id} variant="secondary">
                    Machines
                  </BranchLink>
                  <BranchLink path="maintenance" shopId={shop.id} variant="ghost">
                    Reports
                  </BranchLink>
                  {shop.counter && (
                    <BranchLink path="queues" shopId={shop.id} variant="ghost">
                      Queue
                    </BranchLink>
                  )}
                  <BranchLink path="settings" shopId={shop.id} variant="ghost">
                    Edit profile
                  </BranchLink>
                </div>
              </Panel>
            )
          })}
        </div>
      )}
    </div>
  )
}

function IntegrationDetails({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const { ws } = useOperator()
  const integration = ws.integrations[shop.id]
  const machines = shopMachines(ws, shop.id)
  const incidents = Object.values(ws.incidents)
    .filter((entry) => entry.shopId === shop.id)
    .sort((a, b) => b.startedAt - a.startedAt)
  return (
    <Dialog title={shop.name} description="Integration health" onClose={onClose}>
      <dl className="op-details">
        <div>
          <dt>Source</dt>
          <dd>{integration?.kind ?? 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={integration?.connected ? 'green' : 'amber'}>
              {integration?.connected ? 'Connected' : 'Offline'}
            </Badge>
          </dd>
        </div>
        <div>
          <dt>Last heartbeat</dt>
          <dd>
            {integration && `${fmtDate(integration.lastSeen)} · ${fmtTime(integration.lastSeen)}`}
          </dd>
        </div>
        <div>
          <dt>Timer support</dt>
          <dd>
            {machines.filter((machine) => machine.supportsTimer).length} of {machines.length}{' '}
            machines
          </dd>
        </div>
        <div>
          <dt>Ready confirmation</dt>
          <dd>
            {machines.filter((machine) => machine.supportsReadiness).length} of {machines.length}{' '}
            machines
          </dd>
        </div>
      </dl>
      <SectionHeading title="Incidents" />
      {incidents.length ? (
        <ol className="op-timeline">
          {incidents.map((entry) => (
            <li key={entry.id}>
              <strong>
                {entry.id} · {entry.resolvedAt ? 'Restored' : 'Connection interrupted'}
              </strong>
              <time>
                {fmtDate(entry.startedAt)} · {fmtTime(entry.startedAt)}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="op-panel-empty">There are no recorded feed interruptions.</p>
      )}
      <div className="op-form-actions">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <ActionLink to={branchHref('machines', shop.id)} variant="secondary">
          View machines
        </ActionLink>
      </div>
    </Dialog>
  )
}

export function OperatorIntegrations() {
  const { ws, branches, oneShop } = useOperator()
  const filters = useFilters()
  const active = branches.find((shop) => shop.id === filters.value('feed'))
  return (
    <div className="stack op-page">
      <PageHeader
        title="Integration health"
        description={`Review the ${oneShop ? 'feed' : 'feeds'} that ${oneShop ? 'supplies' : 'supply'} machine status for your ${oneShop ? 'shop' : 'branches'}.`}
      />
      <Panel className="op-panel">
        <SectionHeading
          title={oneShop ? 'Machine feed' : 'Branch feeds'}
          description="Machine observations are independent of the payment methods listed for a shop."
        />
        {branches.length ? (
          <ScrollRegion label="Branch integration health">
            <table className="table op-table">
              <thead>
                <tr>
                  <th scope="col">Branch</th>
                  <th scope="col">Source</th>
                  <th scope="col">Status</th>
                  <th scope="col">Machines monitored</th>
                  <th scope="col">Last heartbeat</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((shop) => {
                  const integration = ws.integrations[shop.id]
                  const count = shopMachines(ws, shop.id).length
                  return (
                    <tr key={shop.id}>
                      <th scope="row">
                        <button
                          className="op-inline-button"
                          type="button"
                          onClick={() => filters.set('feed', shop.id)}
                        >
                          {shop.name}
                        </button>
                      </th>
                      <td>{integration?.kind ?? 'Unavailable'}</td>
                      <td>
                        <Badge tone={integration?.connected ? 'green' : 'amber'}>
                          {integration?.connected ? 'Connected' : 'Offline'}
                        </Badge>
                      </td>
                      <td>{integration?.connected ? `${count} machines` : `${count} affected`}</td>
                      <td>
                        {integration
                          ? `${fmtTime(integration.lastSeen)} · ${ageLabel(ws.now, integration.lastSeen)}`
                          : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState title="No branch feeds" description="Choose an owner with monitored shops." />
        )}
      </Panel>
      {active && <IntegrationDetails shop={active} onClose={() => filters.set('feed', '')} />}
    </div>
  )
}
