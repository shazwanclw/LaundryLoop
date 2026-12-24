import { BellRing, CircleCheck, Tag, UsersRound, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Category, Preferences } from '../domain/types'
import { useWorkspace } from '../store'
import { Cover, PageHeader, Panel, SectionHeading } from '../ui'

const choices: { category: Category; icon: LucideIcon; title: string; detail: string }[] = [
  { category: 'cycle', icon: BellRing, title: 'Cycle finished', detail: 'Your washer or dryer is done, or your timer has ended.' },
  { category: 'queue', icon: UsersRound, title: 'Queue turn', detail: 'Your drop-off ticket is called or your laundry is ready to collect.' },
  { category: 'availability', icon: CircleCheck, title: 'Machine available', detail: 'A machine in My Laundry is free again.' },
  { category: 'maintenance', icon: Wrench, title: 'Repair updates', detail: 'Progress on a problem you reported.' },
  { category: 'promo', icon: Tag, title: 'Offers and tips', detail: 'An evening note when a nearby shop has machines free.' },
]
const leads = [0, 5, 10, 15]

/** Customers choose which notifications they get. Each change saves as soon as it is made. */
export function NotificationSettings() {
  const preferences = useWorkspace((state) => state.ws.preferences)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const lead = preferences.remindBefore ?? 0

  function save(changes: Partial<Preferences>) {
    const result = dispatch({ type: 'save-preferences', preferences: { ...preferences, ...changes } })
    if (!result.ok) flash(result.error, 'error')
  }

  return (
    <div className="stack notification-settings">
      <Cover>
        <PageHeader
          title="Customise notifications"
          description="Choose what LaundryLoop tells you about."
          back={{ to: '/customer/notifications', label: 'Notifications' }}
        />
      </Cover>
      <Panel>
        <SectionHeading title="Notify me about" />
        <ul className="notification-choices">
          {choices.map(({ category, icon: Icon, title, detail }) => (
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
                  onChange={(event) =>
                    save({ alerts: { ...preferences.alerts, [category]: event.target.checked } })
                  }
                />
              </label>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <SectionHeading
          title="Remind me early"
          description="A heads-up before your cycle ends or your ticket is called."
        />
        <div className="lead-options" role="radiogroup" aria-label="Remind me early">
          {leads.map((minutes) => (
            <label key={minutes}>
              <input
                type="radio"
                name="remind-before"
                checked={lead === minutes}
                onChange={() => save({ remindBefore: minutes })}
              />
              <span>{minutes ? `${minutes} min` : 'Off'}</span>
            </label>
          ))}
        </div>
      </Panel>
      <p className="muted notification-note">Changes save right away and apply to new notifications.</p>
    </div>
  )
}
