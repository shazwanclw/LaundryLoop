import { describe, expect, it } from 'vitest'
import { checkedWhen, checkStatus, dayOf, machineCheck } from '../src/domain/checks'
import { applyCommand } from '../src/domain/commands'
import { attentionRows, reportersOf } from '../src/domain/reporters'
import { addExamples } from '../src/domain/examples'
import { issueKind, issuesFor, sameProblem } from '../src/domain/issues'
import { addReport } from '../src/domain/maintenance'
import { createSeed, MINUTE } from '../src/domain/seed'
import { isMine, machineState, shopMachines } from '../src/domain/selectors'
import type { Command, Workspace } from '../src/domain/types'

const lagoon = 'loop-lagoon'
const washer = `${lagoon}-w05`

function run(ws: Workspace, command: Command, ownerId = 'owner-01') {
  const { workspace, result } = applyCommand(ws, command, ownerId)
  if (!result.ok) throw new Error(result.error)
  return workspace
}

const report = (machineIds: string[], category: string, more = {}): Extract<Command, { type: 'submit-report' }> => ({
  type: 'submit-report',
  shopId: lagoon,
  machineIds,
  category,
  description: `${category}, seen today.`,
  ...more,
})

function reportAs(ws: Workspace, name: string, command: Extract<Command, { type: 'submit-report' }>) {
  expect(addReport(ws, command, { id: `guest-${name}`, name }).ok).toBe(true)
}

type Mark = Extract<Command, { type: 'submit-check' }>['results'][number]
const check = (ws: Workspace, marks: Omit<Mark, 'ok'>[] = [], more = {}): Command => ({
  type: 'submit-check',
  shopId: lagoon,
  date: dayOf(ws.now),
  by: 'Razak',
  results: shopMachines(ws, lagoon).map(({ id }) => ({
    ok: true,
    ...marks.find((mark) => mark.machineId === id),
    machineId: id,
  })),
  ...more,
})

describe('issues', () => {
  it('offers what fits the machines and reads older categories', () => {
    expect(issuesFor(['dryer'])).toContain('Dryer not hot enough')
    expect(issuesFor(['washer'])).not.toContain('Dryer not hot enough')
    expect(issuesFor(['washer', 'dryer'])).not.toContain('Water leaking')
    expect(issueKind('Door error')).toBe('door')
    expect(issueKind('Smoke or electrical hazard')).toBe('danger')
    expect(sameProblem('Won’t start', 'Took payment but didn’t start')).toBe(true)
    expect(sameProblem('Another problem', 'Another problem')).toBe(false)
  })
})

describe('grouped reports', () => {
  it('joins the same problem on the same machine and counts people, not reports', () => {
    let ws = run(createSeed(), report([washer], 'Won’t start'))
    ws = run(ws, report([washer], 'Won’t start', { description: 'Still will not start.' }))
    const [first, second] = Object.values(ws.reports)
    expect(second.caseId).toBe(first.caseId)
    const item = ws.cases[first.caseId]
    expect(reportersOf(ws, item)).toHaveLength(1)

    reportAs(ws, 'mira', report([washer], 'Took payment but didn’t start'))
    expect(reportersOf(ws, item)).toHaveLength(2)
    expect(item.priority).toBe('normal')
    reportAs(ws, 'wei', report([washer], 'Not working at all'))
    expect(item.priority).toBe('high')

    reportAs(ws, 'wei', report([washer], 'Loud noise or shaking'))
    const [row] = attentionRows(ws, Object.values(ws.cases))
    expect(row).toMatchObject({ machineId: washer, people: 3 })
    expect(row.parts).toEqual([{ kind: 'start', people: 3 }, { kind: 'noise', people: 1 }])
  })

  it('makes one report for each machine, and accepts a place instead', () => {
    const ws = run(createSeed(), report([`${lagoon}-d01`, `${lagoon}-d02`], 'Dryer not hot enough'))
    expect(Object.values(ws.reports).map((item) => item.machineId)).toEqual([`${lagoon}-d01`, `${lagoon}-d02`])
    const after = run(ws, report([], 'Charged twice', { place: 'payment' }))
    expect(Object.values(after.reports).at(-1)).toMatchObject({ place: 'payment', shopId: lagoon })
    const refused = (command: Command) => applyCommand(ws, command, 'owner-01').result.ok
    expect(refused(report([], 'Charged twice'))).toBe(false)
    expect(refused(report(['pjs-spin-w01'], 'Won’t start'))).toBe(false)
    expect(refused(report([washer], ''))).toBe(false)
    expect(refused(report([washer], 'Won’t start', { description: 'no' }))).toBe(false)
  })
})

