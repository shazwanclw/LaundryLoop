import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CalendarCheck, Check, ChevronRight, CircleAlert, ClipboardCheck, TriangleAlert } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  CHECK_DAYS,
  checkDate,
  checkedWhen,
  checksAt,
  checkStatus,
  dayOf,
  openCasesOn,
  type CheckState,
} from '../../domain/checks'
import { reportersOf } from '../../domain/reporters'
import { issuesFor } from '../../domain/issues'
import { fmtTime, shopMachines } from '../../domain/selectors'
import type { Machine, MachineCheck, Shop, Workspace } from '../../domain/types'
import { Select } from '../../Select'
import { shopPhoto } from '../../shopPhoto'
import { ActionLink, Badge, Button, Field, PageHeader, Panel, SectionHeading } from '../../ui'
import { useKept } from '../../visits'
import { peopleText } from './reports'
import { caseHref, OperatorEmpty, useOperator } from './shared'

const CHECKS = '/operator/checks'
const newCheckHref = (shopId: string) => `${CHECKS}/new?branch=${encodeURIComponent(shopId)}`

const checkBadges: Record<CheckState, { tone: 'green' | 'neutral' | 'amber'; label: string }> = {
  today: { tone: 'green', label: 'Checked today' },
  recent: { tone: 'neutral', label: 'Up to date' },
  due: { tone: 'amber', label: 'Check overdue' },
  never: { tone: 'amber', label: 'Never checked' },
}

const problemsIn = (check: MachineCheck) => check.results.filter((result) => !result.ok).length

function resultText(check: MachineCheck) {
  const problems = problemsIn(check)
  const working = check.results.length - problems
  return problems ? `${working} working, ${problems} with a problem` : `All ${working} working`
}

/** Shops that need a visit first: overdue or never checked, then the longest ago. */
const mostOverdue = (ws: Workspace, shops: Shop[]) =>
  [...shops].sort((a, b) => checkStatus(ws, b.id).days - checkStatus(ws, a.id).days || a.name.localeCompare(b.name))

/** Each shop with its last check, and a way to start the next one. */
export function CheckList({ ws, shops, limit }: { ws: Workspace; shops: Shop[]; limit?: number }) {
  return (
    <ul className="check-shops">
      {mostOverdue(ws, shops)
        .slice(0, limit)
        .map((shop) => {
          const { state, last } = checkStatus(ws, shop.id)
          return (
            <li key={shop.id}>
              <img src={shopPhoto(ws, shop.id)} width={56} height={56} alt="" loading="lazy" />
              <p>
                <strong>{shop.name}</strong>
                <span>{last ? `Last check ${checkedWhen(ws.now, last.date)}` : 'No check yet'}</span>
                <Badge tone={checkBadges[state].tone}>{checkBadges[state].label}</Badge>
              </p>
              <ActionLink
                to={newCheckHref(shop.id)}
                variant={state === 'due' || state === 'never' ? 'primary' : 'secondary'}
              >
                Check<span className="sr-only"> {shop.name}</span>
              </ActionLink>
            </li>
          )
        })}
    </ul>
  )
}

