import { useState, type FormEvent } from 'react'
import { Store } from 'lucide-react'
import { fmtDate, fmtTime } from '../../domain/selectors'
import type { Counter, DayHours, Shop, WeeklyHours } from '../../domain/types'
import { ActionLink, Button, EmptyState, Field, PageHeader, Panel, SectionHeading } from '../../ui'
import { branchHref, useOperator, InlineError, StaffedBranchPicker } from './shared'
import { QueueEmpty } from './queue'

const weekdays = [
  { day: 1, name: 'Monday' },
  { day: 2, name: 'Tuesday' },
  { day: 3, name: 'Wednesday' },
  { day: 4, name: 'Thursday' },
  { day: 5, name: 'Friday' },
  { day: 6, name: 'Saturday' },
  { day: 0, name: 'Sunday' },
]

function HoursEditor({
  hours,
  setHours,
  kind,
}: {
  hours: WeeklyHours
  setHours: (hours: WeeklyHours) => void
  kind: 'counter' | 'self-service'
}) {
  function update(day: number, value?: DayHours) {
    const changed = { ...hours }
    if (value) changed[day] = value
    else delete changed[day]
    setHours(changed)
  }
  return (
    <fieldset className="op-hours-editor">
      <legend>Weekly schedule</legend>
      {weekdays.map(({ day, name }) => {
        const value = hours[day]
        const allDay = value?.open === '00:00' && value.close === '24:00'
        return (
          <div className="op-day-row" key={day}>
            <label className="op-day-check">
              <input
                type="checkbox"
                checked={!!value}
                aria-label={`${name} open`}
                onChange={(event) =>
                  update(day, event.target.checked ? { open: '09:00', close: '18:00' } : undefined)
                }
              />
              <span>{name}</span>
            </label>
            {value && !allDay ? (
              <div className="op-time-fields">
                <Field label="Opens">
                  <input
                    required
                    type="time"
                    aria-label={`${name} opens`}
                    value={value.open}
                    onChange={(event) => update(day, { ...value, open: event.target.value })}
                  />
                </Field>
                <Field label="Closes">
                  <input
                    required
                    type="time"
                    aria-label={`${name} closes`}
                    value={value.close === '24:00' ? '00:00' : value.close}
                    onChange={(event) =>
                      update(day, {
                        ...value,
                        close:
                          kind === 'counter' && event.target.value === '00:00'
                            ? '24:00'
                            : event.target.value,
                      })
                    }
                  />
                </Field>
              </div>
            ) : (
              <span className="muted">{allDay ? 'Open 24 hours' : 'Closed'}</span>
            )}
            {!!value && kind === 'self-service' && (
              <label className="op-day-check op-all-day">
                <input
                  type="checkbox"
                  aria-label={`${name} 24 hours`}
                  checked={allDay}
                  onChange={(event) =>
                    update(
                      day,
                      event.target.checked
                        ? { open: '00:00', close: '24:00' }
                        : { open: '09:00', close: '18:00' },
                    )
                  }
                />
                24 hours
              </label>
            )}
          </div>
        )
      })}
    </fieldset>
  )
}

function badHours(hours: WeeklyHours, allowOvernight = false) {
  return weekdays.find(({ day }) => {
    const interval = hours[day]
    return (
      interval &&
      (!interval.open ||
        !interval.close ||
        interval.open === interval.close ||
        (!allowOvernight && interval.open > interval.close))
    )
  })
}

function HoursForm({ shop, staffed }: { shop: Shop & { counter: Counter }; staffed: Shop[] }) {
  const { ws, dispatch, flash } = useOperator()
  const [hours, setHours] = useState(shop.counter.hours)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    const invalid = badHours(hours)
    if (invalid) return setError(`${invalid.name} closing time must be later than opening time.`)
    const fields = new FormData(event.currentTarget)
    const counter = {
      ...shop.counter,
      hours,
      capacity: Number(fields.get('capacity')),
      minutesPerHandover: Number(fields.get('minutes')),
      cutoffMinutes: Number(fields.get('cutoff')),
    }
    const result = dispatch({ type: 'save-counter', shopId: shop.id, counter })
    if (!result.ok) return setError(result.error)
    setError('')
    setSaved(true)
    flash('Counter hours saved.')
  }
  return (
    <div className="stack op-page">
      <PageHeader
        title="Staffed counter hours"
        description="These hours control when customers can join the drop-off queue."
        back={{ to: branchHref('queues', shop.id), label: 'Queue management' }}
      />
      <Panel className="op-panel op-hours-panel">
        <SectionHeading
          title="Counter schedule"
          description={`Malaysia time · Now ${fmtDate(ws.now)}, ${fmtTime(ws.now)}`}
          action={<StaffedBranchPicker shops={staffed} selected={shop} />}
        />
        <form className="stack op-form" onSubmit={submit} onChange={() => setSaved(false)}>
          <HoursEditor hours={hours} setHours={setHours} kind="counter" />
          <div className="op-filter-grid op-filter-three">
            <Field label="Queue capacity">
              <input
                name="capacity"
                type="number"
                defaultValue={shop.counter.capacity}
                min={1}
                max={60}
                required
              />
            </Field>
            <Field label="Minutes per handover">
              <input
                name="minutes"
                type="number"
                defaultValue={shop.counter.minutesPerHandover}
                min={1}
                max={60}
                required
              />
            </Field>
            <Field
              label="Intake cutoff before closing"
              hint="Minutes. Use 0 to accept up to closing."
            >
              <input
                name="cutoff"
                type="number"
                defaultValue={shop.counter.cutoffMinutes}
                min={0}
                max={120}
                required
              />
            </Field>
          </div>
          <p className="op-panel-empty">
            Existing tickets stay in the queue when intake closes. Self-service hours are set in the
            branch profile.
          </p>
          <InlineError error={error} />
          {saved && (
            <p className="op-save-status" role="status">
              Counter hours saved.
            </p>
          )}
          <div className="op-form-actions">
            <Button type="submit" variant="primary">
              Save counter hours
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  )
}

