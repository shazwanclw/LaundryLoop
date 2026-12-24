import { useRef, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { caseStatusLabels, caseStatusTones, counterStateLabels } from '../../domain/selectors'
import type {
  CaseStatus,
  CounterState,
  MachineState,
  MaintenanceCase,
  Priority,
  Shop,
} from '../../domain/types'
import { businessShops, useAccount } from '../../account'
import { useWorkspace } from '../../store'
import { Select } from '../../Select'
import { ActionLink, Badge, Button, EmptyState, Field, Popup } from '../../ui'

export type Tone = 'neutral' | 'gold' | 'green' | 'amber' | 'red' | 'violet'

const counterTones: Record<CounterState, Tone> = {
  open: 'green',
  closed: 'neutral',
  paused: 'amber',
  full: 'red',
  cutoff: 'amber',
}

export const priorityNames: Record<Priority, string> = {
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}

export const priorityRank: Record<Priority, number> = { normal: 0, high: 1, urgent: 2 }

export const stateOrder: MachineState[] = [
  'available',
  'in-use',
  'cycle-finished',
  'out-of-service',
  'unknown',
]

export const activeCase = (entry: MaintenanceCase) =>
  entry.status === 'open'

export const caseHref = (id: string) => `/operator/maintenance/${id}`

export const monitorHref = (id: string) => `/operator/machines/${id}`

export const branchHref = (path: string, id: string) =>
  `/operator/${path}?branch=${encodeURIComponent(id)}`

export function useOperator() {
  const ws = useWorkspace((state) => state.ws)
  const ownerId = useWorkspace((state) => state.ownerId)
  const branchId = useWorkspace((state) => state.branchId)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const [params] = useSearchParams()
  const account = useAccount((state) => state.account)
  const allBranches = businessShops(ws, ownerId, account)
  const linkedBranch = params.get('branch')
  const selectedId = allBranches.some(shop => shop.id === linkedBranch) ? linkedBranch : branchId
  // An account with one shop always has it chosen.
  const selectedBranch = allBranches.length === 1 ? allBranches[0] : allBranches.find((shop) => shop.id === selectedId)
  const branches = selectedBranch ? [selectedBranch] : allBranches
  const branchIds = new Set(branches.map((shop) => shop.id))
  const machines = Object.values(ws.machines).filter((machine) => branchIds.has(machine.shopId))
  const cases = Object.values(ws.cases).filter((entry) => branchIds.has(entry.shopId))
  return {
    ws,
    ownerId,
    dispatch,
    flash,
    allBranches,
    /** The account is for one shop, so there is nothing to choose or compare. */
    oneShop: allBranches.length === 1,
    selectedBranch,
    branches,
    branchIds,
    machines,
    cases,
  }
}

export function useFilters() {
  const [params, setParams] = useSearchParams()
  // The address itself, so that two quick choices do not undo each other.
  const now = () => new URLSearchParams(window.location.search)
  return {
    value: (name: string, fallback = '') => params.get(name) || fallback,
    set: (name: string, value: string) => {
      const changed = now()
      if (value && value !== 'all') changed.set(name, value)
      else changed.delete(name)
      setParams(changed, { replace: true })
    },
    /** Several at once. An empty value removes that filter. */
    setAll: (values: Record<string, string>) => {
      const changed = now()
      for (const [name, value] of Object.entries(values))
        if (value) changed.set(name, value)
        else changed.delete(name)
      setParams(changed, { replace: true })
    },
    clear: () =>
      setParams(params.get('branch') ? { branch: params.get('branch')! } : {}, { replace: true }),
  }
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge tone={priority === 'urgent' ? 'red' : priority === 'high' ? 'amber' : 'neutral'}>
      {priorityNames[priority]}{priority === 'high' && ' priority'}
    </Badge>
  )
}

export function CaseBadge({ status }: { status: CaseStatus }) {
  return <Badge tone={caseStatusTones[status]}>{caseStatusLabels[status]}</Badge>
}

export function CounterBadge({ status }: { status: CounterState }) {
  return <Badge tone={counterTones[status]}>{counterStateLabels[status]}</Badge>
}

export function OperatorEmpty({
  back,
  title = 'Record unavailable',
}: {
  back: string
  title?: string
}) {
  return (
    <EmptyState
      title={title}
      description="Choose a record from your current operator workspace."
      action={<ActionLink to={back}>Back to results</ActionLink>}
    />
  )
}

export function InlineError({ error }: { error: string }) {
  return error ? (
    <p className="op-form-error" role="alert">
      {error}
    </p>
  ) : null
}

export function BranchLink({
  path,
  shopId,
  children,
  className,
  variant,
}: {
  path: string
  shopId: string
  children: ReactNode
  className?: string
  variant?: 'secondary' | 'ghost'
}) {
  const setBranch = useWorkspace((state) => state.setBranch)
  return (
    <Link
      to={branchHref(path, shopId)}
      className={variant ? `button button-${variant}` : className}
      onClick={() => setBranch(shopId)}
    >
      {children}
    </Link>
  )
}

export function TableSearch({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <label className="field op-search">
      <span>{label}</span>
      <span className="op-search-input">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </label>
  )
}

/** One small button for a page's filters, with how many are on. Choices apply at once. */
export function FilterButton({
  name,
  on,
  count,
  onClear,
  children,
}: {
  /** What is filtered, such as "reports". */
  name: string
  on: number
  count: number
  onClear: () => void
  children: ReactNode
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        ref={button}
        className="filter-button"
        aria-label={on ? `Filter ${name}, ${on} on` : `Filter ${name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-on={on > 0 || undefined}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={19} aria-hidden="true" />
        {on > 0 && <span aria-hidden="true">{on}</span>}
      </button>
      {open && (
        <Popup title={`Filter ${name}`} anchor={button} onClose={() => setOpen(false)}>
          {children}
          <p className="popup-count" role="status">
            {count} shown
          </p>
          <div className="popup-actions">
            <Button onClick={onClear}>Clear</Button>
            <Button variant="primary" onClick={() => setOpen(false)}>
              OK
            </Button>
          </div>
        </Popup>
      )}
    </>
  )
}

export function StaffedBranchPicker({
  shops,
  selected,
  label = 'Staffed branch',
}: {
  shops: Shop[]
  selected?: Shop
  label?: string
}) {
  const setBranch = useWorkspace((state) => state.setBranch)
  if (shops.length < 2 && selected) return null
  return (
    <Field label={label} className="op-branch-picker">
      <Select value={selected?.id ?? ''} onChange={(event) => setBranch(event.target.value)}>
        {!selected && <option value="">Choose a branch</option>}
        {shops.map((shop) => (
          <option value={shop.id} key={shop.id}>
            {shop.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}
