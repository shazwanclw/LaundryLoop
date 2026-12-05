import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { Activity, Bell, CalendarClock, Clock3, Download, FlaskConical, Pause, Play, Radio, RotateCcw, ShieldCheck, Store, Timer, TriangleAlert, Upload, Users, WashingMachine, WifiOff } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { MINUTE } from '../domain/seed'
import { ageLabel, counterStateLabels, currentCycle, FEED_FRESH_MINUTES, fmtDate, fmtTime, getQueueInfo, machineHref, machineState, shopHref, shopMachines } from '../domain/selectors'
import type { Command, Incident, Integration, IntegrationKind, Machine, MachineType, Shop, Workspace } from '../domain/types'
import { canRunAutomaticClock, useWorkspace } from '../store'
import { localDemo } from '../team/mode'
import { ActionLink, Badge, Button, Dialog, EmptyState, Field, MachineBadge, PageHeader, Panel, SectionHeading } from '../ui'
import './admin.css'

const sourceKinds: IntegrationKind[] = ['Vendor API', 'QR controller', 'IoT retrofit']

function feedHealth(integration: Integration | undefined, now: number) {
  if (!integration?.connected) return 'offline'
  return now - integration.lastSeen > FEED_FRESH_MINUTES * MINUTE ? 'stale' : 'connected'
}

function FeedBadge({ integration, now }: { integration?: Integration; now: number }) {
  const health = feedHealth(integration, now)
  return <Badge tone={health === 'connected' ? 'green' : 'amber'}>{{ connected: 'Connected', offline: 'Offline', stale: 'Stale' }[health]}</Badge>
}

function IncidentBadge({ incident }: { incident: Incident }) {
  if (incident.resolvedAt !== undefined) return <Badge tone="green">Resolved</Badge>
  if (incident.acknowledgedAt !== undefined) return <Badge tone="amber">Acknowledged</Badge>
  return <Badge tone="red">Open</Badge>
}

function metricNumber(value: number) {
  return value.toLocaleString('en-MY')
}

function AdminMetric({ label, value, icon: Icon, note }: { label: string; value: number; icon: typeof Radio; note?: string }) {
  return <Panel className="admin-metric">
    <div className="admin-metric-label"><span className="admin-icon"><Icon size={18} aria-hidden="true" /></span><span>{label}</span></div>
    <strong className="admin-metric-value">{metricNumber(value)}</strong>
    {note && <small>{note}</small>}
  </Panel>
}

function IncomingIncidents({ incidents, ws }: { incidents: Incident[]; ws: Workspace }) {
  return incidents.length ? <div className="table-wrap"><table className="table">
    <thead><tr><th scope="col">Branch</th><th scope="col">Detected</th><th scope="col">State</th><th scope="col">Source</th></tr></thead>
    <tbody>{incidents.map((incident) => <tr key={incident.id}>
      <th scope="row"><Link to={`/admin/integrations?shop=${encodeURIComponent(incident.shopId)}`}>{ws.shops[incident.shopId]?.name ?? incident.shopId}</Link></th>
      <td>{fmtTime(incident.startedAt)}</td><td><IncidentBadge incident={incident} /></td><td>{ws.integrations[incident.shopId]?.kind ?? 'Feed'}</td>
    </tr>)}</tbody>
  </table></div> : <EmptyState icon={<ShieldCheck />} title="No open feed incidents" description="Loss of telemetry will appear here when a feed disconnects." />
}