describe('closing reports', () => {
  const noise = 'Loud noise or shaking'

  it('closes every problem of that machine only, and tells the people who reported it', () => {
    let ws = run(createSeed(), report([washer], 'Won’t start'))
    reportAs(ws, 'mira', report([washer], noise))
    reportAs(ws, 'wei', report([`${lagoon}-w01`], noise))
    const [mine, , other] = Object.values(ws.reports)
    ws = run(ws, { type: 'take-out-of-service', caseId: mine.caseId })
    expect(machineState(ws, ws.machines[washer])).toBe('out-of-service')
    ws = run(ws, { type: 'close-reports', caseId: mine.caseId })
    const about = Object.values(ws.cases).filter((item) => item.machineId === washer)
    expect(about.map((item) => item.status)).toEqual(['closed', 'closed'])
    expect(ws.cases[other.caseId].status).toBe('open')
    expect(attentionRows(ws, Object.values(ws.cases)).map((row) => row.machineId)).toEqual([`${lagoon}-w01`])
    expect(machineState(ws, ws.machines[washer])).toBe('available')
    const told = Object.values(ws.notifications).filter((item) => item.role === 'customer')
    expect(told.map((item) => item.title)).toContain('Washer 05 report · Fixed')
    expect(Object.keys(ws.reports)).toHaveLength(3)
  })

  it('starts again from one when someone reports the same thing afterwards', () => {
    let ws = createSeed()
    for (const name of ['mira', 'wei', 'siti']) reportAs(ws, name, report([washer], 'Won’t start'))
    ws = run(ws, report([washer], 'Won’t start'))
    const before = Object.values(ws.cases).at(-1)!
    expect(before.priority).toBe('high')
    ws = run(ws, { type: 'close-reports', caseId: before.id })

    // The same person, words and minute as before.
    ws = run(ws, report([washer], 'Won’t start'))
    const after = Object.values(ws.cases).at(-1)!
    expect(after.id).not.toBe(before.id)
    expect(after).toMatchObject({ status: 'open', priority: 'normal' })
    expect(reportersOf(ws, after)).toHaveLength(1)
    expect(attentionRows(ws, Object.values(ws.cases))[0]).toMatchObject({ machineId: washer, people: 1 })
    expect(ws.cases[before.id].status).toBe('closed')
    expect(reportersOf(ws, ws.cases[before.id])).toHaveLength(4)
  })

  it('puts a machine that reported its own fault back in use, and closes places too', () => {
    let ws = run(createSeed(), { type: 'close-reports', caseId: 'M-001' })
    expect(machineState(ws, ws.machines[`${lagoon}-w04`])).toBe('available')
    ws = run(ws, report([], 'Charged twice', { place: 'payment' }))
    const { caseId } = Object.values(ws.reports).at(-1)!
    expect(applyCommand(ws, { type: 'take-out-of-service', caseId }, 'owner-01').result.ok).toBe(false)
    ws = run(ws, { type: 'close-reports', caseId })
    expect(ws.cases[caseId].status).toBe('closed')
    expect(applyCommand(ws, { type: 'close-reports', caseId }, 'owner-01').result.ok).toBe(false)
  })

  it('opens saves with technicians and repair steps', async () => {
    const { decodeTeamWorkspace } = await import('../src/store')
    let ws = createSeed()
    reportAs(ws, 'mira', report([washer], 'Won’t start'))
    reportAs(ws, 'wei', report([washer], noise))
    ws = run(ws, report([`${lagoon}-d01`], 'Dryer not hot enough'))
    const [first, second, third] = Object.values(ws.cases).slice(-3)
    const at = ws.now
    Object.assign(first, {
      status: 'progress',
      assignee: 'Aina',
      restrictedSince: at,
      timeline: [
        ...first.timeline,
        { at, label: 'Repair assigned', note: 'Aina comes on Friday.', publicNote: 'Staff are arranging a repair.' },
        { at, label: 'Maintenance restriction applied', note: 'Latch', publicNote: 'Out of service.' },
      ],
    })
    Object.assign(second, { status: 'duplicate', assignee: '', linkedCaseId: first.id })
    Object.assign(third, {
      status: 'resolved',
      assignee: 'Aina',
      closedAt: at,
      timeline: [...third.timeline, { at, label: 'Verification passed · resolved', note: 'Ran twice.' }],
    })
    const opened = decodeTeamWorkspace(ws)!
    expect(opened.cases[first.id]).toMatchObject({ status: 'open', restrictedSince: at })
    expect(opened.cases[first.id].timeline.map((event) => event.label)).toEqual(['Report received', 'Taken out of service'])
    expect(opened.cases[second.id].status).toBe('closed')
    expect(reportersOf(opened, opened.cases[first.id])).toHaveLength(2)
    expect(opened.cases[third.id].status).toBe('closed')
    expect(opened.cases[third.id].timeline.at(-1)).toMatchObject({ label: 'Closed' })
    expect(JSON.stringify(opened)).not.toMatch(/Aina|assignee|linkedCaseId/)
    expect(decodeTeamWorkspace(opened)).toEqual(opened)
    const closed = run(opened, { type: 'close-reports', caseId: first.id })
    expect(machineState(closed, closed.machines[washer])).toBe('available')
  })
})

