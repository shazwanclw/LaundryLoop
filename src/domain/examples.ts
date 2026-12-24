import { dayOf, submitCheck } from './checks'
import { addReport, isClosedCase, updateCase } from './maintenance'
import { MINUTE } from './seed'
import { shopMachines } from './selectors'
import type { PlaceId, Workspace } from './types'

const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Hours ago, who, where, which machine or place, what, and in their words. */
type Sample = [number, string, string, string | { place: PlaceId }, string, string]

const samples: Sample[] = [
  [150, 'Hakim', 'pjs-spin', 'w06', 'Water not draining', 'My clothes were sitting in water when the cycle ended.'],
  [148, 'Priya', 'pjs-spin', 'w06', 'Water not draining', 'It would not drain, so I had to wring everything by hand.'],
  [132, 'Farid', 'loop-lagoon', 'w01', 'Won’t start', 'The start button did nothing, on two different cycles.'],
  [129, 'Kumar', 'loop-lagoon', 'w01', 'Took payment but didn’t start', 'It took my coins and stayed on the price screen.'],
  [76, 'Wei Ling', 'loop-lagoon', { place: 'cleanliness' }, 'Rubbish not cleared', 'The bin next to the folding table is full.'],
  [52, 'Daniel', 'loop-lagoon', 'd01', 'Door stuck or won’t lock', 'The door needed a few tries before it closed.'],
  [31, 'Siti', 'shop-09', 'w02', 'Water leaking', 'There was a puddle in front of the washer.'],
  [29, 'Jia Hao', 'shop-09', 'w02', 'Water leaking', 'Water drips from the bottom of the door during the spin.'],
  [27, 'Nadia', 'pjs-spin', 'd04', 'Loud noise or shaking', 'It rattles loudly for the whole cycle.'],
  [22, 'Kumar', 'loop-lagoon', 'd03', 'Loud noise or shaking', 'It knocks every time the drum turns.'],
  [20, 'Aisyah', 'loop-lagoon', 'd02', 'Dryer not hot enough', 'I ran it twice and my towels were still damp.'],
  [17, 'Wei Ling', 'loop-lagoon', 'd02', 'Clothes still wet after drying', 'A full cycle, and my jeans were still wet.'],
  [16, 'Kumar', 'pjs-spin', 'w03', 'Took payment but didn’t start', 'I paid with coins and nothing happened.'],
  [15, 'Aisyah', 'loop-lagoon', 'd02', 'Dryer not hot enough', 'I tried it again this evening and it still only blows cool air.'],
  [14, 'Farid', 'loop-lagoon', { place: 'payment' }, 'QR or card payment not working', 'The QR page kept loading, so I had to use coins.'],
  [13, 'Hakim', 'pjs-spin', 'w03', 'Won’t start', 'The display lights up but the start button does nothing.'],
  [11, 'Siti', 'loop-lagoon', 'w05', 'Water not draining', 'There was still water in the drum when it finished.'],
  [9, 'Nadia', 'loop-lagoon', 'd02', 'Dryer not hot enough', 'My bedsheets were still damp after 40 minutes.'],
  [7, 'Jia Hao', 'loop-lagoon', 'w05', 'Water not draining', 'My clothes came out soaking wet.'],
  [6, 'Priya', 'loop-lagoon', 'd02', 'Dryer not hot enough', 'The air coming out is barely warm.'],
  [5, 'Siti', 'shop-09', { place: 'cleanliness' }, 'Rubbish not cleared', 'The bin near the dryers is overflowing.'],
  [4, 'Jia Hao', 'pjs-spin', 'w03', 'Took payment but didn’t start', 'It took RM 5 and stayed on the first screen.'],
  [3.5, 'Nadia', 'loop-lagoon', { place: 'payment' }, 'QR or card payment not working', 'The payment failed three times.'],
  [3, 'Daniel', 'loop-lagoon', 'd02', 'Clothes still wet after drying', 'I had to pay for a second cycle.'],
  [2.5, 'Hakim', 'loop-lagoon', 'd02', 'Loud noise or shaking', 'There is a grinding sound when the drum turns.'],
  [2, 'Farid', 'loop-lagoon', 'd02', 'Dryer not hot enough', 'I waited a full cycle and nothing was dry.'],
  [2, 'Kumar', 'shop-10', 'w01', 'Won’t start', 'The door locks, then it unlocks again after a few seconds.'],
]

