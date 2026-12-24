import { useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Link } from 'react-router-dom'
import { attentionRows, reportersOf, type AttentionRow } from '../../domain/reporters'
import { issueKind, issueKinds, type IssueKind } from '../../domain/issues'
import { ageLabel, subjectLabel } from '../../domain/selectors'
import type { MaintenanceCase, Workspace } from '../../domain/types'
import { Select } from '../../Select'
import { useWorkspace } from '../../store'
import { Button, EmptyState, Field, Popup } from '../../ui'
import { activeCase, caseHref, CaseBadge, inRepair, PriorityBadge, priorityRank, TableSearch, useFilters, useOperator } from './shared'

export const peopleText = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`

const kindOrder = Object.keys(issueKinds) as IssueKind[]

/** Where a row leads: its case when there is one, or all of its cases. */
const rowHref = (row: AttentionRow) =>
  row.cases.length === 1
    ? caseHref(row.cases[0].id)
    : `/operator/maintenance?status=open&branch=${row.shopId}&about=${encodeURIComponent(row.key)}`

/** Machines and places ranked by how many different people reported them, split by problem. */
export function AttentionChart({ ws, cases, limit = 5 }: { ws: Workspace; cases: MaintenanceCase[]; limit?: number }) {
  const rows = attentionRows(ws, cases).slice(0, limit)
  if (!rows.length)
    return <p className="op-panel-empty">No open reports from customers right now.</p>
  const length = (row: AttentionRow) => row.parts.reduce((total, part) => total + part.people, 0)
  const longest = Math.max(...rows.map(length))
  const kinds = kindOrder.filter((kind) => rows.some((row) => row.parts.some((part) => part.kind === kind)))
  return (
    <figure className="attention" aria-label="Open reports by number of people">
      <ul className="attention-key" aria-hidden="true">
        {kinds.map((kind) => (
          <li key={kind}>
            <i data-kind={kind} />
            {issueKinds[kind]}
          </li>
        ))}
      </ul>
      <ol>
        {rows.map((row) => (
          <li key={row.key}>
            <Link to={rowHref(row)}>
              <span className="attention-name">
                <strong>{row.label}</strong>
                <small>{ws.shops[row.shopId].name}</small>
              </span>
              <span className="attention-people">{peopleText(row.people)}</span>
              <span className="attention-track" aria-hidden="true">
                {row.parts.map((part) => (
                  <i
                    key={part.kind}
                    data-kind={part.kind}
                    title={`${issueKinds[part.kind]}: ${peopleText(part.people)}`}
                    style={{ width: `calc(${(part.people / longest) * 100}% - 2px)` }}
                  />
                ))}
              </span>
              <span className="attention-parts">
                <span>{row.parts.map((part) => `${issueKinds[part.kind]} ${part.people}`).join(', ')}</span>
                <time>{ageLabel(ws.now, row.lastAt)}</time>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </figure>
  )
}

const stages = [
  { id: 'open', label: 'Open', has: activeCase },
  { id: 'review', label: 'To check', has: (item: MaintenanceCase) => ['pending', 'investigating'].includes(item.status) },
  { id: 'repair', label: 'In repair', has: inRepair },
  { id: 'closed', label: 'Closed', has: (item: MaintenanceCase) => !activeCase(item) },
] as const

type Sort = 'reported' | 'newest' | 'oldest' | 'priority'

const about = (item: MaintenanceCase) => item.machineId ?? `${item.shopId}:${item.place}`

/** One small button for the filters, with how many are on. */
function ReportFilter({ count }: { count: number }) {
  const { ws, allBranches, selectedBranch, cases } = useOperator()
  const setBranch = useWorkspace((state) => state.setBranch)
  const filters = useFilters()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const on = ['about', 'issue'].filter((name) => filters.value(name)).length + Number(Boolean(selectedBranch))
  const subjects = [...new Map(cases.map((item) => [about(item), item])).values()].sort((a, b) =>
    subjectLabel(ws, a).localeCompare(subjectLabel(ws, b)),
  )
  const kinds = kindOrder.filter((kind) => cases.some((item) => issueKind(item.category) === kind))
  return (
    <>
      <button
        type="button"
        ref={button}
        className="filter-button"
        aria-label={on ? `Filter reports, ${on} on` : 'Filter reports'}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-on={on > 0 || undefined}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={19} aria-hidden="true" />
        {on > 0 && <span aria-hidden="true">{on}</span>}
      </button>
      {open && (
        <Popup title="Filter reports" anchor={button} onClose={() => setOpen(false)}>
          <Field label="Shop">
            <Select
              value={selectedBranch?.id ?? ''}
              onChange={(event) => {
                setBranch(event.target.value)
                filters.setAll({ branch: event.target.value, about: '' })
              }}
            >
              <option value="">All my shops</option>
              {allBranches.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Machine or place">
            <Select value={filters.value('about')} onChange={(event) => filters.set('about', event.target.value)}>
              <option value="">All</option>
              {subjects.map((item) => (
                <option key={about(item)} value={about(item)}>
                  {subjectLabel(ws, item)}
                  {selectedBranch ? '' : ` · ${ws.shops[item.shopId].name}`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Issue">
            <Select value={filters.value('issue')} onChange={(event) => filters.set('issue', event.target.value)}>
              <option value="">All issues</option>
              {kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {issueKinds[kind]}
                </option>
              ))}
            </Select>
          </Field>
          <p className="popup-count" role="status">
            {count} shown
          </p>
          <div className="popup-actions">
            <Button
              onClick={() => {
                setBranch('')
                filters.setAll({ branch: '', about: '', issue: '' })
              }}
            >
              Clear
            </Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              OK
            </Button>
          </div>
        </Popup>
      )}
    </>
  )
}

export function ReportList() {
  const { ws, cases } = useOperator()
  const filters = useFilters()
  const stage = stages.find((item) => item.id === filters.value('status', 'open')) ?? stages[0]
  const sort = filters.value('sort', 'reported') as Sort
  const query = filters.value('q').trim().toLowerCase()
  const issue = filters.value('issue')
  const only = filters.value('about')
  const found = cases
    .filter((item) => item.status !== 'duplicate')
    .map((item) => {
      const people = reportersOf(ws, item)
      const reports = people.flatMap((person) => person.reports)
      return {
        item,
        people: people.length,
        photos: reports.filter((report) => report.photo).length,
        lastAt: Math.max(item.createdAt, ...reports.map((report) => report.createdAt)),
        text: [
          item.id,
          item.category,
          item.description,
          subjectLabel(ws, item),
          ws.shops[item.shopId].name,
          ...reports.map((report) => `${report.category} ${report.description}`),
        ]
          .join(' ')
          .toLowerCase(),
      }
    })
    .filter(
      ({ item, text }) =>
        (!only || about(item) === only) &&
        (!issue || issueKind(item.category) === issue) &&
        text.includes(query),
    )
  const shown = found
    .filter(({ item }) => stage.has(item))
    .sort(
      (a, b) =>
        (sort === 'reported'
          ? b.people - a.people
          : sort === 'priority'
            ? priorityRank[b.item.priority] - priorityRank[a.item.priority]
            : sort === 'oldest'
              ? a.lastAt - b.lastAt
              : 0) || b.lastAt - a.lastAt,
    )
  return (
    <section className="panel op-panel report-list" aria-label="All reports">
      <div className="report-tools">
        <TableSearch
          label="Search reports"
          value={filters.value('q')}
          onChange={(value) => filters.set('q', value)}
          placeholder="Machine, issue or shop"
        />
        <ReportFilter count={shown.length} />
      </div>
      <div className="report-stages" role="group" aria-label="Status">
        {stages.map(({ id, label, has }) => (
          <button type="button" key={id} aria-pressed={id === stage.id} onClick={() => filters.set('status', id)}>
            {label} <span>{found.filter(({ item }) => has(item)).length}</span>
          </button>
        ))}
      </div>
      <div className="report-count">
        <span role="status">
          {shown.length} {shown.length === 1 ? 'problem' : 'problems'}
        </span>
        <Select aria-label="Sort reports" value={sort} onChange={(event) => filters.set('sort', event.target.value)}>
          <option value="reported">Most reported</option>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="priority">Most urgent</option>
        </Select>
      </div>
      {shown.length ? (
        <ul className="problem-list">
          {shown.map(({ item, people, photos, lastAt }) => (
            <li key={item.id}>
              <Link to={caseHref(item.id)}>
                <span className="problem-title">
                  <strong>{subjectLabel(ws, item)}</strong>
                  <span>{item.category}</span>
                  <small>{ws.shops[item.shopId].name}</small>
                </span>
                <span className="problem-people" data-many={people > 1 || undefined}>
                  <b>{people || '–'}</b>
                  {people ? (people === 1 ? 'person' : 'people') : 'no reports'}
                </span>
                <span className="problem-badges">
                  <CaseBadge status={item.status} />
                  {item.priority !== 'normal' && activeCase(item) && <PriorityBadge priority={item.priority} />}
                  <small>
                    {ageLabel(ws.now, lastAt)}
                    {photos > 0 && `, ${photos} ${photos === 1 ? 'photo' : 'photos'}`}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="Nothing here"
          description="Try another status or clear the filters."
          action={<Button onClick={filters.clear}>Clear filters</Button>}
        />
      )}
    </section>
  )
}
