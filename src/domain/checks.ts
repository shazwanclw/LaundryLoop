import { createCase, isClosedCase, openCaseFor, record, release } from './maintenance'
import { nextId, rejected } from './mutations'
import { MINUTE } from './seed'
import { fmtDate, localMidnight, shopMachines } from './selectors'
import { recordMachine } from './simulation'
import type { CheckResult, Command, Machine, MachineCheck, Result, Workspace } from './types'

/** Days a check stays good for. After this the shop shows as due. */
export const CHECK_DAYS = 7

/** The day in Malaysia, as a date field writes it. */
export const dayOf = (at: number) => new Date(at + 8 * 60 * MINUTE).toISOString().slice(0, 10)
const dayStart = (date: string) => Date.parse(`${date}T00:00:00+08:00`)

export const daysSince = (now: number, date: string) =>
  Math.max(0, Math.round((localMidnight(now) - dayStart(date)) / (1440 * MINUTE)))

/** "today", "yesterday" or "3 days ago", then the date once that says more. */
export function checkedWhen(now: number, date: string) {
  const days = daysSince(now, date)
  if (days < 2) return days ? 'yesterday' : 'today'
  return days < 15 ? `${days} days ago` : `on ${fmtDate(dayStart(date))}`
}

export const checksAt = (ws: Workspace, shopId: string) =>
  Object.values(ws.checks)
    .filter((check) => check.shopId === shopId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)

/** What the shop's latest check said about one machine. */
export function machineCheck(ws: Workspace, machine: Pick<Machine, 'id' | 'shopId'>) {
  const check = checksAt(ws, machine.shopId)[0] as MachineCheck | undefined
  const result = check?.results.find((item) => item.machineId === machine.id)
  return check && result ? { check, result } : undefined
}

export const checkDate = (check: MachineCheck) => fmtDate(dayStart(check.date))

export type CheckState = 'today' | 'recent' | 'due' | 'never'

export function checkStatus(ws: Workspace, shopId: string): { state: CheckState; last?: MachineCheck; days: number } {
  const last = checksAt(ws, shopId)[0] as MachineCheck | undefined
  if (!last) return { state: 'never', days: Infinity }
  const days = daysSince(ws.now, last.date)
  return { state: days === 0 ? 'today' : days >= CHECK_DAYS ? 'due' : 'recent', last, days }
}

/** Open cases about a machine, which its next check can update or close. */
export const openCasesOn = (ws: Workspace, machineId: string) =>
  Object.values(ws.cases).filter((item) => item.machineId === machineId && !isClosedCase(item))

export function submitCheck(
  ws: Workspace,
  { shopId, date, by, results }: Extract<Command, { type: 'submit-check' }>,
  ownerId: string,
): Result {
  const shop = ws.shops[shopId]
  if (!shop || shop.ownerId !== ownerId) return rejected('Choose one of your own shops.')
  const name = by.trim()
  if (name.length < 2 || name.length > 60) return rejected('Enter who did the check.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dayStart(date)) || dayStart(date) > ws.now)
    return rejected('Choose today or an earlier date.')
  if (daysSince(ws.now, date) > CHECK_DAYS)
    return rejected(`Choose a date in the last ${CHECK_DAYS} days.`)
  const machines = shopMachines(ws, shopId)
  const answers = new Map(results.map((result) => [result.machineId, result]))
  if (answers.size !== results.length || results.length !== machines.length || machines.some(({ id }) => !answers.has(id)))
    return rejected('Mark every machine before you submit.')
  if (results.some((result) => !result.ok && (!result.category?.trim() || (result.note?.trim().length ?? 0) < 4)))
    return rejected('Say what is wrong with each machine that has a problem.')

  const saved = machines.map((machine): CheckResult => {
    const answer = answers.get(machine.id)!
    const open = openCasesOn(ws, machine.id)
    if (answer.ok) {
      if (!answer.closeReports) return { machineId: machine.id, ok: true }
      for (const item of open) {
        // A repair that now works is finished. A report that needed no repair is only closed.
        const repaired = item.status === 'progress' || item.status === 'verification'
        item.status = repaired ? 'resolved' : 'unconfirmed'
        item.closedAt = ws.now
        release(ws, item)
        record(ws, item, 'Working at the machine check', 'Staff tested this machine at the shop and it is working.')
      }
      if (machine.state === 'fault') recordMachine(ws, machine, 'ready', 'Checked at the shop · working', ws.now)
      return { machineId: machine.id, ok: true, closedCases: open.map((item) => item.id) }
    }
    const category = answer.category!.trim()
    const note = answer.note!.trim()
    const about = { shopId, machineId: machine.id }
    const item =
      openCaseFor(ws, about, category) ??
      createCase(ws, about, { category, description: note, source: 'Operator', priority: answer.usable ? 'normal' : 'high' })
    item.status = 'progress'
    if (!answer.usable && item.priority === 'normal') item.priority = 'high'
    if (!answer.usable) item.restrictedSince ??= ws.now
    else release(ws, item)
    record(
      ws,
      item,
      'Repair needed after machine check',
      answer.usable
        ? 'Staff checked the machine at the shop and are arranging a repair.'
        : 'Staff checked the machine at the shop and took it out of service until it is repaired.',
      note,
    )
    return { machineId: machine.id, ok: false, category, note, caseId: item.id }
  })
  const id = nextId('V', ws.checks)
  ws.checks[id] = { id, shopId, date, at: ws.now, by: name, results: saved }
  return { ok: true, id }
}
