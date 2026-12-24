import type { MachineType, PlaceId, Shop } from './types'

/** Problems that likely share one cause. Reports of the same kind about the same machine are grouped. */
export type IssueKind = 'danger' | 'start' | 'heat' | 'water' | 'door' | 'noise' | 'other'

export const issueKinds: Record<IssueKind, string> = {
  danger: 'Smoke or electrical',
  start: 'Not starting',
  heat: 'Not drying',
  water: 'Water',
  door: 'Door',
  noise: 'Noise',
  other: 'Something else',
}

interface Issue {
  label: string
  kind: IssueKind
}

const OTHER = 'Another problem'

const machineIssues: (Issue & { only?: MachineType })[] = [
  { label: 'Not working at all', kind: 'start' },
  { label: 'Won’t start', kind: 'start' },
  { label: 'Took payment but didn’t start', kind: 'start' },
  { label: 'Stopped in the middle of a cycle', kind: 'start' },
  { label: 'Dryer not hot enough', kind: 'heat', only: 'dryer' },
  { label: 'Clothes still wet after drying', kind: 'heat', only: 'dryer' },
  { label: 'Water leaking', kind: 'water', only: 'washer' },
  { label: 'Water not draining', kind: 'water', only: 'washer' },
  { label: 'No water coming in', kind: 'water', only: 'washer' },
  { label: 'Clothes not clean after washing', kind: 'other', only: 'washer' },
  { label: 'Door stuck or won’t lock', kind: 'door' },
  { label: 'Loud noise or shaking', kind: 'noise' },
  { label: 'Smoke, sparks or burning smell', kind: 'danger' },
  { label: OTHER, kind: 'other' },
]

/** Parts of a shop a customer can report that are not a machine. */
export const reportPlaces: Record<PlaceId, { label: string; issues: Issue[] }> = {
  payment: {
    label: 'Payment machine or QR',
    issues: [
      { label: 'QR or card payment not working', kind: 'other' },
      { label: 'Coins or tokens stuck', kind: 'other' },
      { label: 'Charged twice', kind: 'other' },
      { label: 'No change given', kind: 'other' },
      { label: OTHER, kind: 'other' },
    ],
  },
  cleanliness: {
    label: 'Cleanliness',
    issues: [
      { label: 'Dirty floor or tables', kind: 'other' },
      { label: 'Rubbish not cleared', kind: 'other' },
      { label: 'Bad smell', kind: 'other' },
      { label: 'Insects or pests', kind: 'other' },
      { label: OTHER, kind: 'other' },
    ],
  },
  power: {
    label: 'Lights, power or fan',
    issues: [
      { label: 'Lights not working', kind: 'other' },
      { label: 'No electricity', kind: 'other' },
      { label: 'Fan or air-con not working', kind: 'other' },
      { label: 'Exposed wire or sparks', kind: 'danger' },
      { label: OTHER, kind: 'other' },
    ],
  },
  water: {
    label: 'Water or pipes',
    issues: [
      { label: 'Water on the floor', kind: 'water' },
      { label: 'Leaking pipe or tap', kind: 'water' },
      { label: 'No water in the shop', kind: 'water' },
      { label: OTHER, kind: 'other' },
    ],
  },
  counter: {
    label: 'Drop-off counter',
    issues: [
      { label: 'Nobody at the counter', kind: 'other' },
      { label: 'Laundry missing or mixed up', kind: 'other' },
      { label: 'Laundry not ready on time', kind: 'other' },
      { label: OTHER, kind: 'other' },
    ],
  },
  other: {
    label: 'Something else in the shop',
    issues: [
      { label: 'Detergent dispenser empty or broken', kind: 'other' },
      { label: 'Broken seat, table or basket', kind: 'other' },
      { label: 'Shop closed during opening hours', kind: 'other' },
      { label: 'I don’t feel safe here', kind: 'other' },
      { label: OTHER, kind: 'other' },
    ],
  },
}

/** Only shops with a staffed counter can have a counter problem. */
export const placesAt = (shop: Shop) =>
  (Object.keys(reportPlaces) as PlaceId[]).filter((place) => place !== 'counter' || shop.counter)

/** The problems to choose from. With washers and dryers together, only those that fit both. */
export function issuesFor(about: PlaceId | MachineType[]): string[] {
  if (typeof about === 'string') return reportPlaces[about].issues.map((issue) => issue.label)
  return machineIssues
    .filter((issue) => !issue.only || about.every((type) => type === issue.only))
    .map((issue) => issue.label)
}

const known = new Map(
  [...machineIssues, ...Object.values(reportPlaces).flatMap((place) => place.issues)].map((issue) => [
    issue.label,
    issue.kind,
  ]),
)

/** Also reads categories from older saves and ones staff typed themselves. */
export function issueKind(category: string): IssueKind {
  const exact = known.get(category)
  if (exact) return exact
  if (/hazard|smoke|electric|burn|spark/i.test(category)) return 'danger'
  if (/door|latch|lock/i.test(category)) return 'door'
  if (/leak|water|drain/i.test(category)) return 'water'
  if (/noise|loud|shak/i.test(category)) return 'noise'
  if (/heat|hot|wet|dry/i.test(category)) return 'heat'
  if (/start|power|controller|not working/i.test(category)) return 'start'
  return 'other'
}

/** Whether two reports about the same machine or place are the same problem. */
export function sameProblem(a: string, b: string) {
  if (a === OTHER || b === OTHER || a === 'Other' || b === 'Other') return false
  const kind = issueKind(a)
  return kind === 'other' ? a === b : kind === issueKind(b)
}
