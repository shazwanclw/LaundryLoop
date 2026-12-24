import { describe, expect, it } from 'vitest'
import { applyCommand } from '../src/domain/commands'
import { alertSettings, customerActivity, laundryTimer, upcomingAlerts } from '../src/domain/activity'
import { createSeed, DEMO_AFTER, MINUTE } from '../src/domain/seed'
import {
  CUSTOMER_ID,
  filterMachines,
  getQueueInfo,
  getTicketProgress,
  machineState,
  timeLeft,
} from '../src/domain/selectors'
import type { Command, Workspace } from '../src/domain/types'

const lagoon = 'loop-lagoon'
const ready = 'loop-lagoon-w01'
const running = 'loop-lagoon-w02'

function change(ws: Workspace, command: Command) {
  const { result, workspace } = applyCommand(ws, command, 'owner-01')
  expect(result.ok).toBe(true)
  return workspace
}

describe('LaundryLoop workspace', () => {
  it('seeds exactly thirty fictional shops and eight staffed counters', () => {
    const ws = createSeed()
    expect(Object.keys(ws.shops)).toHaveLength(30)
    expect(Object.values(ws.shops).filter((shop) => shop.counter)).toHaveLength(8)
    expect(Object.keys(ws.integrations)).toHaveLength(30)
  })

  it('matches capacity, availability and type on the same machine', () => {
    const ws = createSeed()
    const matches = filterMachines(ws, { type: 'washer', minKg: 12, state: 'available', openOnly: true })
    expect(matches.length).toBeGreaterThan(0)
    expect(
      matches.every(
        (m) => m.type === 'washer' && m.capacityKg >= 12 && machineState(ws, m) === 'available',
      ),
    ).toBe(true)
    expect(matches.some((m) => m.id === running)).toBe(false)
  })

  it('keeps a finished cycle unavailable until readiness and displays offline feeds as unknown', () => {
    const seed = createSeed()
    const finished = change(seed, { type: 'simulate-machine', machineId: running, action: 'finish' })
    expect(machineState(finished, finished.machines[running])).toBe('cycle-finished')
    const available = change(finished, { type: 'simulate-machine', machineId: running, action: 'ready' })
    expect(machineState(available, available.machines[running])).toBe('available')
    const offline = change(available, { type: 'set-integration', shopId: lagoon, connected: false })
    expect(machineState(offline, offline.machines[running])).toBe('unknown')
    expect(getQueueInfo(offline, offline.shops[lagoon]).status).toBe('open')
  })

  it('adds any machine once and emits just one completion alert', () => {
    const added = change(createSeed(), { type: 'add-laundry', machineId: running })
    const again = change(added, { type: 'add-laundry', machineId: running })
    expect(Object.keys(again.tracking)).toHaveLength(1)
    const completed = change(again, { type: 'advance-time', minutes: 15 })
    const later = change(completed, { type: 'advance-time', minutes: 1 })
    const alerts = Object.values(later.notifications).filter(
      (n) => n.category === 'cycle' && n.role === 'customer',
    )
    expect(alerts.filter((n) => n.id.endsWith(':complete'))).toHaveLength(1)
    expect(alerts[0].href).toMatch(/^\/customer\/my-laundry\?session=/)
    expect(Object.values(later.tracking)[0].completedAt).toBeDefined()
  })

  it('gives a free machine its timer once it starts', () => {
    const added = change(createSeed(), { type: 'add-laundry', machineId: ready })
    const item = (ws: Workspace) => Object.values(ws.tracking)[0]
    expect(laundryTimer(added, item(added))).toBeUndefined()
    const started = change(added, { type: 'simulate-machine', machineId: ready, action: 'start', durationMinutes: 20 })
    expect(laundryTimer(started, item(started))?.endsAt).toBe(started.now + 20 * 60_000)
    const done = change(started, { type: 'advance-time', minutes: 21 })
    expect(item(done).completedAt).toBeDefined()
    expect(customerActivity(done).finished).toHaveLength(1)
  })

  it('sends a picked reminder once and lets one machine override the usual early warning', () => {
    let ws = change(createSeed(), { type: 'add-laundry', machineId: running })
    const id = Object.keys(ws.tracking)[0]
    ws = change(ws, { type: 'laundry-alerts', id, alerts: false, remindIn: 2 })
    ws = change(ws, { type: 'save-alert-settings', laundryId: id, settings: { reminders: [5], push: true, sound: false } })
    expect(applyCommand(ws, { type: 'laundry-alerts', id, remindIn: 500 }, 'owner-01').result.ok).toBe(false)
    for (let minute = 0; minute < 10; minute++) ws = change(ws, { type: 'advance-time', minutes: 1 })
    const sent = Object.keys(ws.notifications).filter((key) => key.includes(id))
    expect(sent.filter((key) => key.startsWith('picked:'))).toHaveLength(1)
    expect(sent.filter((key) => key.startsWith('early:'))).toHaveLength(1)
    expect(sent.filter((key) => key.endsWith(':complete'))).toHaveLength(0)
    expect(ws.notifications[`early:${id}:5`]).toMatchObject({ push: true, sound: false })
  })

  it('sends every reminder picked and lists them beforehand', () => {
    let ws = change(createSeed(), { type: 'add-laundry', machineId: ready })
    const id = Object.keys(ws.tracking)[0]
    ws = change(ws, { type: 'save-alert-settings', laundryId: id, settings: { reminders: [5, 20, 10], push: false, sound: true } })
    ws = change(ws, { type: 'simulate-machine', machineId: ready, action: 'start', durationMinutes: 30 })
    expect(upcomingAlerts(ws, ws.tracking[id]).map((item) => (item.at - ws.now) / 60_000)).toEqual([10, 20, 25, 30])
    for (let minute = 0; minute < 30; minute++) ws = change(ws, { type: 'advance-time', minutes: 1 })
    const sent = Object.keys(ws.notifications).filter((key) => key.includes(id))
    expect(sent.sort()).toEqual([`cycle:${id}:complete`, `early:${id}:10`, `early:${id}:20`, `early:${id}:5`])
  })

  it('keeps choices for one laundry and choices for future laundry apart', () => {
    let ws = change(createSeed(), { type: 'add-laundry', machineId: running })
    const first = Object.keys(ws.tracking)[0]
    ws = change(ws, { type: 'save-alert-settings', settings: { reminders: [15], push: true, sound: false } })
    ws = change(ws, { type: 'add-laundry', machineId: ready })
    const second = Object.keys(ws.tracking).find((id) => id !== first)!
    expect(alertSettings(ws, ws.tracking[first])).toEqual({ reminders: [10, 5], push: false, sound: true })
    expect(alertSettings(ws, ws.tracking[second])).toEqual({ reminders: [15], push: true, sound: false })
    ws = change(ws, { type: 'save-alert-settings', laundryId: second, settings: { reminders: [], push: false, sound: true } })
    expect(alertSettings(ws).reminders).toEqual([15])
    const wrong = { type: 'save-alert-settings', settings: { reminders: [7], push: false, sound: true } } as const
    expect(applyCommand(ws, { ...wrong, settings: { ...wrong.settings, reminders: [7] } }, 'owner-01').result.ok).toBe(false)
  })

  it('announces a machine once however it becomes free', () => {
    let ws = change(createSeed(), { type: 'add-laundry', machineId: running })
    ws = change(ws, { type: 'toggle-follow', machineId: running })
    ws = change(ws, { type: 'simulate-machine', machineId: running, action: 'finish' })
    ws = change(ws, { type: 'simulate-machine', machineId: running, action: 'ready' })
    ws = change(ws, { type: 'set-integration', shopId: lagoon, connected: false })
    ws = change(ws, { type: 'set-integration', shopId: lagoon, connected: true })
    expect(Object.values(ws.notifications).filter((item) => item.category === 'availability')).toHaveLength(1)
    expect(ws.follows).toEqual([])
  })

  it('keeps items saved before codes were removed', () => {
    const ws = createSeed()
    const cycleId = ws.machines[running].cycleId!
    Object.assign(ws.cycles[cycleId], { code: 'LOOP-4281' })
    const { startedAt, endsAt } = ws.cycles[cycleId]
    ws.tracking['T-001'] = { id: 'T-001', machineId: running, kind: 'verified', cycleId, startedAt, endsAt, alerts: true }
    ws.tracking['T-002'] = { id: 'T-002', machineId: ready, kind: 'reminder', startedAt: ws.now, endsAt: ws.now + 60_000, alerts: true }
    expect(customerActivity(ws).running).toHaveLength(2)
    expect(laundryTimer(ws, ws.tracking['T-001'])?.endsAt).toBe(endsAt)
    const later = change(ws, { type: 'advance-time', minutes: 10 })
    expect(customerActivity(later).finished).toHaveLength(2)
    expect(Object.keys(later.notifications)).toContain('reminder:T-002:due')
  })

  it('warns the customer early, once, for the lead time they chose', () => {
    const early = (remindBefore: number) => {
      // Saves made before several reminders could be picked hold a single number.
      const seed = createSeed()
      const { reminders: _, ...older } = seed.preferences
      const set = change(seed, { type: 'save-preferences', preferences: { ...older, remindBefore } })
      const tracked = change(set, { type: 'add-laundry', machineId: running })
      const near = change(tracked, { type: 'advance-time', minutes: 4 })
      const later = change(near, { type: 'advance-time', minutes: 1 })
      return Object.values(later.notifications).filter((item) => item.id.startsWith('early:'))
    }
    expect(early(5)).toHaveLength(1)
    expect(early(5)[0].title).toBe('Washer 02 · 4 min left')
    expect(early(0)).toHaveLength(0)
  })

  it('sends only the kinds of notification a customer left on', () => {
    const run = (off: 'cycle' | 'promo' | 'queue' | null) => {
      const seed = createSeed()
      const alerts = off ? { ...seed.preferences.alerts, [off]: false } : seed.preferences.alerts
      let ws = change(seed, { type: 'save-preferences', preferences: { ...seed.preferences, alerts } })
      ws = change(ws, { type: 'add-laundry', machineId: running })
      ws = change(ws, { type: 'join-queue', shopId: 'shop-07', serviceId: 'wash-fold', bags: 1 })
      const owner = ws.shops['shop-07'].ownerId
      ws = applyCommand(ws, { type: 'queue-action', shopId: 'shop-07', action: 'call-next' }, owner).workspace
      ws = change(ws, { type: 'advance-time', minutes: 8 * 60 })
      return new Set(Object.values(ws.notifications).filter((item) => item.role === 'customer').map((item) => item.category))
    }
    expect(run(null)).toEqual(new Set(['cycle', 'queue', 'promo']))
    expect(run('cycle')).toEqual(new Set(['queue', 'promo']))
    expect(run('queue')).toEqual(new Set(['cycle', 'promo']))
    expect(run('promo')).toEqual(new Set(['cycle', 'queue']))
  })

  it('tells a waiting customer when their turn is close', () => {
    let ws = change(createSeed(), { type: 'join-queue', shopId: lagoon, serviceId: 'wash-fold', bags: 1 })
    const soon = () => Object.values(ws.notifications).filter((item) => item.id.endsWith(':soon'))
    ws = change(ws, { type: 'queue-action', shopId: lagoon, action: 'call-next' })
    expect(soon()).toHaveLength(0)
    const first = Object.values(ws.tickets).find((item) => item.status === 'called')!
    ws = change(ws, { type: 'queue-action', shopId: lagoon, action: 'no-show', ticketId: first.id })
    expect(soon()).toHaveLength(1)
    expect(soon()[0].title).toMatch(/Almost your turn$/)
  })

  it('keeps a machine ready when automatic playback sends its availability alert', () => {
    const machineId = 'loop-lagoon-w06'
    const following = change(createSeed(), { type: 'toggle-follow', machineId })
    const started = change(following, {
      type: 'simulate-machine',
      machineId,
      action: 'start',
      durationMinutes: 10,
    })
    const auto = change(started, { type: 'set-clock-mode', mode: 'auto' })
    const ready = change(auto, { type: 'advance-time', minutes: 14 })
    expect(machineState(ready, ready.machines[machineId])).toBe('available')
    expect(
      Object.values(ready.notifications).filter((alert) => alert.category === 'availability'),
    ).toHaveLength(1)
  })

  it('plays the same way every time the clock runs from the start', () => {
    const play = () => {
      let ws = change(createSeed(), { type: 'add-laundry', machineId: running })
      expect(timeLeft(ws, ws.now + 8 * MINUTE)).toBe('8 min')
      ws = change(ws, { type: 'set-clock-mode', mode: 'auto' })
      const states: string[] = []
      for (let minute = 0; minute < 14; minute++) {
        ws = change(ws, { type: 'advance-time', minutes: 1 })
        states.push(machineState(ws, ws.machines[running]))
      }
      return { ws, states }
    }
    const first = play()
    expect(play()).toEqual(first)
    expect(first.states.indexOf('cycle-finished')).toBe(7)
    // The customer's own machine waits until they collect their laundry.
    expect(first.states.at(-1)).toBe('cycle-finished')
    const titles = Object.values(first.ws.notifications).map((item) => item.title)
    expect(titles).toEqual(['Washer 02 · 5 min left', 'Washer 02 · Cycle complete'])
    // Everyone else's is free again a few minutes later.
    expect(machineState(first.ws, first.ws.machines['loop-lagoon-w03'])).toBe('available')
  })

  it('shows seconds once the clock runs', () => {
    const ws = change(change(createSeed(), { type: 'set-clock-mode', mode: 'auto' }), { type: 'advance-time', minutes: 0.3 })
    expect(timeLeft(ws, ws.now + 7.7 * MINUTE)).toBe('7:42')
    expect(timeLeft(ws, ws.now + 61 * MINUTE)).toBe('1:01:00')
  })

  it('keeps a machine out of service through feed loss until its reports are closed', () => {
    const reported = change(createSeed(), {
      type: 'submit-report',
      shopId: lagoon,
      machineIds: [ready],
      category: 'Loud noise or shaking',
      description: 'There is a loud scraping noise.',
    })
    const { caseId } = Object.values(reported.reports).at(-1)!
    expect(machineState(reported, reported.machines[ready])).toBe('available')
    const out = change(reported, { type: 'take-out-of-service', caseId })
    const offline = change(out, { type: 'set-integration', shopId: lagoon, connected: false })
    expect(machineState(offline, offline.machines[ready])).toBe('out-of-service')
    const closed = change(offline, { type: 'close-reports', caseId })
    expect(closed.cases[caseId].status).toBe('closed')
    expect(machineState(closed, closed.machines[ready])).toBe('unknown')
    const back = change(closed, { type: 'set-integration', shopId: lagoon, connected: true })
    expect(machineState(back, back.machines[ready])).toBe('available')
  })

  it('rejects cross-owner maintenance changes', () => {
    const reported = change(createSeed(), {
      type: 'submit-report',
      shopId: lagoon,
      machineIds: [ready],
      category: 'Loud noise or shaking',
      description: 'There is a loud scraping noise.',
    })
    const caseId = Object.values(reported.reports).at(-1)!.caseId
    expect(
      applyCommand(reported, { type: 'close-reports', caseId }, 'owner-02').result
        .ok,
    ).toBe(false)
  })

  it('rejects a closed or repeated queue join and creates one receipt on handover', () => {
    const command = { type: 'join-queue', shopId: lagoon, serviceId: 'wash-fold', bags: 1 } as const
    expect(applyCommand({ ...createSeed(), now: DEMO_AFTER }, command, 'owner-01').result.ok).toBe(false)
    const joined = change(createSeed(), command)
    const ticket = Object.values(joined.tickets).find((t) => t.customerId === CUSTOMER_ID)!
    expect(getTicketProgress(joined, ticket).ahead).toBe(2)
    expect(joined.notifications[`${ticket.id}:joined`].href).toBe('/operator/queues?branch=loop-lagoon')
    expect(applyCommand(joined, command, 'owner-01').result.ok).toBe(false)
    let ws = joined
    for (let i = 0; i < 3; i++) {
      ws = change(ws, { type: 'queue-action', shopId: lagoon, action: 'call-next' })
      const called = Object.values(ws.tickets).find((t) => t.shopId === lagoon && t.status === 'called')!
      ws = change(ws, { type: 'queue-action', shopId: lagoon, action: 'start', ticketId: called.id })
      ws = change(ws, { type: 'queue-action', shopId: lagoon, action: 'handover', ticketId: called.id })
    }
    expect(ws.tickets[ticket.id].status).toBe('handed-over')
    expect(Object.values(ws.orders).filter((order) => order.ticketId === ticket.id)).toHaveLength(1)
    expect(
      applyCommand(
        ws,
        { type: 'queue-action', shopId: lagoon, action: 'handover', ticketId: ticket.id },
        'owner-01',
      ).result.ok,
    ).toBe(false)
  })
})