describe('machine check', () => {
  it('needs every machine marked, a real date and the right owner', () => {
    const ws = createSeed()
    const ok = (command: Command, owner = 'owner-01') => applyCommand(ws, command, owner).result.ok
    const full = check(ws) as Extract<Command, { type: 'submit-check' }>
    expect(ok(full)).toBe(true)
    expect(ok({ ...full, results: full.results.slice(1) })).toBe(false)
    expect(ok({ ...full, date: dayOf(ws.now + 1440 * MINUTE) })).toBe(false)
    expect(ok({ ...full, date: dayOf(ws.now - 9 * 1440 * MINUTE) })).toBe(false)
    expect(ok({ ...full, by: ' ' })).toBe(false)
    expect(ok(full, 'owner-02')).toBe(false)
    const [first, ...rest] = full.results
    expect(ok({ ...full, results: [{ ...first, ok: false }, ...rest] })).toBe(false)
  })

  it('keeps problems open, closes ones that work and tells the customer', () => {
    let ws = run(createSeed(), report([washer], 'Won’t start'))
    ws = run(ws, report([`${lagoon}-d01`], 'Dryer not hot enough'))
    const [broken, fine] = Object.values(ws.reports)
    ws = run(
      ws,
      check(ws, [
        { machineId: washer, ok: false, category: 'Not working at all', note: 'No power at all.' } as Mark,
        { machineId: `${lagoon}-d01`, closeReports: true },
      ]),
    )
    expect(ws.cases[broken.caseId].status).toBe('open')
    expect(machineState(ws, ws.machines[washer])).toBe('out-of-service')
    expect(ws.cases[fine.caseId].status).toBe('closed')
    expect(Object.values(ws.notifications).filter((item) => item.role === 'customer')).toHaveLength(2)
    expect(checkStatus(ws, lagoon).state).toBe('today')
    expect(machineCheck(ws, ws.machines[washer])?.result.ok).toBe(false)

    ws = run(ws, check(ws, [{ machineId: washer, closeReports: true }]))
    expect(ws.cases[broken.caseId].status).toBe('closed')
    expect(machineState(ws, ws.machines[washer])).toBe('available')
  })

  it('leaves reports open unless they are closed on purpose, and goes out of date', () => {
    let ws = run(createSeed(), report([washer], 'Won’t start'))
    ws = run(ws, check(ws))
    expect(Object.values(ws.cases).at(-1)!.status).toBe('open')
    const later = { ...ws, now: ws.now + 7 * 1440 * MINUTE }
    expect(checkStatus(later, lagoon).state).toBe('due')
    expect(checkedWhen(later.now, checkStatus(later, lagoon).last!.date)).toBe('7 days ago')
  })

  it('returns a machine with a verified fault to service', () => {
    const ws = createSeed()
    const machine = ws.machines[`${lagoon}-w04`]
    expect(machineState(ws, machine)).toBe('out-of-service')
    const after = run(ws, check(ws, [{ machineId: machine.id, closeReports: true }]))
    expect(machineState(after, after.machines[machine.id])).toBe('available')
  })
})

describe('examples', () => {
  it('add history without touching the customer, the clock or notifications', () => {
    const ws = createSeed()
    addExamples(ws)
    expect(ws.now).toBe(createSeed().now)
    expect(ws.notifications).toEqual({})
    expect(Object.values(ws.reports).filter(isMine)).toHaveLength(0)
    expect(attentionRows(ws, Object.values(ws.cases))[0]).toMatchObject({ machineId: `${lagoon}-d02`, people: 7 })
    expect(Object.values(ws.reports).every((item) => item.createdAt <= ws.now)).toBe(true)
    expect(ws.cases['M-001'].status).toBe('open')
  })

  it('are added once to a save from before machine checks', async () => {
    const { decodeTeamWorkspace } = await import('../src/store')
    const { checks: _, ...old } = run(createSeed(), report([washer], 'Leakage'))
    const opened = decodeTeamWorkspace(old)!
    expect(Object.values(opened.reports).filter(isMine)).toHaveLength(1)
    expect(Object.keys(opened.checks).length).toBeGreaterThan(5)
    const again = decodeTeamWorkspace(opened)!
    expect(again.reports).toEqual(opened.reports)
  })
})
