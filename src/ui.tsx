import { ArrowLeft, Check, CircleAlert, CircleCheck, Clock3, HelpCircle, Inbox, Search, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import { machineStateLabels } from './domain/selectors'
import type { MachineState } from './domain/types'
import { LabelId } from './Select'
import { BackLink } from './visits'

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
          <BackLink className="back-link" {...back}>
            {(name) => (
              <>
                <ArrowLeft size={16} aria-hidden="true" />
                {name}
              </>
            )}
          </BackLink>
        )}
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="row wrap page-actions">{actions}</div>}
    </header>
  )
}

const themeColor = () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')

/** The coloured top of a main page on phones. Larger screens show its contents as they are. */
export function Cover({ edge = 'sheet', children }: { edge?: 'sheet' | 'arc' | 'wave'; children: ReactNode }) {
  useEffect(() => {
    const meta = themeColor()
    const colour = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()
    meta?.setAttribute('content', colour)
    return () => meta?.setAttribute('content', '#ffffff')
  }, [])
  return (
    <div className={`cover cover-${edge}`}>
      {children}
      {edge === 'wave' && (
        <svg className="cover-edge" viewBox="0 0 390 40" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 22C46 4 104 2 168 13s132 21 222 5V40H0Z" />
        </svg>
      )}
    </div>
  )
}

/** A row of slides people swipe through, with the current slide and a way to move to another. */
export function useSlides(count: number) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  function show(next: number, behavior: ScrollBehavior = 'smooth') {
    const slides = Array.from(track.current?.children ?? []) as HTMLElement[]
    if (slides[next])
      track.current?.scrollTo({ left: slides[next].offsetLeft - slides[0].offsetLeft, behavior })
  }
  function onScroll() {
    const element = track.current
    const [first, second] = Array.from(element?.children ?? []) as HTMLElement[]
    if (!element || !first) return
    const step = second ? second.offsetLeft - first.offsetLeft : element.clientWidth
    setIndex(Math.min(count - 1, Math.max(0, Math.round(element.scrollLeft / step))))
  }
  return { track, index, show, onScroll }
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
  problem,
  className = '',
}: {
  label: string
  children: ReactNode
  hint?: string
  /** What the person still has to fix here. */
  problem?: string
  className?: string
}) {
  const labelId = useId()
  return (
    <label className={`field ${className}`} data-problem={problem ? '' : undefined}>
      <span id={labelId}>{label}</span>
      <LabelId.Provider value={labelId}>{children}</LabelId.Provider>
      {problem && (
        <small className="field-problem" role="alert">
          <CircleAlert size={15} aria-hidden="true" /> {problem}
        </small>
      )}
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
      if (oldFocus instanceof HTMLElement && oldFocus.isConnected) oldFocus.focus({ preventScroll: true })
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

/** A small panel that opens beside the button it belongs to and stays inside the screen. */
export function Popup({
  title,
  anchor,
  onClose,
  children,
}: {
  title: string
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
}) {
  const element = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = element.current
    const opener = anchor.current
    if (!dialog || !opener) return
    if (!dialog.open) dialog.showModal()
    function place() {
      if (!dialog || !opener) return
      const box = opener.getBoundingClientRect()
      const edge = 12
      const left = Math.min(box.right, window.innerWidth - edge) - dialog.offsetWidth
      const top = Math.min(box.bottom + 8, window.innerHeight - edge - dialog.offsetHeight)
      dialog.style.left = `${Math.max(edge, left)}px`
      dialog.style.top = `${Math.max(edge, top)}px`
    }
    place()
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      dialog.close()
      opener.focus({ preventScroll: true })
    }
  }, [anchor])
  return (
    <dialog
      className="popup"
      ref={element}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="popup-content">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

/** One choice from a few, as chips that show every option at once. */
export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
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
