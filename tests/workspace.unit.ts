import { describe, expect, it } from 'vitest'
import { applyCommand } from '../src/domain/commands'
import { createSeed, DEMO_AFTER } from '../src/domain/seed'
import {
  CUSTOMER_ID,
  filterMachines,
  getQueueInfo,
  getTicketProgress,
  machineState,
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

  it('rejects a wrong session code and emits just one verified completion alert', () => {
    const seed = createSeed()
    expect(
      applyCommand(seed, { type: 'track-cycle', machineId: running, code: 'WRONG' }, 'owner-01').result
        .ok,
    ).toBe(false)
    const tracked = change(seed, { type: 'track-cycle', machineId: running, code: 'LOOP-4281' })
    const withAlerts = change(tracked, {
      type: 'tracking-alerts',
      id: Object.keys(tracked.tracking)[0],
      enabled: true,
    })
    const completed = change(withAlerts, { type: 'advance-time', minutes: 15 })
    const later = change(completed, { type: 'advance-time', minutes: 1 })
    const alerts = Object.values(later.notifications).filter(
      (n) => n.category === 'cycle' && n.role === 'customer',
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0].href).toMatch(/^\/customer\/my-laundry\?session=/)
    expect(Object.values(later.tracking)[0].completedAt).toBeDefined()
  })

  it('warns the customer early, once, for the lead time they chose', () => {
    const early = (remindBefore: number) => {
      const seed = createSeed()
      const set = change(seed, { type: 'save-preferences', preferences: { ...seed.preferences, remindBefore } })
      const tracked = change(set, { type: 'track-cycle', machineId: running, code: 'LOOP-4281' })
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
      ws = change(ws, { type: 'track-cycle', machineId: running, code: 'LOOP-4281' })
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
    const ready = change(auto, { type: 'advance-time', minutes: 12 })
    expect(machineState(ready, ready.machines[machineId])).toBe('available')
    expect(
      Object.values(ready.notifications).filter((alert) => alert.category === 'availability'),
    ).toHaveLength(1)
  })

  it('keeps a restriction through failed verification and feed loss', () => {
    const reported = change(createSeed(), {
      type: 'submit-report',
      machineId: ready,
      category: 'Unusual noise',
      description: 'There is a loud scraping noise.',
    })
    const report = Object.values(reported.reports).at(-1)!
    expect(machineState(reported, reported.machines[ready])).toBe('available')
    const investigated = change(reported, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'investigate',
    })
    const confirmed = change(investigated, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'confirm',
      assignee: 'Technical team',
    })
    const restricted = change(confirmed, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'restrict',
      note: 'Inspect drum.',
    })
    const repaired = change(restricted, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'repair',
      note: 'Replaced bearing.',
    })
    const failed = change(repaired, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'fail',
      note: 'Noise persisted.',
    })
    const offline = change(failed, { type: 'set-integration', shopId: lagoon, connected: false })
    expect(offline.cases[report.caseId].status).toBe('progress')
    expect(machineState(offline, offline.machines[ready])).toBe('out-of-service')
    const repairedAgain = change(offline, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'repair',
      note: 'Re-seated assembly.',
    })
    const passed = change(repairedAgain, {
      type: 'case-action',
      caseId: report.caseId,
      action: 'pass',
      note: 'Test cycle passed.',
    })
    expect(machineState(passed, passed.machines[ready])).toBe('unknown')
  })

  it('rejects cross-owner maintenance changes', () => {
    const reported = change(createSeed(), {
      type: 'submit-report',
      machineId: ready,
      category: 'Unusual noise',
      description: 'There is a loud scraping noise.',
    })
    const caseId = Object.values(reported.reports).at(-1)!.caseId
    expect(
      applyCommand(reported, { type: 'case-action', caseId, action: 'investigate' }, 'owner-02').result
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
