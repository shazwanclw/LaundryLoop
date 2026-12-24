import { useState, type FormEvent } from 'react'
import { AlertTriangle, ClipboardCheck, Wrench } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { reportersOf } from '../../domain/reporters'
import { issuesFor } from '../../domain/issues'
import { ageLabel, fmtDate, fmtTime, machineState, subjectLabel } from '../../domain/selectors'
import type { Command, Machine, MaintenanceCase, Priority } from '../../domain/types'
import { Select } from '../../Select'
import { ActionLink, Button, Dialog, Field, MachineBadge, PageHeader, Panel, SectionHeading } from '../../ui'
import { AttentionChart, peopleText, ReportList } from './reports'
import {
  activeCase,
  caseHref,
  monitorHref,
  branchHref,
  useOperator,
  PriorityBadge,
  CaseBadge,
  OperatorEmpty,
  InlineError,
} from './shared'

const sourceNames: Record<MaintenanceCase['source'], string> = {
  Customer: 'Customer',
  Operator: 'Staff',
  Telemetry: 'The machine',
}

type CaseAction = Extract<Command, { type: 'case-action' }>['action']

const caseActions: Record<CaseAction, string> = {
  investigate: 'Start investigation',
  confirm: 'Assign repair',
  restrict: 'Restrict machine',
  repair: 'Record repair',
  pass: 'Pass verification',
  fail: 'Fail verification',
  unconfirmed: 'Close without repair',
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
  const type = machines.find((machine) => machine.id === machineId)?.type
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const result = dispatch({
      type: 'create-case',
      machineId,
      category: String(fields.get('category') ?? ''),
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
            <option value="" hidden>
              Select a machine
            </option>
            {machines.map((machine) => (
              <option value={machine.id} key={machine.id}>
                {ws.shops[machine.shopId]?.name} · {machine.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="form-grid">
          <Field label="Issue">
            <Select name="category" required defaultValue="" disabled={!type}>
              <option value="" hidden>
                {type ? 'Select an issue' : 'Choose the machine first'}
              </option>
              {type && issuesFor([type]).map((label) => <option key={label}>{label}</option>)}
            </Select>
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
      candidate.shopId === entry.shopId &&
      candidate.machineId === entry.machineId &&
      candidate.place === entry.place &&
      candidate.id !== entry.id &&
      candidate.status !== 'duplicate' &&
      candidate.status !== 'unconfirmed',
  )
  const notesRequired = action !== 'investigate' && action !== 'confirm'
  const detail =
    action === 'restrict'
      ? 'The dashboard will show this machine as out of service. Follow your on-site procedure to secure it.'
      : action === 'fail'
        ? 'The case goes back to In repair. A restricted machine stays restricted.'
        : action === 'pass'
          ? 'The machine passed its test. It goes back into service unless another case still holds it.'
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
              <option value="" hidden>
                Select a case
              </option>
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
  const machine = entry.machineId ? ws.machines[entry.machineId] : undefined
  const people = reportersOf(ws, entry)
  const history = Object.values(ws.cases)
    .filter(
      (item) =>
        item.shopId === entry.shopId &&
        item.machineId === entry.machineId &&
        item.place === entry.place &&
        item.id !== entry.id,
    )
    .sort((a, b) => b.createdAt - a.createdAt)
  const canRestrict = machine && activeCase(entry) && entry.restrictedSince === undefined
  const related = history.some(
    (item) => item.status !== 'duplicate' && item.status !== 'unconfirmed',
  )

  return (
    <div className="stack op-page">
      <PageHeader
        title={subjectLabel(ws, entry)}
        description={`${entry.category} · ${shop.name}`}
        eyebrow={`Case ${entry.id}`}
        back={{ to: branchHref('maintenance', shop.id), label: 'Reports and repairs' }}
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
            {people.length === 0 && <p className="op-report-description">{entry.description}</p>}
            <dl className="op-details">
              <div>
                <dt>Opened</dt>
                <dd>
                  {fmtDate(entry.createdAt)} · {fmtTime(entry.createdAt)}
                </dd>
              </div>
              <div>
                <dt>Reported by</dt>
                <dd>{people.length ? peopleText(people.length) : sourceNames[entry.source]}</dd>
              </div>
              <div>
                <dt>Assigned technician</dt>
                <dd>{entry.assignee || 'Unassigned'}</dd>
              </div>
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
              {machine && ['pending', 'investigating'].includes(entry.status) && (
                <ActionLink to={`/operator/checks/new?branch=${encodeURIComponent(shop.id)}`} variant="secondary">
                  <ClipboardCheck size={16} aria-hidden="true" />
                  Check it at the shop
                </ActionLink>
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
                title="Machine"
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
      {people.length > 0 && (
        <Panel className="op-panel">
          <SectionHeading title="Who reported it" />
          <ul className="reporters">
            {people.map((person) => (
              <li key={person.id}>
                <span className="reporter-initial" aria-hidden="true">
                  {person.name.slice(0, 1)}
                </span>
                <div>
                  <strong>{person.name}</strong>
                  {person.reports.length > 1 && <small>Sent {person.reports.length} reports</small>}
                  {person.reports.map((report) => (
                    <div className="reporter-report" key={report.id}>
                      <p>
                        <b>{report.category}</b> <time>{ageLabel(ws.now, report.createdAt)}</time>
                      </p>
                      <p>{report.description}</p>
                      {report.photo && (
                        <img src={report.photo} alt={`Photo from ${person.name} of the reported problem`} />
                      )}
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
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
      {action && <CaseActionDialog action={action} entry={entry} onClose={() => setAction(null)} />}
    </div>
  )
}

export function OperatorMaintenance() {
  const { caseId } = useParams()
  const { ws, ownerId, cases, machines } = useOperator()
  const [create, setCreate] = useState(false)
  const entry = caseId ? ws.cases[caseId] : undefined
  if (caseId)
    return entry && ws.shops[entry.shopId]?.ownerId === ownerId ? (
      <CaseDetails key={entry.id} entry={entry} />
    ) : (
      <OperatorEmpty back="/operator/maintenance" title="Maintenance case unavailable" />
    )

  return (
    <div className="stack op-page">
      <PageHeader
        title="Reports and repairs"
        description="Customer reports and repair jobs at your shops."
        actions={
          <Button onClick={() => setCreate(true)} disabled={!machines.length}>
            <Wrench size={17} />
            Create request
          </Button>
        }
      />
      <Panel className="op-panel">
        <SectionHeading title="Needs attention" description="Most reported first" />
        <AttentionChart ws={ws} cases={cases} />
      </Panel>
      <ReportList />
      {create && <CreateCaseDialog machines={machines} onClose={() => setCreate(false)} />}
    </div>
  )
}