export function OperatorHours() {
  const { allBranches, selectedBranch } = useOperator()
  const staffed = allBranches.filter((shop): shop is Shop & { counter: Counter } => !!shop.counter)
  const shop = selectedBranch ? staffed.find((item) => item.id === selectedBranch.id) : staffed[0]
  return shop ? (
    <HoursForm key={shop.id} shop={shop} staffed={staffed} />
  ) : (
    <QueueEmpty staffed={staffed} title="Staffed counter hours" />
  )
}

function ShopForm({ shop, branches }: { shop: Shop; branches: Shop[] }) {
  const { dispatch, flash } = useOperator()
  const [hours, setHours] = useState(shop.hours)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    const invalid = badHours(hours, true)
    if (invalid)
      return setError(
        `Set different opening and closing times for ${invalid.name}, or select 24 hours.`,
      )
    const fields = new FormData(event.currentTarget)
    const payments = [
      ...new Set(
        String(fields.get('payments') ?? '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ]
    const result = dispatch({
      type: 'save-shop',
      shopId: shop.id,
      updates: {
        name: String(fields.get('name') ?? ''),
        location: String(fields.get('location') ?? ''),
        payments,
        hours,
      },
    })
    if (!result.ok) return setError(result.error)
    setError('')
    setSaved(true)
    flash('Profile saved.')
  }

  return (
    <Panel className="op-panel op-hours-panel">
      <SectionHeading
        title={branches.length > 1 ? 'Public branch profile' : 'Public shop profile'}
        description="Customer pages use these public details and self-service hours."
        action={<StaffedBranchPicker label="Branch" shops={branches} selected={shop} />}
      />
      <form className="stack op-form" onSubmit={submit} onChange={() => setSaved(false)}>
        <div className="form-grid op-profile-fields">
          <Field label="Shop display name">
            <input name="name" defaultValue={shop.name} required maxLength={70} />
          </Field>
          <Field label="Location description">
            <input name="location" defaultValue={shop.location} required maxLength={100} />
          </Field>
        </div>
        <Field label="Accepted payment methods" hint="Separate each method with a comma.">
          <input name="payments" defaultValue={shop.payments.join(', ')} required maxLength={120} />
        </Field>
        <HoursEditor hours={hours} setHours={setHours} kind="self-service" />
        <InlineError error={error} />
        {saved && (
          <p className="op-save-status" role="status">
            Profile saved.
          </p>
        )}
        <div className="op-form-actions">
          {shop.counter && (
            <ActionLink to={branchHref('office-hours', shop.id)} variant="secondary">
              Edit staffed hours
            </ActionLink>
          )}
          <Button type="submit" variant="primary">
            Save profile
          </Button>
        </div>
      </form>
    </Panel>
  )
}

export function OperatorSettings() {
  const { allBranches, oneShop, selectedBranch } = useOperator()
  const shop = selectedBranch ?? allBranches[0]
  return (
    <div className="stack op-page">
      <PageHeader
        title="Business settings"
        description={`Manage the details customers see for your ${oneShop ? 'shop' : 'branches'}.`}
        actions={
          !oneShop && (
            <ActionLink to="/operator/branches" variant="secondary">
              <Store size={17} />
              View branches
            </ActionLink>
          )
        }
      />
      {shop ? (
        <ShopForm key={shop.id} shop={shop} branches={allBranches} />
      ) : (
        <EmptyState
          title="No branches assigned"
          description="Choose an owner with a branch to edit its public profile."
        />
      )}
    </div>
  )
}
