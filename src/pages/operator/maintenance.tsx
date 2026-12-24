import { useState, type FormEvent } from 'react'
import { AlertTriangle, Wrench } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ageLabel, caseStatusLabels, fmtDate, fmtTime, machineState } from '../../domain/selectors'
import type { Command, Machine, MaintenanceCase, Priority } from '../../domain/types'
import { Select } from '../../Select'
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  MachineBadge,
  PageHeader,
  Panel,
  ScrollRegion,
  SectionHeading,
} from '../../ui'
import {
  priorityNames,
  priorityRank,
  activeCase,
  caseHref,
  monitorHref,
  branchHref,
  useOperator,
  useFilters,
  PriorityBadge,
  CaseBadge,
  OperatorEmpty,
  InlineError,
  TableSearch,
} from './shared'

type CaseAction = Extract<Command, { type: 'case-action' }>['action']

const caseActions: Record<CaseAction, string> = {
  investigate: 'Start investigation',
  confirm: 'Confirm fault',
  restrict: 'Restrict machine',
  repair: 'Record repair',
  pass: 'Pass verification',
  fail: 'Fail verification',
  unconfirmed: 'Close as unconfirmed',
  duplicate: 'Link duplicate',
}

export function CreateCaseDialog({
  machines,
  onClose,
}: {
  machines: Machine[]
  onClose: () => void
}) {
  const { ws, dispatch, flash } = useOperator()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [machineId, setMachineId] = useState(machines.length === 1 ? machines[0].id : '')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const result = dispatch({
      type: 'create-case',
      machineId,
      category: String(fields.get('category')),
      description: String(fields.get('description')),
      priority: String(fields.get('priority')) as Priority,
    })
    if (!result.ok) return setError(result.error)
    flash('Maintenance request created.')
    onClose()
    if (result.id) navigate(caseHref(result.id))
  }
  return (
    <Dialog
      title="Create maintenance request"
      description="Record an issue for a machine at one of your branches."
      onClose={onClose}
    >
      <form className="stack op-form" onSubmit={submit}>
        <Field label="Machine">
          <Select required value={machineId} onChange={(event) => setMachineId(event.target.value)}>
            <option value="">Choose a machine</option>
            {machines.map((machine) => (
              <option value={machine.id} key={machine.id}>
                {ws.shops[machine.shopId]?.name} · {machine.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="form-grid">
          <Field label="Issue category">
            <input
              name="category"
              required
              maxLength={80}
              defaultValue=""
              placeholder="e.g. Door latch fault"
            />
          </Field>
          <Field label="Priority">
            <Select name="priority">
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          </Field>
        </div>
        <Field label="Description">
          <textarea
            name="description"
            required
            minLength={4}
            maxLength={750}
            rows={3}
            placeholder="Describe what was observed."
          />
        </Field>
        <InlineError error={error} />
        <div className="op-form-actions">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Create request
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function CaseActionDialog({
  action,
  entry,
  onClose,
}: {
  action: CaseAction
  entry: MaintenanceCase
  onClose: () => void
}) {
  const { ws, dispatch, flash } = useOperator()
  const [error, setError] = useState('')
  const duplicateCandidates = Object.values(ws.cases).filter(
    (candidate) =>
      candidate.machineId === entry.machineId &&
      candidate.id !== entry.id &&
      candidate.status !== 'duplicate' &&
      candidate.status !== 'unconfirmed',
  )
  const notesRequired = action !== 'investigate' && action !== 'confirm'
  const detail =
    action === 'restrict'
      ? 'The dashboard will show this machine as out of service. Follow your on-site procedure to secure it.'
      : action === 'fail'
        ? 'The case will return to In Progress. Any existing restriction stays in place.'
        : action === 'pass'
          ? 'Confirm that the machine passed its checks. This clears the hold for this repair. Other faults or missing updates may still keep it unavailable.'
          : undefined

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const result = dispatch({
      type: 'case-action',
      caseId: entry.id,
      action,
      note: String(fields.get('note') ?? ''),
      priority: (fields.get('priority') ?? undefined) as Priority | undefined,
      assignee: fields.get('assignee')?.toString(),
      linkedCaseId: fields.get('linkedCaseId')?.toString(),
    })
    if (!result.ok) return setError(result.error)
    flash(`Case ${entry.id} updated.`)
    onClose()
  }

  return (
    <Dialog title={caseActions[action]} description={detail} onClose={onClose}>
      <form className="stack op-form" onSubmit={submit}>
        {action === 'confirm' && (
          <div className="form-grid">
            <Field label="Priority">
              <Select name="priority" defaultValue={entry.priority}>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <Field label="Assign technician">
              <input
                required
                name="assignee"
                maxLength={80}
                defaultValue={entry.assignee}
                placeholder="e.g. Aina"
              />
            </Field>
          </div>
        )}
        {action === 'duplicate' && (
          <Field label="Existing case">
            <Select required name="linkedCaseId">
              <option value="">Choose a case</option>
              {duplicateCandidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.id} · {candidate.category}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={
            action === 'restrict'
              ? 'Restriction reason'
              : action === 'unconfirmed'
                ? 'Closure reason'
                : notesRequired
                  ? 'Notes'
                  : 'Notes (optional)'
          }
        >
          <textarea
            name="note"
            rows={3}
            maxLength={650}
            required={notesRequired}
            placeholder="Record your observations for the case timeline."
          />
        </Field>
        <InlineError error={error} />
        <div className="op-form-actions">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={action === 'restrict' ? 'danger' : 'primary'}>
            {caseActions[action]}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function CaseDetails({ entry }: { entry: MaintenanceCase }) {
  const { ws } = useOperator()
  const [action, setAction] = useState<CaseAction | null>(null)
  const shop = ws.shops[entry.shopId]
  const machine = ws.machines[entry.machineId]
  const report = Object.values(ws.reports).find((item) => item.caseId === entry.id)
  const history = Object.values(ws.cases)
    .filter((item) => item.machineId === entry.machineId && item.id !== entry.id)
    .sort((a, b) => b.createdAt - a.createdAt)
  const canRestrict = activeCase(entry) && entry.restrictedSince === undefined
  const related = history.some(
    (item) => item.status !== 'duplicate' && item.status !== 'unconfirmed',
  )

  return (
    <div className="stack op-page">
      <PageHeader
        title={entry.id}
        description={`${shop.name} · ${machine?.label ?? entry.machineId}`}
        eyebrow="Maintenance case"
        back={{ to: branchHref('maintenance', shop.id), label: 'Maintenance inbox' }}
        actions={
          <div className="row wrap">
            <PriorityBadge priority={entry.priority} />
            <CaseBadge status={entry.status} />
          </div>
        }
      />
      {entry.restrictedSince !== undefined && (
        <div className="op-notice op-notice-warning">
          <AlertTriangle size={19} />
          <div>
            <strong>Machine restricted</strong>
            <p>
              Restriction logged at {fmtTime(entry.restrictedSince)}. A passed verification releases
              this case’s restriction.
            </p>
          </div>
        </div>
      )}
      <div className="op-case-grid">
        <div className="stack">
          <Panel className="op-panel">
            <SectionHeading title={entry.category} />
            <p className="op-report-description">{entry.description}</p>
            <dl className="op-details">
              <div>
                <dt>Source</dt>
                <dd>{entry.source}</dd>
              </div>
              <div>
                <dt>Opened</dt>
                <dd>
                  {fmtDate(entry.createdAt)} · {fmtTime(entry.createdAt)}
                </dd>
              </div>
              <div>
                <dt>Assigned technician</dt>
                <dd>{entry.assignee || 'Unassigned'}</dd>
              </div>
              {report && (
                <div>
                  <dt>Customer report</dt>
                  <dd>{report.id}</dd>
                </div>
              )}
              {entry.linkedCaseId && (
                <div>
                  <dt>Linked case</dt>
                  <dd>
                    <Link className="op-text-link" to={caseHref(entry.linkedCaseId)}>
                      {entry.linkedCaseId}
                    </Link>
                  </dd>
                </div>
              )}
            </dl>
            {report?.photo && (
              <figure className="op-report-photo">
                <img src={report.photo} alt="Photo attached to the reported issue" />
                <figcaption>Photo attached by the customer</figcaption>
              </figure>
            )}
          </Panel>
          <Panel className="op-panel">
            <SectionHeading title="Case timeline" />
            <ol className="op-timeline">
              {entry.timeline
                .slice()
                .reverse()
                .map((item, index) => (
                  <li key={`${item.at}-${item.label}-${index}`}>
                    <strong>{item.label}</strong>
                    <time>
                      {fmtDate(item.at)} · {fmtTime(item.at)}
                    </time>
                    {item.note && (
                      <p>
                        <span className="op-note-label">Staff note</span> {item.note}
                      </p>
                    )}
                    {item.publicNote && (
                      <p>
                        <span className="op-note-label">Customer update</span> {item.publicNote}
                      </p>
                    )}
                  </li>
                ))}
            </ol>
          </Panel>
        </div>
        <div className="stack">
          <Panel className="op-panel">
            <SectionHeading title="Next action" />
            <div className="op-action-stack">
              {entry.status === 'pending' && (
                <Button variant="primary" onClick={() => setAction('investigate')}>
                  {caseActions.investigate}
                </Button>
              )}
              {entry.status === 'investigating' && (
                <>
                  <Button variant="primary" onClick={() => setAction('confirm')}>
                    {caseActions.confirm}
                  </Button>
                  {entry.restrictedSince === undefined && (
                    <>
                      <Button variant="secondary" onClick={() => setAction('unconfirmed')}>
                        {caseActions.unconfirmed}
                      </Button>
                      {related && (
                        <Button variant="secondary" onClick={() => setAction('duplicate')}>
                          {caseActions.duplicate}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
              {entry.status === 'progress' && (
                <Button variant="primary" onClick={() => setAction('repair')}>
                  {caseActions.repair}
                </Button>
              )}
              {entry.status === 'verification' && (
                <>
                  <Button variant="primary" onClick={() => setAction('pass')}>
                    {caseActions.pass}
                  </Button>
                  <Button variant="secondary" onClick={() => setAction('fail')}>
                    {caseActions.fail}
                  </Button>
                </>
              )}
              {canRestrict && (
                <Button variant="secondary" onClick={() => setAction('restrict')}>
                  <AlertTriangle size={16} />
                  {caseActions.restrict}
                </Button>
              )}
              {!activeCase(entry) && (
                <p className="op-panel-empty">
                  This case is closed. Its history remains available here.
                </p>
              )}
            </div>
          </Panel>
          {machine && (
            <Panel className="op-panel">
              <SectionHeading
                title="Machine evidence"
                action={<MachineBadge state={machineState(ws, machine)} />}
              />
              <dl className="op-details">
                <div>
                  <dt>Machine</dt>
                  <dd>
                    <Link to={monitorHref(machine.id)} className="op-text-link">
                      {machine.label}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt>Feed source</dt>
                  <dd>{ws.integrations[shop.id]?.kind ?? 'Unavailable'}</dd>
                </div>
              </dl>
              {history.length > 0 && (
                <ul className="op-list">
                  {history.slice(0, 3).map((item) => (
                    <li key={item.id}>
                      <Link className="op-list-link" to={caseHref(item.id)}>
                        <strong>{item.category}</strong>
                        <span>{item.id}</span>
                      </Link>
                      <CaseBadge status={item.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>
      {action && <CaseActionDialog action={action} entry={entry} onClose={() => setAction(null)} />}
    </div>
  )
}

export function OperatorMaintenance() {
  const { caseId } = useParams()
  const { ws, ownerId, cases, machines } = useOperator()
  const filters = useFilters()
  const [create, setCreate] = useState(false)
  const entry = caseId ? ws.cases[caseId] : undefined
  const status = filters.value('status', 'all')
  const priority = filters.value('priority', 'all')
  const source = filters.value('source', 'all')
  const machine = filters.value('machine')
  const sort = filters.value('sort', 'priority')
  const date = filters.value('date', 'all')
  const query = filters.value('q').trim().toLowerCase()
  const found = cases
    .filter((item) => {
      const text =
        `${item.id} ${item.category} ${item.description} ${ws.machines[item.machineId]?.label} ${ws.shops[item.shopId]?.name} ${item.assignee}`.toLowerCase()
      const statusMatches =
        status === 'all' || item.status === status || (status === 'open' && activeCase(item))
      const dateMatches =
        date === 'all' ||
        (date === 'today'
          ? fmtDate(item.createdAt) === fmtDate(ws.now)
          : item.createdAt <= ws.now && item.createdAt >= ws.now - 7 * 86_400_000)
      return (
        statusMatches &&
        dateMatches &&
        (!machine || item.machineId === machine) &&
        (priority === 'all' || item.priority === priority) &&
        (source === 'all' || item.source === source) &&
        text.includes(query)
      )
    })
    .sort((a, b) =>
      sort === 'oldest'
        ? a.createdAt - b.createdAt
        : sort === 'latest'
          ? b.createdAt - a.createdAt
          : Number(activeCase(b)) - Number(activeCase(a)) ||
            priorityRank[b.priority] - priorityRank[a.priority] ||
            a.createdAt - b.createdAt,
    )

  if (caseId)
    return entry && ws.shops[entry.shopId]?.ownerId === ownerId ? (
      <CaseDetails key={entry.id} entry={entry} />
    ) : (
      <OperatorEmpty back="/operator/maintenance" title="Maintenance case unavailable" />
    )

  return (
    <div className="stack op-page">
      <PageHeader
        title="Maintenance inbox"
        description="Review reports, coordinate repairs and verify machines before returning them to service."
        actions={
          <Button variant="primary" onClick={() => setCreate(true)} disabled={!machines.length}>
            <Wrench size={17} />
            Create request
          </Button>
        }
      />
      <div className="op-counts">
        {(['pending', 'investigating', 'progress', 'verification', 'resolved'] as const).map(
          (stage) => (
            <Button
              key={stage}
              className="op-count"
              variant={status === stage ? 'primary' : 'secondary'}
              aria-pressed={status === stage}
              onClick={() => filters.set('status', status === stage ? 'all' : stage)}
            >
              <strong>{cases.filter((item) => item.status === stage).length}</strong>
              {caseStatusLabels[stage]}
            </Button>
          ),
        )}
      </div>
      <Panel className="op-panel">
        <div className="op-filter-grid op-filter-wide">
          <TableSearch
            label="Search cases"
            value={filters.value('q')}
            onChange={(value) => filters.set('q', value)}
            placeholder="Case, issue or branch"
          />
          <Field label="Status">
            <Select value={status} onChange={(event) => filters.set('status', event.target.value)}>
              <option value="all">All statuses</option>
              <option value="open">Open cases</option>
              {Object.entries(caseStatusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select
              value={priority}
              onChange={(event) => filters.set('priority', event.target.value)}
            >
              <option value="all">All priorities</option>
              {Object.entries(priorityNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Source">
            <Select value={source} onChange={(event) => filters.set('source', event.target.value)}>
              <option value="all">All sources</option>
              <option>Customer</option>
              <option>Operator</option>
              <option>Telemetry</option>
            </Select>
          </Field>
          <Field label="Opened">
            <Select value={date} onChange={(event) => filters.set('date', event.target.value)}>
              <option value="all">All dates</option>
              <option value="today">Today</option>
              <option value="week">Past 7 days</option>
            </Select>
          </Field>
          <Field label="Sort by">
            <Select value={sort} onChange={(event) => filters.set('sort', event.target.value)}>
              <option value="priority">Highest priority first</option>
              <option value="oldest">Oldest first</option>
              <option value="latest">Newest first</option>
            </Select>
          </Field>
        </div>
        <div className="op-results">
          <span role="status">
            {found.length} {found.length === 1 ? 'case' : 'cases'}
            {machine &&
              ` · ${machines.find((item) => item.id === machine)?.label ?? 'Selected machine'}`}
          </span>
          <Button variant="ghost" onClick={filters.clear}>
            Clear filters
          </Button>
        </div>
        {found.length ? (
          <ScrollRegion label="Maintenance cases">
            <table className="table op-table case-table">
              <thead>
                <tr>
                  <th scope="col">Case</th>
                  <th scope="col">Machine</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Assigned to</th>
                  <th scope="col">Status</th>
                  <th scope="col">Age</th>
                </tr>
              </thead>
              <tbody>
                {found.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link to={caseHref(item.id)} className="op-text-link">
                        {item.id} · {item.category}
                      </Link>
                      <span className="op-table-meta">{item.source}</span>
                    </th>
                    <td>
                      {ws.machines[item.machineId]?.label}
                      <span className="op-table-meta">{ws.shops[item.shopId]?.name}</span>
                    </td>
                    <td>
                      <PriorityBadge priority={item.priority} />
                    </td>
                    <td>{item.assignee || 'Unassigned'}</td>
                    <td>
                      <CaseBadge status={item.status} />
                    </td>
                    <td>{ageLabel(ws.now, item.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState
            title="No matching cases"
            description="Try changing your filters or choosing another branch."
          />
        )}
      </Panel>
      {create && <CreateCaseDialog machines={machines} onClose={() => setCreate(false)} />}
    </div>
  )
}
