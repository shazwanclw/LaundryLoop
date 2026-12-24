import { Check } from 'lucide-react'
import { Children, createContext, Fragment, isValidElement, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent, ComponentProps, KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** The id of the label text around a control. Field provides it. */
export const LabelId = createContext<string | undefined>(undefined)

interface Option {
  value: string
  label: string
  group?: string
}

function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : String(child)))
    .join('')
}

function readOptions(children: ReactNode, group?: string): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<ComponentProps<'option'>>(child)) return []
    if (child.type === 'optgroup') return readOptions(child.props.children, child.props.label)
    if (child.type === Fragment) return readOptions(child.props.children, group)
    if (child.props.hidden) return []
    const label = textOf(child.props.children)
    return [{ label, value: String(child.props.value ?? label), group }]
  })
}

/** The text of the hidden option, shown until something is chosen. It is never in the menu. */
function readPlaceholder(children: ReactNode) {
  const hidden = Children.toArray(children).find(
    (child) => isValidElement<ComponentProps<'option'>>(child) && child.props.hidden,
  )
  return isValidElement<ComponentProps<'option'>>(hidden) ? textOf(hidden.props.children) : undefined
}

const setNativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
const EDGE = 12
const GAP = 6

/**
 * A dropdown with its own menu, used like a native select with option and optgroup children. An
 * option marked hidden is the placeholder. The menu always
 * fits on the screen. A hidden native select keeps form values, required checks and change events.
 */
export function Select({
  children,
  className = '',
  value,
  defaultValue,
  onChange,
  disabled,
  'aria-label': ariaLabel,
  ...native
}: ComponentProps<'select'>) {
  const options = readOptions(children)
  const placeholder = readPlaceholder(children)
  const [picked, setPicked] = useState(defaultValue)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLUListElement>(null)
  const field = useRef<HTMLSelectElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const id = useId()
  const labelId = useContext(LabelId)
  const match = options.findIndex((option) => option.value === String(value ?? picked))
  const chosen = match < 0 && placeholder === undefined ? 0 : match

  useLayoutEffect(() => {
    if (!open || !button.current || !layer.current || !menu.current) return
    // The top layer keeps the menu above dialogs and outside anything that would cut it off.
    layer.current.showPopover?.()
    const box = button.current.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    const list = menu.current
    list.style.minWidth = `${Math.min(width - EDGE * 2, Math.max(box.width, 190))}px`
    list.style.maxWidth = `${width - EDGE * 2}px`
    // Opening upwards, the menu stops below the page's top bar.
    const bar = button.current.closest('dialog') ? null : document.querySelector('.topbar')
    const top = Math.max(0, bar?.getBoundingClientRect().bottom ?? 0) + EDGE
    const below = window.innerHeight - box.bottom - GAP - EDGE
    const above = box.top - GAP - top
    const up = list.offsetHeight > below && above > below
    list.style.maxHeight = `${Math.min(380, Math.max(120, up ? above : below))}px`
    const left = box.left + list.offsetWidth > width - EDGE ? box.right - list.offsetWidth : box.left
    list.style.left = `${Math.max(EDGE, Math.min(left, width - EDGE - list.offsetWidth))}px`
    list.style.top = `${up ? Math.max(top, box.top - GAP - list.offsetHeight) : box.bottom + GAP}px`
    list.dataset.side = up ? 'top' : 'bottom'
    const close = () => setOpen(false)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close)
    }
  }, [open])

  useLayoutEffect(() => {
    if (open) menu.current?.querySelectorAll('[role=option]')[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function show() {
    setActive(Math.max(0, chosen))
    setOpen(true)
    button.current?.focus({ preventScroll: true })
  }

  function choose(index: number) {
    setOpen(false)
    const next = options[index]
    if (!next || !field.current || index === chosen) return
    setNativeValue?.call(field.current, next.value)
    field.current.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function onKeyDown(event: KeyboardEvent) {
    const { key } = event
    if (event.metaKey || event.ctrlKey) return
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
      event.preventDefault()
      show()
      return
    }
    if (key.length === 1 && key !== ' ') {
      const now = Date.now()
      typed.current = { text: (now - typed.current.at > 700 ? '' : typed.current.text) + key.toLowerCase(), at: now }
      const found = options.findIndex((option) => option.label.toLowerCase().startsWith(typed.current.text))
      if (!open) show()
      if (found >= 0) setActive(found)
      return
    }
    if (!open) return
    const last = options.length - 1
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      PageDown: Math.min(last, active + 8),
      PageUp: Math.max(0, active - 8),
      Home: 0,
      End: last,
    }
    if (key in moves) setActive(moves[key])
    else if (key === 'Enter' || key === ' ') choose(active)
    else if (key === 'Escape') setOpen(false)
    else {
      if (key === 'Tab') choose(active)
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <>
      <button
        type="button"
        ref={button}
        role="combobox"
        className={`select ${className}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        aria-required={native.required || undefined}
        data-empty={chosen < 0 || undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span>{options[chosen]?.label ?? placeholder}</span>
      </button>
      <select
        {...native}
        ref={field}
        className="select-native"
        aria-hidden="true"
        tabIndex={-1}
        disabled={disabled}
        value={value}
        defaultValue={defaultValue}
        onFocus={() => button.current?.focus()}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
          setPicked(event.target.value)
          onChange?.(event)
        }}
      >
        {children}
      </select>
      {open &&
        createPortal(
          <div
            ref={layer}
            className="select-layer"
            popover="manual"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              // A tap beside the menu only closes it. It must not reach the page or the field's label.
              event.stopPropagation()
              setOpen(false)
            }}
          >
            <ul className="select-menu" ref={menu} id={id} role="listbox" aria-label={ariaLabel} aria-labelledby={ariaLabel ? undefined : labelId}>
              {options.map((option, index) => (
                <Fragment key={option.value}>
                {option.group && option.group !== options[index - 1]?.group && (
                  <li className="select-group" role="presentation">
                    {option.group}
                  </li>
                )}
                <li
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={index === chosen}
                  data-active={index === active || undefined}
                  onPointerMove={() => setActive(index)}
                  onClick={(event) => {
                    event.stopPropagation()
                    choose(index)
                  }}
                >
                  <span>{option.label}</span>
                  {index === chosen && <Check size={18} strokeWidth={2.5} aria-hidden="true" />}
                </li>
                </Fragment>
              ))}
            </ul>
          </div>,
          button.current?.closest('dialog') ?? document.body,
        )}
    </>
  )
}
