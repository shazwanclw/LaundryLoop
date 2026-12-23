import { ArrowLeft, Check, CircleAlert, CircleCheck, Clock3, HelpCircle, Inbox, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { machineStateLabels } from './domain/selectors'
import type { MachineState } from './domain/types'

type Tone = 'neutral' | 'gold' | 'green' | 'amber' | 'red' | 'violet'
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

export const compactNavigation = '(max-width: 1023px), (max-width: 1100px) and (orientation: portrait)'

/** Phones get their own layout. Keep this in step with the breakpoint in mobile.css. */
export const phoneLayout = '(max-width: 700px)'

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    function update() { setMatches(media.matches) }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`button button-${variant} ${className}`} {...props} />
}

export function ActionLink({
  to,
  children,
  variant = 'secondary',
  className = '',
}: {
  to: string
  children: ReactNode
  variant?: Variant
  className?: string
}) {
  return (
    <Link to={to} className={`button button-${variant} ${className}`}>
      {children}
    </Link>
  )
}

export function BrowseSearch({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(value)
  const timer = useRef<number | undefined>(undefined)
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    if (timer.current === undefined) setDraft(value)
  }, [value])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function editSearch(next: string) {
    setDraft(next)
    window.clearTimeout(timer.current)
    if (!next) {
      timer.current = undefined
      change.current('')
      return
    }
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      change.current(next)
    }, 180)
  }
  return (
    <div className="browse-search" role="search" aria-label={label}>
      <Search size={18} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => editSearch(event.target.value)}
      />
      {draft && (
        <Button variant="ghost" aria-label="Clear search" onClick={() => {
          editSearch('')
          input.current?.focus()
        }}>
          <X size={17} aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  back,
}: {
  title: string
  description?: string
  eyebrow?: string
  actions?: ReactNode
  back?: { to: string; label: string }
}) {
  return (
    <header className="page-heading">
      <div>
        {back && (
          <Link className="back-link" to={back.to}>
            <ArrowLeft size={16} aria-hidden="true" />
            {back.label}
          </Link>
        )}
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="row wrap page-actions">{actions}</div>}
    </header>
  )
}

export function Panel({
  children,
  className = '',
  id,
}: {
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section className={`panel ${className}`} id={id}>
      {children}
    </section>
  )
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <header className="section-heading">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="section-action">{action}</div>}
    </header>
  )
}

export function ScrollRegion({ label, children, className = '' }: {
  label: string
  children: ReactNode
  className?: string
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const hintId = useId()

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const measure = () => setOverflow(element.scrollWidth > element.clientWidth + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    measure()
    return () => observer.disconnect()
  }, [])

  return (
    <div className="scroll-region">
      {overflow && <p className="scroll-hint" id={hintId}>Scroll sideways to see more.</p>}
      <div
        className={`table-wrap ${className}`}
        ref={viewport}
        role={overflow ? 'region' : undefined}
        aria-label={overflow ? label : undefined}
        aria-describedby={overflow ? hintId : undefined}
        tabIndex={overflow ? 0 : undefined}
      >
        {children}
      </div>
    </div>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode
  tone?: Tone
  className?: string
}) {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>
}

const machineBadges = {
  available: { tone: 'green', icon: CircleCheck },
  'in-use': { tone: 'gold', icon: Clock3 },
  'cycle-finished': { tone: 'amber', icon: Check },
  'out-of-service': { tone: 'red', icon: CircleAlert },
  unknown: { tone: 'neutral', icon: HelpCircle },
} as const

export function MachineBadge({ state }: { state: MachineState }) {
  const { tone, icon: Icon } = machineBadges[state]
  return (
    <Badge tone={tone}>
      <Icon size={14} aria-hidden="true" />
      {machineStateLabels[state]}
    </Badge>
  )
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string
  description?: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">
        {icon ?? <Inbox size={26} />}
      </span>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function Field({
  label,
  children,
  hint,
  className = '',
}: {
  label: string
  children: ReactNode
  hint?: string
  className?: string
}) {
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Dialog({
  title,
  description,
  children,
  onClose,
  className = '',
}: {
  title: string
  description?: string
  children: ReactNode
  onClose: () => void
  className?: string
}) {
  const element = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = element.current
    const oldFocus = document.activeElement
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      dialog?.close()
      if (oldFocus instanceof HTMLElement && oldFocus.isConnected) oldFocus.focus()
    }
  }, [])

  return (
    <dialog
      className={`dialog ${className}`}
      ref={element}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="dialog-content">
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={21} />
          </Button>
        </div>
        {description && (
          <p id={descriptionId} className="dialog-description">
            {description}
          </p>
        )}
        {children}
      </div>
    </dialog>
  )
}

/** Filter options: an inline block on larger screens and a bottom sheet on phones. */
export function FilterOptions({
  id,
  open,
  onClose,
  action,
  children,
}: {
  id: string
  open: boolean
  onClose: () => void
  action: string
  children: ReactNode
}) {
  const phone = useMediaQuery(phoneLayout)
  if (!phone)
    return (
      <div id={id} className="browse-filter-options" hidden={!open}>
        {children}
      </div>
    )
  if (!open) return null
  return (
    <Dialog title="Filters" className="sheet" onClose={onClose}>
      <div id={id} className="browse-filter-options">
        {children}
      </div>
      <div className="sheet-action">
        <Button variant="primary" onClick={onClose}>
          {action}
        </Button>
      </div>
    </Dialog>
  )
}