export function AdminOverview() {
  const ws = useWorkspace((state) => state.ws)
  const machines = Object.values(ws.machines)
  const feeds = Object.values(ws.integrations)
  const open = Object.values(ws.incidents).filter((record) => record.resolvedAt === undefined).sort((a, b) => b.startedAt - a.startedAt)
  const connected = feeds.filter((feed) => feedHealth(feed, ws.now) === 'connected').length
  const unknown = machines.filter((machine) => machineState(ws, machine) === 'unknown').length
  const available = machines.filter((machine) => machineState(ws, machine) === 'available').length

  return <div className="stack admin-page">
    <PageHeader title="Network overview" description="Monitor availability and integration health across the fictional Bandar Sunway network." actions={<ActionLink to="/admin/demo">Open demo controls</ActionLink>} />
    <div className="admin-metrics">
      <AdminMetric icon={Store} label="Laundromats" value={Object.keys(ws.shops).length} note="Published in the demo directory" />
      <AdminMetric icon={WashingMachine} label="Machines" value={machines.length} note={`${metricNumber(available)} confirmed available`} />
      <AdminMetric icon={Radio} label="Connected feeds" value={connected} note={`${metricNumber(feeds.length - connected)} offline or stale`} />
      <AdminMetric icon={WifiOff} label="Status unknown" value={unknown} note={`${metricNumber(open.length)} open feed incidents`} />
    </div>
    <div className="admin-two-up">
      <Panel>
        <SectionHeading title="Feed sources" description="Connection methods across the demo network." action={<ActionLink to="/admin/integrations" variant="ghost">View integrations</ActionLink>} />
        <ul className="admin-source-list">{sourceKinds.map((source) => {
          const items = feeds.filter((feed) => feed.kind === source)
          const live = items.filter((feed) => feedHealth(feed, ws.now) === 'connected').length
          return <li key={source}>
            <div className="admin-source-label"><span>{source}</span><strong>{live} / {items.length} connected</strong></div>
            <div className="admin-source-bar" aria-hidden="true"><span style={{ width: `${feeds.length ? live / feeds.length * 100 : 0}%` }} /><i style={{ width: `${feeds.length ? (items.length - live) / feeds.length * 100 : 0}%` }} /></div>
          </li>
        })}</ul>
        <div className="admin-source-key"><span><i />Connected</span><span><i />Offline or stale</span></div>
      </Panel>
      <Panel>
        <SectionHeading title="Active incidents" description="Disconnected branches and pending acknowledgements." action={<ActionLink variant="ghost" to="/admin/alerts">View alerts</ActionLink>} />
        <IncomingIncidents incidents={open.slice(0, 5)} ws={ws} />
      </Panel>
    </div>
    <div className="admin-nav-links">
      <ActionLink to="/admin/laundromats" variant="secondary"><Store size={17} /> Network directory</ActionLink>
      <ActionLink to="/admin/users" variant="secondary"><Users size={17} /> Demo owners</ActionLink>
    </div>
  </div>
}