/** Hours ago, where, and which machine or place was fixed. */
const fixes: [number, string, string | { place: PlaceId }][] = [
  [121, 'pjs-spin', 'w06'],
  [118, 'loop-lagoon', 'w01'],
  [70, 'loop-lagoon', { place: 'cleanliness' }],
]

/** Days ago, which shop, and who did the check. */
const visits: [number, string, string][] = [
  [16, 'loop-lagoon', 'Razak'],
  [9, 'loop-lagoon', 'Razak'],
  [9, 'pjs-spin', 'Mei Yee'],
  [8, 'shop-09', 'Razak'],
  [4, 'shop-10', 'Mei Yee'],
  [1, 'loop-lagoon', 'Razak'],
  [0, 'shop-09', 'Mei Yee'],
]

/** Earlier reports and machine checks, so a new workspace does not start out empty. */
export function addExamples(ws: Workspace) {
  ws.checks ??= {}
  const { now, notifications } = ws
  // These are past events, so they must not arrive as new notifications.
  ws.notifications = {}
  const steps: { at: number; run: () => void }[] = []

  for (const [hours, name, shopId, about, category, description] of samples) {
    const machineIds = typeof about === 'string' ? [`${shopId}-${about}`] : []
    if (!ws.shops[shopId] || machineIds.some((id) => !ws.machines[id])) continue
    steps.push({
      at: now - hours * HOUR,
      run: () =>
        void addReport(
          ws,
          {
            type: 'submit-report',
            shopId,
            machineIds,
            place: typeof about === 'string' ? undefined : about.place,
            category,
            description,
          },
          { id: `guest-${name.toLowerCase().replace(' ', '-')}`, name },
        ),
    })
  }

  const check = (days: number, shopId: string, by: string) => {
    const shop = ws.shops[shopId]
    if (!shop) return
    // On the day itself the visit was a little earlier, so today's check is never in the future.
    const at = days ? now - days * DAY : now - 5 * MINUTE
    steps.push({
      at,
      run: () => {
        const leaking = shopId === 'shop-09' && days === 0 ? 'shop-09-w02' : ''
        const fine = shopId === 'loop-lagoon' && days === 1 ? 'loop-lagoon-d01' : ''
        submitCheck(
          ws,
          {
            type: 'submit-check',
            shopId,
            date: dayOf(at),
            by,
            results: shopMachines(ws, shopId).map(({ id: machineId }) =>
              machineId === leaking
                ? {
                    machineId,
                    ok: false,
                    category: 'Water leaking',
                    note: 'The door seal is torn. A new one is ordered.',
                    usable: false,
                  }
                : { machineId, ok: true, closeReports: machineId === fine },
            ),
          },
          shop.ownerId,
        )
      },
    })
  }
  for (const [days, shopId, by] of visits) check(days, shopId, by)
  const checked = new Set(visits.map(([, shopId]) => shopId))
  Object.values(ws.shops).forEach((shop, index) => {
    if (!checked.has(shop.id) && index % 5 !== 4) check(index % 6, shop.id, ['Amir', 'Li Wen', 'Suresh'][index % 3])
  })

  for (const [hours, shopId, about] of fixes)
    steps.push({
      at: now - hours * HOUR,
      run: () => {
        const item = Object.values(ws.cases).find(
          (entry) =>
            entry.shopId === shopId &&
            !isClosedCase(entry) &&
            (typeof about === 'string' ? entry.machineId === `${shopId}-${about}` : entry.place === about.place),
        )
        if (item) updateCase(ws, { type: 'close-reports', caseId: item.id }, ws.shops[shopId].ownerId)
      },
    })

  for (const { at, run } of steps.sort((a, b) => a.at - b.at)) {
    ws.now = at
    run()
  }
  ws.now = now
  ws.notifications = notifications
}