export function OperatorChecks() {
  const { ws, branches, oneShop } = useOperator()
  const [all, setAll] = useKept('all', false)
  const past = branches
    .flatMap((shop) => checksAt(ws, shop.id))
    .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
  return (
    <div className="stack op-page">
      <PageHeader
        title="Machine check"
        description={`Try every machine at the shop and mark how it is. Check ${oneShop ? 'your' : 'each'} shop every ${CHECK_DAYS} days.`}
      />
      <Panel className="op-panel">
        <SectionHeading title={oneShop ? 'Your shop' : 'Your shops'} />
        <CheckList ws={ws} shops={branches} />
      </Panel>
      <Panel className="op-panel">
        <SectionHeading title="Past checks" />
        {past.length ? (
          <>
            <ul className="check-history">
              {(all ? past : past.slice(0, 5)).map((check) => (
                <li key={check.id}>
                  <Link to={`${CHECKS}/${check.id}`}>
                    <span data-problem={problemsIn(check) > 0 || undefined} aria-hidden="true">
                      {problemsIn(check) ? <TriangleAlert size={19} /> : <Check size={20} strokeWidth={2.4} />}
                    </span>
                    <span>
                      {oneShop ? (
                        <strong>{resultText(check)}</strong>
                      ) : (
                        <>
                          <strong>{ws.shops[check.shopId].name}</strong>
                          <span>{resultText(check)}</span>
                        </>
                      )}
                      <small>
                        {checkDate(check)}, by {check.by}
                      </small>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            {past.length > 5 && !all && (
              <Button variant="ghost" onClick={() => setAll(true)}>
                Show all {past.length} checks
              </Button>
            )}
          </>
        ) : (
          <p className="op-panel-empty">Checks you submit are kept here.</p>
        )}
      </Panel>
    </div>
  )
}

interface Answer {
  ok?: boolean
  category: string
  note: string
  usable: boolean
  closeReports: boolean
}
const blank: Answer = { category: '', note: '', usable: false, closeReports: true }

/** What the owner has to know before trying a machine: what customers and staff already reported. */
function reportedProblems(ws: Workspace, machine: Machine) {
  return openCasesOn(ws, machine.id).map((item) => ({ item, people: reportersOf(ws, item).length }))
}

function MachineRow({
  ws,
  machine,
  answer,
  problem,
  onChange,
}: {
  ws: Workspace
  machine: Machine
  answer: Answer
  problem?: string
  onChange: (change: Partial<Answer>) => void
}) {
  const known = reportedProblems(ws, machine)
  const name = `check-${machine.id}`
  return (
    <li className="check-machine" data-answer={answer.ok === undefined ? undefined : answer.ok ? 'ok' : 'problem'} data-missing={problem ? '' : undefined}>
      <fieldset>
        <legend>
          <strong>{machine.label}</strong> <span>{machine.capacityKg} kg</span>
        </legend>
        {known.map(({ item, people }) => (
          <p className="check-known" key={item.id}>
            <CircleAlert size={16} aria-hidden="true" />
            <span>
              {item.category},{' '}
              {people ? `reported by ${peopleText(people)}` : item.source === 'Telemetry' ? 'reported by the machine' : 'added by staff'}
            </span>
          </p>
        ))}
        <div className="check-answers">
          <label>
            <input type="radio" name={name} checked={answer.ok === true} onChange={() => onChange({ ok: true })} />
            <span>
              <Check size={18} strokeWidth={2.5} aria-hidden="true" /> Working
            </span>
          </label>
          <label>
            <input
              type="radio"
              name={name}
              checked={answer.ok === false}
              onChange={() => onChange({ ok: false, category: answer.category || known[0]?.item.category || '' })}
            />
            <span>
              <TriangleAlert size={17} aria-hidden="true" /> Problem
            </span>
          </label>
        </div>
      </fieldset>
      {answer.ok === true && known.length > 0 && (
        <label className="check-toggle">
          <input
            type="checkbox"
            checked={answer.closeReports}
            onChange={(event) => onChange({ closeReports: event.target.checked })}
          />
          <span>
            It works, so close {known.length === 1 ? 'this report' : `these ${known.length} reports`}
            {known.some(({ people }) => people) && ` and tell the people who sent ${known.length === 1 ? 'it' : 'them'}`}
          </span>
        </label>
      )}
      {answer.ok === false && (
        <div className="check-problem">
          <Field label="What is wrong?">
            <Select value={answer.category} onChange={(event) => onChange({ category: event.target.value })}>
              <option value="" hidden>
                Select an issue
              </option>
              {[...new Set([...known.map(({ item }) => item.category), ...issuesFor([machine.type])])].map((label) => (
                <option key={label}>{label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Note">
            <textarea
              rows={2}
              maxLength={600}
              placeholder="What you saw and what happens next"
              value={answer.note}
              onChange={(event) => onChange({ note: event.target.value })}
            />
          </Field>
          <label className="check-toggle">
            <input
              type="checkbox"
              checked={!answer.usable}
              onChange={(event) => onChange({ usable: !event.target.checked })}
            />
            <span>Take it out of service until it is fixed</span>
          </label>
        </div>
      )}
      {problem && (
        <small className="field-problem" role="alert">
          <CircleAlert size={15} aria-hidden="true" /> {problem}
        </small>
      )}
    </li>
  )
}

function CheckForm({ shop }: { shop: Shop }) {
  const { ws, dispatch, flash } = useOperator()
  const navigate = useNavigate()
  const machines = shopMachines(ws, shop.id)
  const today = dayOf(ws.now)
  const [date, setDate] = useKept('date', today)
  const [by, setBy] = useKept('by', checksAt(ws, shop.id)[0]?.by ?? '')
  const [answers, setAnswers] = useKept<Record<string, Answer>>('answers', {})
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const done = machines.filter((machine) => answers[machine.id]?.ok !== undefined).length

  function change(id: string, next: Partial<Answer>) {
    setAnswers((current) => ({ ...current, [id]: { ...(current[id] ?? blank), ...next } }))
    setProblems((current) => ({ ...current, [id]: '' }))
    setError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missing: Record<string, string> = {}
    if (by.trim().length < 2) missing.by = 'Enter who did the check.'
    for (const machine of machines) {
      const answer = answers[machine.id]
      if (answer?.ok === undefined) missing[machine.id] = 'Try this machine, then mark it.'
      else if (!answer.ok && !answer.category) missing[machine.id] = 'Choose what is wrong.'
      else if (!answer.ok && answer.note.trim().length < 4) missing[machine.id] = 'Add a short note.'
    }
    setProblems(missing)
    if (Object.keys(missing).length) {
      const left = machines.length - done
      setError(left ? `${left} ${left === 1 ? 'machine is' : 'machines are'} not marked yet.` : 'Some details are missing.')
      requestAnimationFrame(() =>
        form.current?.querySelector('[data-problem], [data-missing]')?.scrollIntoView({ block: 'center' }),
      )
      return
    }
    const result = dispatch({
      type: 'submit-check',
      shopId: shop.id,
      date,
      by,
      results: machines.map((machine) => ({ machineId: machine.id, ...answers[machine.id], ok: answers[machine.id].ok! })),
    })
    if (!result.ok) return setError(result.error)
    flash('Machine check submitted')
    navigate(`${CHECKS}/${result.id}`, { replace: true, state: { submitted: true } })
  }

  return (
    <div className="stack op-page check-page">
      <PageHeader
        title="New machine check"
        description={shop.name}
        back={{ to: CHECKS, label: 'Machine check' }}
      />
      <form className="stack" noValidate ref={form} onSubmit={submit}>
        <Panel className="op-panel">
          <div className="check-visit">
            <Field label="Date of visit">
              <input
                type="date"
                value={date}
                max={today}
                min={dayOf(ws.now - CHECK_DAYS * 86_400_000)}
                onChange={(event) => setDate(event.target.value || today)}
              />
            </Field>
            <Field label="Checked by" problem={problems.by}>
              <input
                value={by}
                maxLength={60}
                autoComplete="name"
                placeholder="Your name"
                onChange={(event) => {
                  setBy(event.target.value)
                  setProblems((current) => ({ ...current, by: '' }))
                }}
              />
            </Field>
          </div>
        </Panel>
        {(['washer', 'dryer'] as const).map((type) => {
          const group = machines.filter((machine) => machine.type === type)
          return (
            group.length > 0 && (
              <Panel className="op-panel" key={type}>
                <SectionHeading title={type === 'washer' ? 'Washers' : 'Dryers'} />
                <ul className="check-machines">
                  {group.map((machine) => (
                    <MachineRow
                      key={machine.id}
                      ws={ws}
                      machine={machine}
                      answer={answers[machine.id] ?? blank}
                      problem={problems[machine.id]}
                      onChange={(next) => change(machine.id, next)}
                    />
                  ))}
                </ul>
              </Panel>
            )
          )
        })}
        <div className="check-submit">
          <p>
            <strong role="status">
              {done} of {machines.length} marked
            </strong>
            {error ? <span role="alert">{error}</span> : <span>Customers see the result when you submit.</span>}
          </p>
          <i aria-hidden="true">
            <b style={{ width: `${(done / machines.length) * 100}%` }} />
          </i>
          <Button type="submit" variant="primary">
            Submit check
          </Button>
        </div>
      </form>
    </div>
  )
}

export function OperatorNewCheck() {
  const [params] = useSearchParams()
  const { allBranches } = useOperator()
  const shop = allBranches.find((item) => item.id === params.get('branch'))
  return shop ? (
    <CheckForm key={shop.id} shop={shop} />
  ) : (
    <OperatorEmpty back={CHECKS} title="Choose a shop to check" />
  )
}

export function OperatorCheckDetail() {
  const { checkId = '' } = useParams()
  const { ws, allBranches } = useOperator()
  const check = ws.checks[checkId] as MachineCheck | undefined
  const shop = allBranches.find((item) => item.id === check?.shopId)
  if (!check || !shop) return <OperatorEmpty back={CHECKS} title="Machine check unavailable" />
  const problems = check.results.filter((result) => !result.ok)
  const working = check.results.filter((result) => result.ok)
  const closed = working.flatMap((result) => result.closedCases ?? [])
  const isLatest = checkStatus(ws, shop.id).last?.id === check.id
  return (
    <div className="stack op-page check-page">
      <PageHeader
        title={shop.name}
        eyebrow="Machine check"
        description={`${checkDate(check)}, by ${check.by}. Submitted at ${fmtTime(check.at)}.`}
        back={{ to: CHECKS, label: 'Machine check' }}
      />
      {isLatest && (
        <p className="check-public">
          <CalendarCheck size={20} aria-hidden="true" />
          <span>
            Customers now see <strong>“Machines checked by the shop {checkedWhen(ws.now, check.date)}”</strong>.{' '}
            <Link to={`/customer/laundromats/${shop.id}`}>See the shop page</Link>
          </span>
        </p>
      )}
      <div className="check-totals">
        <p data-tone="ok">
          <strong>{working.length}</strong> working
        </p>
        <p data-tone={problems.length ? 'problem' : undefined}>
          <strong>{problems.length}</strong> with a problem
        </p>
        <p>
          <strong>{closed.length}</strong> {closed.length === 1 ? 'report' : 'reports'} closed
        </p>
      </div>
      {problems.length > 0 && (
        <Panel className="op-panel">
          <SectionHeading title="Problems found" />
          <ul className="op-list">
            {problems.map((result) => (
              <li key={result.machineId}>
                <Link className="op-list-link" to={result.caseId ? caseHref(result.caseId) : CHECKS}>
                  <strong>
                    {ws.machines[result.machineId]?.label}: {result.category}
                  </strong>
                  <span>{result.note}</span>
                </Link>
                <ChevronRight size={18} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel className="op-panel">
        <SectionHeading title="Working" />
        <ul className="check-working">
          {working.map((result) => (
            <li key={result.machineId}>
              <Check size={16} strokeWidth={2.6} aria-hidden="true" />
              {ws.machines[result.machineId]?.label}
              {(result.closedCases?.length ?? 0) > 0 && (
                <Link className="op-text-link" to={caseHref(result.closedCases![0])}>
                  report closed
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <ActionLink to={CHECKS} variant="secondary">
        <ClipboardCheck size={17} aria-hidden="true" />
        All machine checks
      </ActionLink>
    </div>
  )
}
