import { useState, type FormEvent } from 'react'
import { AlertTriangle, Check, ClipboardCheck, Plus } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { openCasesAbout } from '../../domain/maintenance'
import { reportersOf, reportsOf } from '../../domain/reporters'
import { issuesFor } from '../../domain/issues'
import { ageLabel, fmtDate, fmtTime, machineState, subjectLabel } from '../../domain/selectors'
import type { Machine, MaintenanceCase, Priority } from '../../domain/types'
import { Select } from '../../Select'
import { ActionLink, Button, Dialog, Field, MachineBadge, PageHeader, Panel, SectionHeading } from '../../ui'
import { useGoBack } from '../../visits'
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

const reportsText = (count: number) => `${count} ${count === 1 ? 'report' : 'reports'}`
const closeLabel = (count: number) => (count > 1 ? `Close ${count} reports` : 'Close report')

const sourceNames: Record<MaintenanceCase['source'], string> = {
  Customer: 'Customer',
  Operator: 'Staff',
  Telemetry: 'The machine',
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
    flash('Problem added.')
    onClose()
    if (result.id) navigate(caseHref(result.id))
  }
  return (
    <Dialog
      title="Add a problem"
      description="For something you or your staff noticed."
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
            Add problem
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Asks before closing, because it clears every open report about the machine or place. */
function CloseDialog({ entry, onClose }: { entry: MaintenanceCase; onClose: () => void }) {
  const { ws, dispatch, flash } = useOperator()
  const goBack = useGoBack(branchHref('maintenance', entry.shopId))
  const [error, setError] = useState('')
  const subject = subjectLabel(ws, entry)
  const open = openCasesAbout(ws, entry).map((item) => ({ item, reports: reportsOf(ws, item).length }))
  const total = open.reduce((sum, { reports }) => sum + reports, 0)
  function close() {
    const result = dispatch({ type: 'close-reports', caseId: entry.id })
    if (!result.ok) return setError(result.error)
    flash(`${subject}: ${total > 1 ? `${reportsText(total)} closed` : 'report closed'}`)
    goBack()
  }
  return (
    <Dialog
      title={`${closeLabel(total)} for ${subject}?`}
      description={`Do this once the problem is fixed.${total ? ' Everyone who reported it will be told.' : ''}${
        entry.machineId ? ' Customers can use the machine again.' : ''
      }`}
      onClose={onClose}
    >
      <ul className="closing-list">
        {open.map(({ item, reports }) => (
          <li key={item.id}>
            <strong>{item.category}</strong>
            <span>{reports ? reportsText(reports) : sourceNames[item.source]}</span>
          </li>
        ))}
      </ul>
      <InlineError error={error} />
      <div className="op-form-actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={close}>
          {closeLabel(total)}
        </Button>
      </div>
    </Dialog>
  )
}

function OutOfServiceDialog({ entry, onClose }: { entry: MaintenanceCase; onClose: () => void }) {
  const { ws, dispatch, flash } = useOperator()
  const [error, setError] = useState('')
  const subject = subjectLabel(ws, entry)
  function submit() {
    const result = dispatch({ type: 'take-out-of-service', caseId: entry.id })
    if (!result.ok) return setError(result.error)
    flash(`${subject} is out of service`)
    onClose()
  }
  return (
    <Dialog
      title={`Take ${subject} out of service?`}
      description="Customers will see that they can’t use it until you close the report."
      onClose={onClose}
    >
      <InlineError error={error} />
      <div className="op-form-actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" onClick={submit}>
          Take out of service
        </Button>
      </div>
    </Dialog>
  )
}

function CaseDetails({ entry }: { entry: MaintenanceCase }) {
  const { ws } = useOperator()
  const [action, setAction] = useState<'close' | 'out-of-service' | null>(null)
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
  const open = openCasesAbout(ws, entry)
  const total = open.reduce((sum, item) => sum + reportsOf(ws, item).length, 0)
  const out = machine && machineState(ws, machine) === 'out-of-service'

  return (
    <div className="stack op-page">
      <PageHeader
        title={subjectLabel(ws, entry)}
        description={`${entry.category} · ${shop.name}`}
        eyebrow={`Case ${entry.id}`}
        back={{ to: branchHref('maintenance', shop.id), label: 'Reports' }}
        actions={
          <div className="row wrap">
            {activeCase(entry) && entry.priority !== 'normal' && <PriorityBadge priority={entry.priority} />}
            <CaseBadge status={entry.status} />
          </div>
        }
      />
      {activeCase(entry) && out && (
        <div className="op-notice op-notice-warning">
          <AlertTriangle size={19} />
          <div>
            <strong>Out of service</strong>
            <p>Customers can use {machine.label} again when you close the report.</p>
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
              {entry.closedAt !== undefined && (
                <div>
                  <dt>Closed</dt>
                  <dd>
                    {fmtDate(entry.closedAt)} · {fmtTime(entry.closedAt)}
                  </dd>
                </div>
              )}
            </dl>
          </Panel>
        </div>
        <div className="stack">
          {activeCase(entry) && (
            <Panel className="op-panel">
              <SectionHeading title="Is it fixed?" />
              <div className="op-action-stack">
                <Button variant="primary" onClick={() => setAction('close')}>
                  <Check size={17} aria-hidden="true" />
                  {closeLabel(total)}
                </Button>
                {machine && (
                  <ActionLink to={`/operator/checks/new?branch=${encodeURIComponent(shop.id)}`} variant="secondary">
                    <ClipboardCheck size={16} aria-hidden="true" />
                    Check it at the shop
                  </ActionLink>
                )}
                {machine && !out && (
                  <Button variant="secondary" onClick={() => setAction('out-of-service')}>
                    <AlertTriangle size={16} aria-hidden="true" />
                    Take out of service
                  </Button>
                )}
              </div>
            </Panel>
          )}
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
        <SectionHeading title="History" />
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
      {action === 'close' && <CloseDialog entry={entry} onClose={() => setAction(null)} />}
      {action === 'out-of-service' && <OutOfServiceDialog entry={entry} onClose={() => setAction(null)} />}
    </div>
  )
}

export function OperatorMaintenance() {
  const { caseId } = useParams()
  const { ws, allBranches, oneShop, cases, machines } = useOperator()
  const [create, setCreate] = useState(false)
  const entry = caseId ? ws.cases[caseId] : undefined
  if (caseId)
    return entry && allBranches.some((shop) => shop.id === entry.shopId) ? (
      <CaseDetails key={entry.id} entry={entry} />
    ) : (
      <OperatorEmpty back="/operator/maintenance" title="Report unavailable" />
    )

  return (
    <div className="stack op-page">
      <PageHeader
        title="Reports"
        description={`Problems at your ${oneShop ? 'shop' : 'shops'}. Close a report once it’s fixed.`}
        actions={
          <Button onClick={() => setCreate(true)} disabled={!machines.length}>
            <Plus size={17} />
            Add a problem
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
