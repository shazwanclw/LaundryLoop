import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Camera, Check, ChevronRight, CircleAlert, Pencil, Plus, Search, Store, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { customerActivity } from '../domain/activity'
import { issueKind, issuesFor, placesAt, reportPlaces } from '../domain/issues'
import { MAX_REPORTED } from '../domain/maintenance'
import { machineHref, shopHref, shopMachines, subjectLabel } from '../domain/selectors'
import type { PlaceId, Shop } from '../domain/types'
import { makePhotoPreview } from '../reportPhoto'
import { Select } from '../Select'
import { shopPhoto } from '../shopPhoto'
import { useWorkspace } from '../store'
import { Button, Dialog, Field, PageHeader, Panel } from '../ui'
import { BackLink, useKept } from '../visits'
import './activity.css'
import './report.css'

const REPORTS = '/customer/reports'
/** The choice in the machine list for a problem that is not about a machine. */
const NOT_A_MACHINE = 'place'

/** A searchable list of every shop, nearest first. */
function ShopPicker({
  current,
  onPick,
  onClose,
}: {
  current: string
  onPick: (shopId: string) => void
  onClose: () => void
}) {
  const ws = useWorkspace((state) => state.ws)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const shops = Object.values(ws.shops)
    .filter((shop) => `${shop.name} ${shop.location}`.toLowerCase().includes(query))
    .sort((a, b) => a.distanceKm - b.distanceKm)
  return (
    <Dialog title="Choose a shop" className="shop-picker" onClose={onClose}>
      <label className="shop-picker-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search shops"
          placeholder="Shop name or area"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {shops.length ? (
        <ul>
          {shops.map((shop) => (
            <li key={shop.id}>
              <button type="button" aria-current={shop.id === current || undefined} onClick={() => onPick(shop.id)}>
                <img src={shopPhoto(ws, shop.id)} width={48} height={48} alt="" loading="lazy" />
                <span>
                  <strong>{shop.name}</strong>
                  <small>
                    {shop.area} · {shop.distanceKm.toFixed(1)} km away
                  </small>
                </span>
                {shop.id === current && <Check size={20} strokeWidth={2.5} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="shop-picker-empty" role="status">
          No shop matches “{search.trim()}”. Try the area instead.
        </p>
      )}
    </Dialog>
  )
}

function ShopChoice({ shop, problem, onChange }: { shop?: Shop; problem?: string; onChange: () => void }) {
  const ws = useWorkspace((state) => state.ws)
  if (!shop)
    return (
      <div className="report-shop-empty" data-problem={problem ? '' : undefined}>
        <button type="button" onClick={onChange}>
          <Store size={21} aria-hidden="true" />
          <span>Choose the shop</span>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
        {problem && (
          <small className="field-problem" role="alert">
            <CircleAlert size={15} aria-hidden="true" /> {problem}
          </small>
        )}
      </div>
    )
  return (
    <div className="report-shop">
      <img src={shopPhoto(ws, shop.id)} width={64} height={64} alt="" />
      <p>
        <small>Reporting to</small>
        <strong>{shop.name}</strong>
        <span>{shop.location}</span>
      </p>
      <button type="button" className="icon-button" aria-label="Change shop" title="Change shop" onClick={onChange}>
        <Pencil size={18} aria-hidden="true" />
      </button>
    </div>
  )
}

type Part = 'shop' | 'machine' | 'place' | 'category' | 'description'

export function NewReport() {
  const [params] = useSearchParams()
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const navigate = useNavigate()
  const initialMachine = ws.machines[params.get('machine') ?? params.get('machineId') ?? '']
  const initialShop = ws.shops[params.get('shop') ?? params.get('shopId') ?? initialMachine?.shopId ?? '']
  const [shopId, setShopId] = useKept('shop', initialShop?.id ?? '')
  // One entry for each machine picker on screen. An empty one still has to be chosen.
  const [chosen, setChosen] = useKept<string[]>('machines', [
    initialMachine && initialMachine.shopId === initialShop?.id ? initialMachine.id : '',
  ])
  const [place, setPlace] = useKept<PlaceId | ''>('place', '')
  const [category, setCategory] = useKept('category', '')
  const [description, setDescription] = useKept('description', '')
  const [photo, setPhoto] = useState<string>()
  const [photoError, setPhotoError] = useState('')
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const [choosingShop, setChoosingShop] = useState(false)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState<Partial<Record<Part, string>>>({})
  const form = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const reviewTitle = useRef<HTMLHeadingElement>(null)
  const photoVersion = useRef(0)
  const submitLock = useRef(false)
  const photoId = useId()
  const shop = ws.shops[shopId]
  const notMachine = chosen[0] === NOT_A_MACHINE
  const machines = shop ? shopMachines(ws, shop.id) : []
  const picked = notMachine ? [] : chosen.map((id) => ws.machines[id]).filter(Boolean)
  const issues = notMachine
    ? place && issuesFor(place)
    : picked.length > 0 && issuesFor([...new Set(picked.map((machine) => machine.type))])
  const earlier = customerActivity(ws).openReports.find((report) =>
    notMachine
      ? report.shopId === shopId && report.place === place && place
      : picked.some((machine) => machine.id === report.machineId),
  )

  useEffect(() => {
    if (review) reviewTitle.current?.focus()
  }, [review])

  function clear(...parts: Part[]) {
    setError('')
    setMissing((current) => ({ ...current, ...Object.fromEntries(parts.map((part) => [part, undefined])) }))
  }

  function changeShop(next: string) {
    setChoosingShop(false)
    if (next === shopId) return
    setShopId(next)
    // Machines belong to a shop, so the old choice no longer means anything.
    setChosen([notMachine ? NOT_A_MACHINE : ''])
    if (place === 'counter' && !ws.shops[next].counter) setPlace('')
    clear('shop', 'machine')
  }

  function changeMachines(next: string[]) {
    setChosen(next)
    const types = next.map((id) => ws.machines[id]?.type).filter(Boolean)
    const stillFits =
      next[0] === NOT_A_MACHINE ? place && issuesFor(place) : issuesFor([...new Set(types)])
    if (category && (!stillFits || !stillFits.includes(category))) setCategory('')
    clear('machine')
  }

  async function attachPhoto(file: File | undefined) {
    if (!file) return
    const version = ++photoVersion.current
    setLoadingPhoto(true)
    setPhotoError('')
    setPhoto(undefined)
    try {
      const preview = await makePhotoPreview(file)
      if (version === photoVersion.current) setPhoto(preview)
    } catch (failure) {
      if (version === photoVersion.current) {
        setPhotoError(failure instanceof Error ? failure.message : 'Choose a different photo.')
        if (inputRef.current) inputRef.current.value = ''
      }
    } finally {
      if (version === photoVersion.current) setLoadingPhoto(false)
    }
  }

  function removePhoto() {
    photoVersion.current += 1
    setPhoto(undefined)
    setLoadingPhoto(false)
    setPhotoError('')
    if (inputRef.current) inputRef.current.value = ''
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const problems: typeof missing = {}
    if (!shop) problems.shop = 'Choose the shop.'
    if (notMachine) {
      if (!place) problems.place = 'Choose what it is about.'
    } else if (picked.length < chosen.length)
      problems.machine = picked.length ? 'Choose the other machine, or remove it.' : 'Choose the machine.'
    if (!category) problems.category = 'Choose the issue.'
    if (description.trim().length < 4) problems.description = 'Describe what happened in a few words.'
    setMissing(problems)
    if (Object.keys(problems).length) {
      setReview(false)
      requestAnimationFrame(() => {
        const first = form.current?.querySelector<HTMLElement>(
          '[data-problem] :is([role=combobox][data-empty], textarea, button:not([role=combobox]))',
        )
        first?.focus({ preventScroll: true })
        first?.scrollIntoView({ block: 'center' })
      })
      return
    }
    if (!review) {
      setReview(true)
      return
    }
    if (submitLock.current) return
    submitLock.current = true
    const result = dispatch({
      type: 'submit-report',
      shopId,
      machineIds: picked.map((machine) => machine.id),
      place: notMachine && place ? place : undefined,
      category,
      description: description.trim(),
      photo,
    })
    if (!result.ok) {
      submitLock.current = false
      setError(result.error)
      return
    }
    navigate(result.id ? `${REPORTS}/${encodeURIComponent(result.id)}` : REPORTS, {
      replace: true,
      state: { submitted: result.ids ?? [] },
    })
  }

  const hazard = category && issueKind(category) === 'danger' && (
    <p className="activity-warning" role="alert">
      <CircleAlert size={19} aria-hidden="true" /> Keep away from it and tell someone at the shop right away.
    </p>
  )

  const machinePicker = (id: string, index: number) => {
    const others = chosen.filter((other) => other !== id)
    const last = index === chosen.length - 1
    return (
      <div className="machine-choice" key={index}>
        <Select
          aria-label={index ? `Machine ${index + 1}` : 'Machine'}
          required
          value={id}
          disabled={!shop}
          onChange={(event) => {
            const { value } = event.target
            changeMachines(value === NOT_A_MACHINE ? [value] : chosen.map((other, at) => (at === index ? value : other)))
          }}
        >
          <option value="" hidden>
            {shop ? 'Select a machine' : 'Choose the shop first'}
          </option>
          {chosen.length === 1 && (
            <optgroup label="Not about a machine">
              <option value={NOT_A_MACHINE}>Something else in the shop</option>
            </optgroup>
          )}
          {(['washer', 'dryer'] as const).map((type) => (
            <optgroup key={type} label={type === 'washer' ? 'Washers' : 'Dryers'}>
              {machines
                .filter((machine) => machine.type === type && !others.includes(machine.id))
                .map((machine) => (
                  <option key={machine.id} value={machine.id}>
                    {machine.label} · {machine.capacityKg} kg
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
        {chosen.length > 1 && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove ${ws.machines[id]?.label ?? 'this machine'}`}
            onClick={() => changeMachines(chosen.filter((_, at) => at !== index))}
          >
            <X size={19} aria-hidden="true" />
          </button>
        )}
        {last && id && !notMachine && chosen.length < Math.min(MAX_REPORTED, machines.length) && (
          <button
            type="button"
            className="icon-button add-machine"
            aria-label="Add another machine"
            title="Add another machine"
            onClick={() => setChosen([...chosen, ''])}
          >
            <Plus size={20} aria-hidden="true" />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="activity-page report-page">
      <PageHeader
        title="Report a problem"
        description="Tell the shop what went wrong and follow it here."
        back={{ to: REPORTS, label: 'My Laundry · Reports' }}
      />
      {earlier && (
        <p className="activity-callout">
          <CircleAlert size={18} aria-hidden="true" />
          <span>
            You already reported {subjectLabel(ws, earlier)} for “{earlier.category}”.{' '}
            <Link to={`${REPORTS}/${encodeURIComponent(earlier.id)}`}>See report {earlier.id}</Link>, or continue if this
            is a different problem.
          </span>
        </p>
      )}
      <Panel className="activity-report-form-panel">
        <form className="activity-form" noValidate ref={form} onSubmit={submit}>
          {review ? (
            <>
              <h2 tabIndex={-1} ref={reviewTitle}>
                Review report
              </h2>
              {hazard}
              <div className="activity-review">
                <dl className="activity-facts">
                  <div>
                    <dt>Shop</dt>
                    <dd>{shop?.name}</dd>
                  </div>
                  <div>
                    <dt>{notMachine ? 'About' : picked.length > 1 ? 'Machines' : 'Machine'}</dt>
                    <dd>
                      {notMachine && place
                        ? reportPlaces[place].label
                        : picked.map((machine) => machine.label).join(', ')}
                    </dd>
                  </div>
                  <div>
                    <dt>Issue</dt>
                    <dd>{category}</dd>
                  </div>
                </dl>
                <p className="activity-text-wrap">{description.trim()}</p>
                {photo && <img className="activity-photo" src={photo} alt="Your photo of the problem" />}
              </div>
            </>
          ) : (
            <>
              <ShopChoice shop={shop} problem={missing.shop} onChange={() => setChoosingShop(true)} />
              <div className="field" data-problem={missing.machine ? '' : undefined}>
                <span>{chosen.length > 1 ? 'Machines with this problem' : 'Machine'}</span>
                {chosen.map(machinePicker)}
                {missing.machine && (
                  <small className="field-problem" role="alert">
                    <CircleAlert size={15} aria-hidden="true" /> {missing.machine}
                  </small>
                )}
                {picked.length === 1 && chosen.length === 1 && (
                  <small>Tap + if another machine has the same problem.</small>
                )}
              </div>
              {notMachine && shop && (
                <Field label="What is it about?" problem={missing.place}>
                  <Select
                    required
                    value={place}
                    onChange={(event) => {
                      setPlace(event.target.value as PlaceId)
                      setCategory('')
                      clear('place')
                    }}
                  >
                    <option value="" hidden>
                      Select what it is about
                    </option>
                    {placesAt(shop).map((id) => (
                      <option key={id} value={id}>
                        {reportPlaces[id].label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Issue" problem={missing.category}>
                <Select
                  required
                  value={category}
                  disabled={!issues}
                  onChange={(event) => {
                    setCategory(event.target.value)
                    clear('category')
                  }}
                >
                  <option value="" hidden>
                    {issues ? 'Select an issue' : notMachine ? 'Choose what it is about first' : 'Choose the machine first'}
                  </option>
                  {(issues || []).map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </Select>
              </Field>
              {hazard}
              <Field label="Describe what happened" problem={missing.description}>
                <textarea
                  placeholder="For example, the drum stopped after five minutes"
                  required
                  minLength={4}
                  maxLength={1000}
                  rows={4}
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value)
                    clear('description')
                  }}
                />
              </Field>
              <div className="report-photo">
                <input
                  id={photoId}
                  className="sr-only"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  ref={inputRef}
                  onChange={(event) => void attachPhoto(event.target.files?.[0])}
                />
                {photo ? (
                  <div className="report-photo-chosen">
                    <img src={photo} alt="Your photo of the problem" />
                    <label htmlFor={photoId} className="button button-secondary">
                      Change photo
                    </label>
                    <Button type="button" variant="ghost" onClick={removePhoto}>
                      Remove photo
                    </Button>
                  </div>
                ) : (
                  <label htmlFor={photoId} className="report-photo-add">
                    <Camera size={22} aria-hidden="true" />
                    <span>
                      <strong>{loadingPhoto ? 'Preparing your photo…' : 'Add a photo'}</strong>
                      <small>Optional. It helps staff find the problem faster.</small>
                    </span>
                  </label>
                )}
                {photoError && (
                  <p className="activity-error" role="alert">
                    {photoError}
                  </p>
                )}
              </div>
            </>
          )}
          {error && (
            <p className="activity-error" role="alert">
              {error}
            </p>
          )}
          <div className="activity-form-actions">
            {review ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setReview(false)
                  setError('')
                }}
              >
                Edit details
              </Button>
            ) : (
              <BackLink
                className="button button-secondary"
                to={picked[0] ? machineHref(picked[0]) : shop ? shopHref(shop.id) : REPORTS}
                label="Cancel"
              >
                {() => 'Cancel'}
              </BackLink>
            )}
            <Button type="submit" variant="primary" disabled={loadingPhoto}>
              {review ? 'Submit report' : 'Review report'}
            </Button>
          </div>
        </form>
      </Panel>
      {choosingShop && (
        <ShopPicker current={shopId} onPick={changeShop} onClose={() => setChoosingShop(false)} />
      )}
    </div>
  )
}