function FeedDetails({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const [check, setCheck] = useState<{ passed: boolean; text: string } | null>(null)
  const feed = ws.integrations[shop.id]
  const machines = shopMachines(ws, shop.id)
  const unknown = machines.filter((machine) => machineState(ws, machine) === 'unknown').length
  const events = ws.events.filter((event) => ws.machines[event.machineId]?.shopId === shop.id).sort((a, b) => b.at - a.at).slice(0, 6)

  function test() {
    if (!feed?.connected) setCheck({ passed: false, text: 'No heartbeat received. Restore the simulated feed, then test again.' })
    else if (feedHealth(feed, ws.now) === 'stale') setCheck({ passed: false, text: 'The last heartbeat is stale. Advance the demo clock to receive a new observation.' })
    else if (!machines.length) setCheck({ passed: false, text: 'The feed has no machine mappings.' })
    else setCheck({ passed: true, text: `Heartbeat received. ${machines.length} machine identifiers mapped, with ${unknown} statuses currently unknown.` })
  }

  function changeConnection() {
    const result = dispatch({ type: 'set-integration', shopId: shop.id, connected: !feed?.connected })
    setCheck(result.ok ? null : { passed: false, text: result.error })
  }

  return <Dialog title={shop.name} description="Simulated integration feed" onClose={onClose}>
    <div className="stack admin-feed-detail">
      <div className="admin-feed-summary"><FeedBadge integration={feed} now={ws.now} /><span>{feed?.kind ?? 'Unmapped source'}</span><span>{feed ? `Last observation ${ageLabel(ws.now, feed.lastSeen)}` : 'Awaiting first observation'}</span></div>
      <dl className="admin-detail-grid">
        <div><dt>Mapped machines</dt><dd>{machines.length}</dd></div>
        <div><dt>Unknown statuses</dt><dd>{unknown}</dd></div>
        <div><dt>Report cycle time</dt><dd>{machines.filter((machine) => machine.supportsTimer).length} machines</dd></div>
        <div><dt>Confirm readiness</dt><dd>{machines.filter((machine) => machine.supportsReadiness).length} machines</dd></div>
      </dl>
      <div>
        <SectionHeading title="Recent telemetry" />
        {events.length ? <ul className="admin-feed-events">{events.map((event) => <li key={event.id}><div><strong>{ws.machines[event.machineId]?.label}</strong><span>{event.label}</span></div><time>{fmtTime(event.at)}</time></li>)}</ul>
          : <p className="muted">New simulation events appear here.</p>}
      </div>
      {check && <div className="admin-feedback" data-ok={check.passed} role="status">{check.text}</div>}
      <div className="row wrap">
        <Button variant="secondary" onClick={test}><FlaskConical size={17} /> Test feed</Button>
        <Button variant={feed?.connected ? 'danger' : 'primary'} disabled={ws.clockMode !== 'presentation'} onClick={changeConnection}>{feed?.connected ? 'Disconnect feed' : 'Restore feed'}</Button>
      </div>
      {ws.clockMode !== 'presentation' && <p className="muted">Switch to presentation mode in Demo Controls to change a feed state.</p>}
    </div>
  </Dialog>
}

export function AdminIntegrations() {
  const ws = useWorkspace((state) => state.ws)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const selected = ws.shops[params.get('shop') ?? '']
  const feeds = Object.values(ws.integrations).filter((feed) => {
    const shop = ws.shops[feed.shopId]
    return shop && (!query.trim() || `${shop.name} ${shop.area}`.toLowerCase().includes(query.trim().toLowerCase()))
      && (!kind || feed.kind === kind) && (!status || feedHealth(feed, ws.now) === status)
  }).sort((left, right) => Number(left.connected) - Number(right.connected) || ws.shops[left.shopId].name.localeCompare(ws.shops[right.shopId].name))

  return <div className="stack admin-page">
    <PageHeader title="Integrations" description="Check the simulated feeds behind public machine availability." actions={<ActionLink to="/admin/laundromats/new" variant="secondary">Add demo branch</ActionLink>} />
    <Panel>
      <div className="admin-filters">
        <Field label="Find a feed"><input type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Branch or area" /></Field>
        <Field label="Integration type"><select value={kind} onChange={(event) => setKind(event.currentTarget.value)}><option value="">All sources</option>{sourceKinds.map((source) => <option key={source}>{source}</option>)}</select></Field>
        <Field label="Connection status"><select value={status} onChange={(event) => setStatus(event.currentTarget.value)}><option value="">All connections</option><option value="connected">Connected</option><option value="stale">Stale</option><option value="offline">Offline</option></select></Field>
      </div>
      {feeds.length ? <div className="table-wrap"><table className="table admin-table">
        <caption className="sr-only">Integration feed health for {feeds.length} branches</caption>
        <thead><tr><th scope="col">Branch</th><th scope="col">Source</th><th scope="col">Connection</th><th scope="col">Unknown / mapped</th><th scope="col">Last observation</th><th scope="col">Feed details</th></tr></thead>
        <tbody>{feeds.map((feed) => {
          const shop = ws.shops[feed.shopId]
          const machines = shopMachines(ws, shop.id)
          const unknown = machines.filter((machine) => machineState(ws, machine) === 'unknown').length
          return <tr key={feed.shopId}><th scope="row">{shop.name}<small>{shop.area}</small></th><td>{feed.kind}</td><td><FeedBadge integration={feed} now={ws.now} /></td><td>{unknown} / {machines.length}</td><td>{ageLabel(ws.now, feed.lastSeen)}</td>
            <td><Button variant="ghost" aria-label={`View feed for ${shop.name}`} onClick={() => setParams({ shop: shop.id })}>View feed</Button></td></tr>
        })}</tbody>
      </table></div> : <EmptyState icon={<Radio />} title="No matching feeds" description="Try another branch name, source or connection status." action={<Button variant="secondary" onClick={() => { setQuery(''); setKind(''); setStatus('') }}>Clear filters</Button>} />}
    </Panel>
    {selected && <FeedDetails key={selected.id} shop={selected} onClose={() => setParams({})} />}
  </div>
}

export function AdminAlerts() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const [filter, setFilter] = useState('active')
  const incidents = Object.values(ws.incidents).filter((record) => filter === 'all' || (filter === 'active' ? record.resolvedAt === undefined : record.resolvedAt !== undefined)).sort((a, b) => b.startedAt - a.startedAt)

  function run(command: Command, message: string) {
    const result = dispatch(command)
    flash(result.ok ? message : result.error, result.ok ? 'success' : 'error')
  }

  return <div className="stack admin-page">
    <PageHeader title="Technical alerts" description="Review feed outages, acknowledge them and restore simulated connections." actions={<ActionLink to="/admin/integrations" variant="secondary">Integrations</ActionLink>} />
    <Panel>
      <div className="admin-alert-filter"><Field label="Incident status"><select value={filter} onChange={(event) => setFilter(event.currentTarget.value)}><option value="active">Active incidents</option><option value="resolved">Resolved incidents</option><option value="all">All incidents</option></select></Field></div>
      {incidents.length ? <div className="table-wrap"><table className="table admin-table">
        <thead><tr><th scope="col">Incident</th><th scope="col">Branch</th><th scope="col">Affected machines</th><th scope="col">Detected (MYT)</th><th scope="col">State</th><th scope="col">Actions</th></tr></thead>
        <tbody>{incidents.map((incident) => <tr key={incident.id}>
          <th scope="row">{incident.id}<small>Heartbeat unavailable</small></th>
          <td><Link to={`/admin/integrations?shop=${encodeURIComponent(incident.shopId)}`}>{ws.shops[incident.shopId]?.name ?? incident.shopId}</Link></td>
          <td>{shopMachines(ws, incident.shopId).length}</td><td>{fmtDate(incident.startedAt)} · {fmtTime(incident.startedAt)}</td><td><IncidentBadge incident={incident} /></td>
          <td><div className="admin-actions-inline">
            {incident.resolvedAt === undefined && incident.acknowledgedAt === undefined && <Button variant="secondary" onClick={() => run({ type: 'acknowledge-incident', id: incident.id }, 'Incident acknowledged.')}>Acknowledge</Button>}
            {incident.resolvedAt === undefined && <Button variant="ghost" disabled={ws.clockMode !== 'presentation'} onClick={() => run({ type: 'set-integration', shopId: incident.shopId, connected: true }, 'Feed restored and incident resolved.')}>Retry connection</Button>}
            {incident.resolvedAt !== undefined && <span>Restored {fmtTime(incident.resolvedAt)}</span>}
          </div></td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon={<Bell />} title="No alerts for this filter" description="Feed disconnects and recoveries appear here as one incident per outage." />}
    </Panel>
  </div>
}

type Mapping = Pick<Machine, 'type' | 'capacityKg' | 'price'>
const starterMapping: Mapping[] = [{ type: 'washer', capacityKg: 10, price: 6 }, { type: 'dryer', capacityKg: 12, price: 5 }]

function AddBranch() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [ownerId, setOwnerId] = useState(Object.keys(ws.owners)[0] ?? '')
  const [area, setArea] = useState('Bandar Sunway')
  const [integration, setIntegration] = useState<IntegrationKind>('Vendor API')
  const [machines, setMachines] = useState<Mapping[]>(starterMapping)
  const [shouldFail, setShouldFail] = useState(false)
  const [tested, setTested] = useState<{ key: string; passed: boolean; message: string } | null>(null)
  const signature = JSON.stringify({ name, ownerId, area, integration, machines, shouldFail })
  const validTest = tested?.key === signature ? tested : null

  function updateMachine(index: number, update: Partial<Mapping>) {
    setMachines((records) => records.map((record, current) => current === index ? { ...record, ...update } : record))
  }

  function test() {
    const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const duplicate = Boolean(ws.shops[id])
    const validMappings = machines.every((machine) => Number.isInteger(machine.capacityKg) && machine.capacityKg >= 1 && machine.capacityKg <= 40 && Number.isFinite(machine.price) && machine.price >= 1 && machine.price <= 40)
    const message = !id || !area.trim() || !ws.owners[ownerId] ? 'Enter a branch name, area and owner before testing.'
      : duplicate ? 'Choose a unique branch name.' : !validMappings ? 'Each mapping needs capacity and price between 1 and 40.'
        : shouldFail ? 'Heartbeat timed out. Clear the simulated timeout and test again.' : ''
    setTested({ key: signature, passed: !message, message: message || `Feed validated. ${machines.length} machine mappings can be published.` })
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validTest?.passed) return
    const result = dispatch({ type: 'onboard-shop', name: name.trim(), ownerId, area: area.trim(), integration, machines })
    if (!result.ok) {
      setTested({ key: signature, passed: false, message: result.error })
      return
    }
    flash('Branch published to the demo directory.', 'success')
    navigate(result.id ? `/admin/integrations?shop=${encodeURIComponent(result.id)}` : '/admin/laundromats')
  }

  return <div className="stack admin-page">
    <PageHeader title="Add a demo branch" description="Map fictional machines to a source, test its heartbeat and publish the branch." back={{ to: '/admin/laundromats', label: 'Network directory' }} />
    <form className="stack" onSubmit={publish}>
      <Panel>
        <SectionHeading title="Branch and source" />
        <div className="admin-filters admin-form-filters">
          <Field label="Fictional branch name"><input required maxLength={48} value={name} onChange={(event) => setName(event.currentTarget.value)} /></Field>
          <Field label="Demo owner"><select value={ownerId} onChange={(event) => setOwnerId(event.currentTarget.value)}>{Object.values(ws.owners).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></Field>
          <Field label="Area"><input required maxLength={48} value={area} onChange={(event) => setArea(event.currentTarget.value)} /></Field>
          <Field label="Telemetry source"><select value={integration} onChange={(event) => setIntegration(event.currentTarget.value as IntegrationKind)}>{sourceKinds.map((source) => <option key={source}>{source}</option>)}</select></Field>
        </div>
      </Panel>
      <Panel>
        <SectionHeading title="Machine mappings" description="Sample identifiers are generated when the branch is published." />
        <div className="admin-mapping-list">{machines.map((machine, index) => <fieldset key={index} className="admin-mapping">
          <legend>Machine {index + 1}</legend>
          <div className="admin-filters">
            <Field label="Type"><select value={machine.type} onChange={(event) => updateMachine(index, { type: event.currentTarget.value as MachineType })}><option value="washer">Washer</option><option value="dryer">Dryer</option></select></Field>
            <Field label="Capacity (kg)"><input type="number" required min="1" max="40" value={machine.capacityKg || ''} onChange={(event) => updateMachine(index, { capacityKg: Number(event.currentTarget.value) })} /></Field>
            <Field label="Price (RM)"><input type="number" required min="1" max="40" step="0.01" value={machine.price || ''} onChange={(event) => updateMachine(index, { price: Number(event.currentTarget.value) })} /></Field>
          </div>
          {machines.length > 1 && <Button variant="ghost" aria-label={`Remove machine ${index + 1}`} onClick={() => setMachines((current) => current.filter((_, other) => other !== index))}>Remove</Button>}
        </fieldset>)}</div>
        <Button variant="secondary" disabled={machines.length >= 8} onClick={() => setMachines((current) => [...current, { type: 'washer', capacityKg: 9, price: 5 }])}>Add sample machine</Button>
      </Panel>
      <Panel>
        <SectionHeading title="Validate and activate" description="New branches use demo self-service hours and no staffed counter." />
        <label className="admin-checkbox"><input type="checkbox" checked={shouldFail} onChange={(event) => setShouldFail(event.currentTarget.checked)} /> Simulate a heartbeat timeout</label>
        {validTest && <div className="admin-feedback" data-ok={validTest.passed} role="status">{validTest.message}</div>}
        <div className="row wrap admin-form-actions"><Button variant="secondary" onClick={test}><FlaskConical size={16} /> Test connection</Button><Button variant="primary" type="submit" disabled={!validTest?.passed}>Activate branch</Button></div>
      </Panel>
    </form>
  </div>
}

export function AdminDirectory() {
  const { pathname } = useLocation()
  const ws = useWorkspace((state) => state.ws)
  const [query, setQuery] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [service, setService] = useState('')
  const shops = Object.values(ws.shops).filter((shop) => (!query.trim() || `${shop.name} ${shop.area}`.toLowerCase().includes(query.trim().toLowerCase()))
    && (!ownerId || ownerId === shop.ownerId) && (!service || Boolean(shop.counter) === (service === 'counter'))).sort((left, right) => left.name.localeCompare(right.name))

  if (pathname.endsWith('/new')) return <AddBranch />

  return <div className="stack admin-page">
    <PageHeader title="Network directory" description={`${Object.keys(ws.shops).length} fictional branches in the demo network.`} actions={<ActionLink to="/admin/laundromats/new">Add demo branch</ActionLink>} />
    <Panel>
      <div className="admin-filters">
        <Field label="Find a branch"><input type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder="Branch or area" /></Field>
        <Field label="Owner"><select value={ownerId} onChange={(event) => setOwnerId(event.currentTarget.value)}><option value="">All owners</option>{Object.values(ws.owners).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></Field>
        <Field label="Services"><select value={service} onChange={(event) => setService(event.currentTarget.value)}><option value="">All branches</option><option value="counter">Staffed drop-off available</option><option value="self">Self-service only</option></select></Field>
      </div>
      {shops.length ? <div className="table-wrap"><table className="table admin-table">
        <thead><tr><th scope="col">Branch</th><th scope="col">Owner</th><th scope="col">Services</th><th scope="col">Machines</th><th scope="col">Feed</th><th scope="col">Public listing</th></tr></thead>
        <tbody>{shops.map((shop) => <tr key={shop.id}><th scope="row">{shop.name}<small>{shop.area}</small></th><td>{ws.owners[shop.ownerId]?.name ?? 'Unassigned'}</td><td>{shop.counter ? 'Self-service and drop-off' : 'Self-service'}</td>
          <td>{shopMachines(ws, shop.id).length}</td><td><Link to={`/admin/integrations?shop=${encodeURIComponent(shop.id)}`} aria-label={`View feed for ${shop.name}`}><FeedBadge integration={ws.integrations[shop.id]} now={ws.now} /></Link></td><td><ActionLink to={shopHref(shop.id)} variant="ghost">View listing</ActionLink></td></tr>)}</tbody>
      </table></div> : <EmptyState icon={<Store />} title="No matching branches" description="Try changing the name, owner or service filters." />}
    </Panel>
  </div>
}

export function AdminUsers() {
  const ws = useWorkspace((state) => state.ws)
  const ownerId = useWorkspace((state) => state.ownerId)
  const setOwner = useWorkspace((state) => state.setOwner)
  const owners = Object.values(ws.owners)
  return <div className="stack admin-page">
    <PageHeader title="Demo owners" description="Browse fictional owner and branch assignments used by the role switcher." />
    <Panel>
      <SectionHeading title="Operator role" description="Choose an owner for the next operator walkthrough." />
      <div className="admin-role-select">
        <Field label="Active demo owner"><select value={ownerId} onChange={(event) => setOwner(event.currentTarget.value)}>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></Field>
        <ActionLink to="/operator/overview" variant="secondary">Open operator view</ActionLink>
      </div>
    </Panel>
    <Panel>
      <SectionHeading title="Owner directory" />
      <div className="table-wrap"><table className="table admin-table"><thead><tr><th scope="col">Owner</th><th scope="col">Demo ID</th><th scope="col">Owned branches</th></tr></thead>
        <tbody>{owners.map((owner) => <tr key={owner.id}><th scope="row">{owner.name}</th><td>{owner.id}</td><td>{Object.values(ws.shops).filter((shop) => shop.ownerId === owner.id).map((shop) => shop.name).join(', ') || 'No branches'}</td></tr>)}</tbody>
      </table></div>
    </Panel>
  </div>
}

const scenarios = [
  { label: 'Compare availability', href: '/customer/explore', icon: Store },
  { label: 'Track a cycle', href: '/customer/laundromats/loop-lagoon/machines/loop-lagoon-w02', icon: Timer },
  { label: 'Report a fault', href: '/customer/reports/new?shop=loop-lagoon&machine=loop-lagoon-w01', icon: TriangleAlert },
  { label: 'Review usage', href: '/operator/analytics', icon: Activity },
  { label: 'Join a drop-off queue', href: '/customer/drop-off/loop-lagoon', icon: Users },
]

export function AdminDemo() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const reset = useWorkspace((state) => state.reset)
  const exportSnapshot = useWorkspace((state) => state.exportSnapshot)
  const importSnapshot = useWorkspace((state) => state.importSnapshot)
  const storageStatus = useWorkspace((state) => state.storageStatus)
  const [params] = useSearchParams()
  const [shopId, setShopId] = useState(params.get('shop') ?? 'loop-lagoon')
  const [machineId, setMachineId] = useState(params.get('machine') ?? 'loop-lagoon-w02')
  const [advance, setAdvance] = useState(5)
  const [cycleMinutes, setCycleMinutes] = useState(18)
  const [confirm, setConfirm] = useState<'reset' | 'import' | null>(null)
  const [importText, setImportText] = useState('')
  const shops = Object.values(ws.shops)
  const shop = ws.shops[shopId] ?? shops[0]
  const machines = shop ? shopMachines(ws, shop.id) : []
  const machine = machines.find((record) => record.id === machineId) ?? machines[0]
  const state = machine ? machineState(ws, machine) : 'unknown'
  const cycle = machine ? currentCycle(ws, machine) : undefined
  const feed = shop ? ws.integrations[shop.id] : undefined
  const queue = shop?.counter ? getQueueInfo(ws, shop) : null
  const canSimulate = ws.clockMode === 'presentation'

  function execute(command: Command, message: string) {
    const result = dispatch(command)
    flash(result.ok ? message : result.error, result.ok ? 'success' : 'error')
  }

  function exportDemo() {
    const url = URL.createObjectURL(new Blob([exportSnapshot()], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'laundryloop-demo-workspace.json'
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }

  async function readImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (file.size > 4_000_000) {
      flash('Choose a LaundryLoop workspace file under 4 MB.', 'error')
      return
    }
    try {
      setImportText(await file.text())
      setConfirm('import')
    } catch {
      flash('The selected file could not be read.', 'error')
    }
  }

  function restoreDemo() {
    const result = importSnapshot(importText)
    if (!result.ok) {
      flash(result.error, 'error')
      return
    }
    setConfirm(null)
    setImportText('')
    flash('Demo workspace imported.', 'success')
  }

  function resetDemo() {
    const result = reset()
    if (!result.ok) {
      flash(result.error, 'error')
      return
    }
    setConfirm(null)
    setShopId('loop-lagoon')
    setMachineId('loop-lagoon-w02')
    flash(localDemo ? 'Original demo workspace restored.' : 'Demo reset. Check the team save status.')
  }

  return <div className="stack admin-page">
    <PageHeader title="Demo controls" description="Run reproducible walkthroughs with fictional records and simulated telemetry." />
    <Panel className="admin-clock-panel">
      <div className="admin-clock-main">
        <div className="admin-clock-heading"><span className="admin-clock-icon"><Clock3 size={25} aria-hidden="true" /></span><span>Demo clock</span></div>
        <strong>{fmtTime(ws.now)}</strong>
        <span>{fmtDate(ws.now)} · Malaysia time</span>
        <div className="admin-clock-mode">
          <Button variant="secondary" aria-pressed={canSimulate} onClick={() => execute({ type: 'set-clock-mode', mode: 'presentation' }, 'Presentation mode active.')}><Pause size={15} /> Presentation</Button>
          <Button variant="secondary" aria-pressed={!canSimulate} onClick={() => execute({ type: 'set-clock-mode', mode: 'auto' }, 'Automatic mode active.')}><Play size={15} /> Automatic</Button>
        </div>
        {!localDemo && !canSimulate && <small>{canRunAutomaticClock(ws) ? 'This tab is running the team clock.' : 'Select Automatic to run the team clock from this tab.'}</small>}
      </div>
      <div className="admin-clock-actions">
        <SectionHeading title="Set a walkthrough time" description="Apply a preset or advance the clock to trigger due events." />
        <div className="row wrap">
          <Button variant="secondary" onClick={() => execute({ type: 'set-demo-time', preset: 'office' }, 'Demo clock set to office hours.')}><CalendarClock size={16} /> Office hours</Button>
          <Button variant="secondary" onClick={() => execute({ type: 'set-demo-time', preset: 'after' }, 'Demo clock set to after hours.')}><CalendarClock size={16} /> After hours</Button>
        </div>
        <form className="admin-time-form" onSubmit={(event) => { event.preventDefault(); execute({ type: 'advance-time', minutes: advance }, 'Demo clock advanced.') }}>
          <Field label="Minutes to advance"><input type="number" required min="1" max="1440" value={advance || ''} onChange={(event) => setAdvance(Number(event.currentTarget.value))} /></Field><Button variant="primary" type="submit">Advance time</Button>
        </form>
      </div>
    </Panel>
    <div className="admin-two-up">
      <Panel>
        <SectionHeading title="Machine telemetry" description="Send events from a simulated external machine feed." />
        <div className="admin-filters admin-machine-filters">
          <Field label="Demo branch"><select value={shop?.id ?? ''} onChange={(event) => { setShopId(event.currentTarget.value); setMachineId('') }}>{shops.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></Field>
          <Field label="Demo machine"><select value={machine?.id ?? ''} onChange={(event) => setMachineId(event.currentTarget.value)}>{machines.map((option) => <option key={option.id} value={option.id}>{option.label} · {option.capacityKg} kg</option>)}</select></Field>
        </div>
        {machine ? <>
          <div className="admin-selected-machine"><div><strong>{machine.label}</strong><span>{machine.id}</span></div><MachineBadge state={state} /><ActionLink to={machineHref(machine)} variant="ghost">View machine</ActionLink></div>
          {cycle && machine.supportsSession && <div className="admin-session-code"><span>Sample session code</span><code>{cycle.code}</code></div>}
          <div className="admin-time-form">
            <Field label="Cycle length (min)"><input type="number" min="1" max="180" value={cycleMinutes || ''} onChange={(event) => setCycleMinutes(Number(event.currentTarget.value))} /></Field>
            <Button variant="primary" disabled={!canSimulate || state !== 'available' || cycleMinutes < 1 || cycleMinutes > 180} onClick={() => execute({ type: 'simulate-machine', machineId: machine.id, action: 'start', durationMinutes: cycleMinutes }, 'Simulated cycle started.')}>Start simulated cycle</Button>
          </div>
          <div className="row wrap admin-form-actions">
            <Button variant="secondary" disabled={!canSimulate || !feed?.connected || machine.state !== 'running'} onClick={() => execute({ type: 'simulate-machine', machineId: machine.id, action: 'finish' }, 'Cycle completion event sent.')}>Finish cycle</Button>
            <Button variant="secondary" disabled={!canSimulate || !feed?.connected || !['completed', 'unconfirmed', 'fault'].includes(machine.state)} onClick={() => execute({ type: 'simulate-machine', machineId: machine.id, action: 'ready' }, 'Machine readiness confirmed by the demo feed.')}>Confirm machine ready</Button>
            <Button variant="danger" disabled={!canSimulate || !feed?.connected || machine.state === 'fault'} onClick={() => execute({ type: 'simulate-machine', machineId: machine.id, action: 'fault' }, 'Verified fault event sent.')}>Trigger verified fault</Button>
          </div>
          {!canSimulate && <p className="muted admin-mode-hint">Select Presentation to send machine events manually.</p>}
        </> : <p className="muted">Select a branch with machines to send an event.</p>}
      </Panel>
      <div className="stack">
        <Panel>
          <SectionHeading title="Branch feed" description={shop?.name ?? 'Select a branch'} action={<FeedBadge integration={feed} now={ws.now} />} />
          <p className="muted">A disconnected feed changes affected machine statuses to Unknown. Active maintenance restrictions take priority.</p>
          {shop && feed && <Button variant={feed.connected ? 'danger' : 'primary'} disabled={!canSimulate} onClick={() => execute({ type: 'set-integration', shopId: shop.id, connected: !feed.connected }, feed.connected ? 'Demo feed disconnected.' : 'Demo feed restored.')}>{feed.connected ? 'Disconnect feed' : 'Restore feed'}</Button>}
        </Panel>
        <Panel>
          <SectionHeading title="Staffed counter" description={shop?.name ?? 'Select a branch'} action={queue ? <Badge tone={queue.status === 'open' ? 'green' : 'amber'}>{counterStateLabels[queue.status]}</Badge> : undefined} />
          {queue && shop ? <>
            <p className="muted">{queue.waiting} waiting · {queue.active - queue.waiting} at the counter</p>
            <Button variant="secondary" disabled={!canSimulate || queue.status !== 'open'} onClick={() => execute({ type: 'add-queue-guest', shopId: shop.id }, 'Sample ticket added to the queue.')}>Add sample ticket</Button>
          </> : <p className="muted">Choose a branch with a staffed counter to add a sample ticket.</p>}
        </Panel>
      </div>
    </div>
    <Panel>
      <SectionHeading title="Walkthrough shortcuts" />
      <div className="admin-scenarios">{scenarios.map(({ label, href, icon: Icon }) => <ActionLink key={href} to={href} variant="secondary"><Icon size={17} />{label}</ActionLink>)}</div>
    </Panel>
    <Panel>
      <SectionHeading title="Demo workspace" description="Export a backup, import a saved demo or restore the original fixture." action={localDemo ? <Badge tone={storageStatus === 'saved' ? 'green' : 'amber'}>{storageStatus === 'saved' ? 'Saved in this browser' : 'In memory only'}</Badge> : undefined} />
      <div className="row wrap admin-form-actions">
        <Button variant="secondary" onClick={exportDemo}><Download size={16} /> Export workspace</Button>
        <label className="admin-file-button"><Upload size={16} /> Import workspace<input type="file" accept="application/json,.json" onChange={readImport} /></label>
        <Button variant="danger" onClick={() => setConfirm('reset')}><RotateCcw size={16} /> Reset demo</Button>
      </div>
    </Panel>
    {confirm && <Dialog title={confirm === 'reset' ? 'Reset this workspace?' : 'Import this workspace?'} description={confirm === 'reset' ? (localDemo ? 'This restores the original demo records in this browser.' : 'This restores the original demo records for everyone in this team workspace.') : (localDemo ? 'Importing replaces the workspace in this browser with records from your saved file.' : 'Importing replaces the team workspace for everyone with records from your saved file.')} onClose={() => { setConfirm(null); setImportText('') }}>
      <div className="row wrap admin-form-actions">
        <Button variant="secondary" onClick={() => { setConfirm(null); setImportText('') }}>Cancel</Button>
        {confirm === 'reset' ? <Button variant="danger" onClick={resetDemo}>Reset workspace</Button>
          : <Button onClick={restoreDemo}>Import and replace workspace</Button>}
      </div>
    </Dialog>}
  </div>
}
