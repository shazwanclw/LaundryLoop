import { BellRing, Check, ChevronRight, CircleCheck, Mail, Smartphone, Tag, UsersRound, Volume2, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { allowPush, playChime, pushState, showOnDevice } from '../delivery'
import { alertSettings, customerActivity, laundryTimer, reminderChoices, remindersText } from '../domain/activity'
import { fmtTime } from '../domain/selectors'
import type { AlertSettings, Category, Tracking } from '../domain/types'
import { Select } from '../Select'
import { useWorkspace } from '../store'
import { ActionLink, Badge, Button, Cover, Dialog, Field, PageHeader, Panel, SectionHeading } from '../ui'

const types: { category: Category; icon: LucideIcon; title: string; detail: string }[] = [
  { category: 'cycle', icon: BellRing, title: 'Cycle finished', detail: 'Your washer or dryer is done, and the reminders before it.' },
  { category: 'queue', icon: UsersRound, title: 'Queue turn', detail: 'Your drop-off ticket is called or your laundry is ready to collect.' },
  { category: 'availability', icon: CircleCheck, title: 'Machine available', detail: 'A machine in My Laundry is free again.' },
  { category: 'maintenance', icon: Wrench, title: 'Report updates', detail: 'When a problem you reported is fixed.' },
  { category: 'promo', icon: Tag, title: 'Offers and tips', detail: 'An evening note when a nearby shop has machines free.' },
]

/** Which kinds of notification the customer gets at all. Each switch saves as soon as it is tapped. */
function NotificationTypes({ onClose }: { onClose: () => void }) {
  const preferences = useWorkspace((state) => state.ws.preferences)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  return (
    <Dialog
      title="Notification types"
      description="For the whole app. Changes save right away."
      className="sheet"
      onClose={onClose}
    >
      <ul className="notification-choices">
        {types.map(({ category, icon: Icon, title, detail }) => (
          <li key={category}>
            <label>
              <span className="notification-choice-icon" data-category={category}>
                <Icon size={20} aria-hidden="true" />
              </span>
              <span>
                <strong id={`choice-${category}`}>{title}</strong>
                <small id={`choice-${category}-detail`}>{detail}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby={`choice-${category}`}
                aria-describedby={`choice-${category}-detail`}
                checked={preferences.alerts[category] !== false}
                onChange={(event) => {
                  const alerts = { ...preferences.alerts, [category]: event.target.checked }
                  const result = dispatch({ type: 'save-preferences', preferences: { ...preferences, alerts } })
                  if (!result.ok) flash(result.error, 'error')
                }}
              />
            </label>
          </li>
        ))}
      </ul>
      <div className="sheet-action">
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  )
}

function Summary({ settings, target }: { settings: AlertSettings; target: string }) {
  return (
    <dl className="alert-summary">
      <div>
        <dt>Reminders</dt>
        <dd>{remindersText(settings.reminders) || 'None'}</dd>
      </div>
      <div>
        <dt>Where</dt>
        <dd>{settings.push ? 'In the app and on this device' : 'In the app'}</dd>
      </div>
      <div>
        <dt>Sound</dt>
        <dd>{settings.sound ? 'On' : 'Off'}</dd>
      </div>
      <div>
        <dt>Applies to</dt>
        <dd>{target}</dd>
      </div>
    </dl>
  )
}

const pushHelp = {
  unsupported: 'This browser can’t show pop-ups on your device.',
  denied: 'Pop-ups are blocked for this site. Allow notifications in your browser’s site settings, then try again.',
}

/** When and how laundry reminders arrive, for one laundry or for everything added later. */
export function NotificationSettings() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const dismissToast = useWorkspace((state) => state.dismissToast)
  const [params] = useSearchParams()
  const { running } = customerActivity(ws)
  const [laundryId, setLaundryId] = useState(params.get('laundry') ?? '')
  const asked = running.find((item) => item.id === laundryId)
  const [onlyThis, setOnlyThis] = useState(asked !== undefined)
  const [draft, setDraft] = useState(() => alertSettings(ws, asked))
  const [typesOpen, setTypesOpen] = useState(params.has('types'))
  const [push, setPush] = useState(pushState)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const savedTitle = useRef<HTMLHeadingElement>(null)
  // Laundry can finish while this page is open. Then the first one still running takes its place.
  const laundry = asked ?? running[0]
  const forLaundry = onlyThis && laundry !== undefined
  const nameOf = (item: Tracking) => {
    const machine = ws.machines[item.machineId]
    return `${machine.label} at ${ws.shops[machine.shopId].name}`
  }
  const target = forLaundry ? nameOf(laundry) : 'Laundry you add from now on'
  const noTimer = forLaundry && laundry.kind === 'verified' && !ws.machines[laundry.machineId].supportsTimer
  const timer = forLaundry ? laundryTimer(ws, laundry) : undefined
  const passed = timer ? draft.reminders.filter((minutes) => timer.endsAt - minutes * 60_000 <= ws.now) : []
  const typesOn = types.filter(({ category }) => ws.preferences.alerts[category] !== false).length

  useEffect(() => {
    if (!saved) return
    window.scrollTo({ top: 0, behavior: 'instant' })
    savedTitle.current?.focus({ preventScroll: true })
  }, [saved])

  function change(changes: Partial<AlertSettings>) {
    setDraft((current) => ({ ...current, ...changes }))
    setError('')
  }

  async function choosePush(on: boolean) {
    if (!on) return change({ push: false })
    const state = await allowPush()
    setPush(state)
    change({ push: state === 'granted' })
  }

  async function test() {
    const message = { title: 'Washer 02 · 5 min left', body: 'This is what a reminder looks like.' }
    flash(message.title, 'alert', { detail: message.body })
    const heard = draft.sound ? await playChime() : true
    const shown =
      !draft.push || (await showOnDevice({ ...message, id: 'test', href: '/customer/notifications', silent: true }))
    if (!shown) flash('Your browser didn’t show the pop-up. Check that notifications are allowed for this site.', 'error')
    else if (!heard) flash('Your browser didn’t play the sound. Check that sound is allowed for this site.', 'error')
  }

  function save() {
    const result = dispatch({
      type: 'save-alert-settings',
      settings: draft,
      laundryId: forLaundry ? laundry.id : undefined,
    })
    if (!result.ok) return setError(result.error)
    dismissToast()
    setSaved(true)
  }

  const heading = (
    <Cover>
      <PageHeader
        title="Customise notifications"
        description="Choose when and how we remind you about your laundry."
        back={{ to: '/customer/notifications', label: 'Notifications' }}
      />
    </Cover>
  )

  if (saved)
    return (
      <div className="stack notification-settings">
        {heading}
        <Panel className="alerts-saved">
          <span className="alerts-saved-icon">
            <Check size={34} strokeWidth={2.6} aria-hidden="true" />
          </span>
          <h2 ref={savedTitle} tabIndex={-1}>
            Preferences saved
          </h2>
          <Summary settings={draft} target={target} />
          <div className="alerts-saved-actions">
            {forLaundry ? (
              <ActionLink variant="primary" to={`/customer/my-laundry?session=${encodeURIComponent(laundry.id)}`}>
                Back to my laundry
              </ActionLink>
            ) : (
              <ActionLink variant="primary" to="/customer/notifications">
                Back to notifications
              </ActionLink>
            )}
            <Button onClick={() => setSaved(false)}>Change something</Button>
          </div>
        </Panel>
      </div>
    )

  return (
    <div className="stack notification-settings">
      {heading}
      <Panel>
        <SectionHeading title="Remind me before it finishes" description="Pick as many as you like." />
        <div className="lead-options" role="group" aria-label="Remind me before it finishes">
          {reminderChoices.map((minutes) => (
            <label key={minutes}>
              <input
                type="checkbox"
                aria-label={`${minutes} minutes before`}
                checked={draft.reminders.includes(minutes)}
                onChange={(event) =>
                  change({
                    reminders: reminderChoices.filter((choice) =>
                      choice === minutes ? event.target.checked : draft.reminders.includes(choice),
                    ),
                  })
                }
              />
              <span>
                <Check size={16} strokeWidth={3} aria-hidden="true" />
                {minutes} min
              </span>
            </label>
          ))}
        </div>
        {timer && passed.length > 0 && (
          <p className="alert-note alert-note-plain">
            This one ends about {fmtTime(timer.endsAt)}, so the {remindersText(passed).replace(' before', '')}{' '}
            {passed.length === 1 ? 'reminder has' : 'reminders have'} already passed.
          </p>
        )}
        {noTimer && (
          <p className="alert-note">
            {ws.machines[laundry.machineId].label} doesn’t share its finish time, so these can’t be sent for it. Set an
            estimated reminder in My Laundry instead.
          </p>
        )}
      </Panel>
      <Panel>
        <SectionHeading title="How to tell me" />
        <ul className="notification-choices">
          <li>
            <div>
              <span className="notification-choice-icon">
                <BellRing size={20} aria-hidden="true" />
              </span>
              <span>
                <strong>In the app</strong>
                <small>Shown on screen and kept in Notifications.</small>
              </span>
              <Badge>Always on</Badge>
            </div>
          </li>
          <li>
            <label>
              <span className="notification-choice-icon" data-category="queue">
                <Smartphone size={20} aria-hidden="true" />
              </span>
              <span>
                <strong id="how-push">On this device</strong>
                <small id="how-push-detail">
                  {push === 'unsupported' || push === 'denied'
                    ? pushHelp[push]
                    : 'A pop-up from your browser, even in another tab. Keep LaundryLoop open.'}
                </small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby="how-push"
                aria-describedby="how-push-detail"
                disabled={push === 'unsupported' && !draft.push}
                checked={draft.push}
                onChange={(event) => void choosePush(event.target.checked)}
              />
            </label>
            {draft.push && push === 'default' && (
              <Button className="allow-push" onClick={() => void choosePush(true)}>
                Allow on this device
              </Button>
            )}
          </li>
          <li>
            <div className="choice-unavailable">
              <span className="notification-choice-icon">
                <Mail size={20} aria-hidden="true" />
              </span>
              <span>
                <strong>Email</strong>
                <small>We don’t send emails yet.</small>
              </span>
              <Badge>Not available</Badge>
            </div>
          </li>
          <li>
            <label>
              <span className="notification-choice-icon" data-category="maintenance">
                <Volume2 size={20} aria-hidden="true" />
              </span>
              <span>
                <strong id="how-sound">Sound</strong>
                <small id="how-sound-detail">Play a short chime when one arrives.</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-labelledby="how-sound"
                aria-describedby="how-sound-detail"
                checked={draft.sound}
                onChange={(event) => {
                  change({ sound: event.target.checked })
                  if (event.target.checked) void playChime()
                }}
              />
            </label>
          </li>
        </ul>
        <Button className="alert-test" onClick={() => void test()}>
          Send a test
        </Button>
      </Panel>
      <Panel>
        <SectionHeading title="Use these for" />
        <div className="scope-options" role="radiogroup" aria-label="Use these for">
          <label data-disabled={!laundry || undefined}>
            <input
              type="radio"
              name="alert-scope"
              disabled={!laundry}
              checked={forLaundry}
              onChange={() => setOnlyThis(true)}
            />
            <span>
              <strong>This laundry only</strong>
              <small>{laundry ? nameOf(laundry) : 'Add a machine to My Laundry first.'}</small>
            </span>
          </label>
          <label>
            <input type="radio" name="alert-scope" checked={!forLaundry} onChange={() => setOnlyThis(false)} />
            <span>
              <strong>Future laundry</strong>
              <small>My usual choice for every machine I add from now on.</small>
            </span>
          </label>
        </div>
        {forLaundry && running.length > 1 && (
          <Field label="Which laundry">
            <Select value={laundry.id} onChange={(event) => setLaundryId(event.target.value)}>
              {running.map((item) => (
                <option key={item.id} value={item.id}>
                  {nameOf(item)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Panel>
      <Panel className="alert-review">
        <SectionHeading title="Check and save" />
        <Summary settings={draft} target={target} />
        {ws.preferences.alerts.cycle === false && (
          <p className="alert-note">
            Cycle finished notifications are off for the whole app, so none of these will be sent. Turn them on in
            Notification types.
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Button variant="primary" onClick={save}>
          Save preferences
        </Button>
      </Panel>
      <button type="button" className="settings-link" onClick={() => setTypesOpen(true)}>
        <BellRing size={21} aria-hidden="true" />
        <span>
          <strong>Notification types</strong>
          <small>
            {typesOn} of {types.length} on, for the whole app
          </small>
        </span>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
      {typesOpen && <NotificationTypes onClose={() => setTypesOpen(false)} />}
    </div>
  )
}
