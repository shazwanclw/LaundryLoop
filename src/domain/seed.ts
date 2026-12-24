import type {
  Counter,
  Cycle,
  Integration,
  IntegrationKind,
  Machine,
  MaintenanceCase,
  Owner,
  QueueTicket,
  Shop,
  WeeklyHours,
  Workspace,
} from './types'

export const MINUTE = 60_000
export const DEMO_START = Date.parse('2026-12-07T11:00:00+08:00')
export const DEMO_AFTER = Date.parse('2026-12-07T20:00:00+08:00')

export function weekly(open: string, close: string, days = [0, 1, 2, 3, 4, 5, 6]): WeeklyHours {
  return Object.fromEntries(days.map((day) => [day, { open, close }]))
}

const areas = ['Lagoon', 'Sunway Geo', 'PJS 11', 'PJS 9', 'South Quay', 'PJS 7']
const shopNames = [
  'Lagoon Loop Laundry',
  'Suds & Co. Studio',
  'PJS Spin House',
  'Awan Wash Room',
  'Mentari Laundry Lab',
  'Sunline Washworks',
  'Blue Basket PJS',
  'Canopy Wash Club',
  'Loop Laundry Geo',
  'Tropika Spin Room',
  'Rinse Ritual',
  'Teras Coin Laundry',
  'Ceria Wash Corner',
  'Daybreak Laundry',
  'Kapas Wash House',
  'Saffron Spin',
  'Hujan Laundry Room',
  'Lembayung Wash',
  'Hive Laundry Studio',
  'Penaga Spin',
  'Cobalt Washroom',
  'Rimba Laundrette',
  'Coral Cycle Laundry',
  'Pocket Wash Hub',
  'Meranti Laundry',
  'Selasih Washworks',
  'Bright Basin',
  'Clove Laundry Room',
  'Drift Wash House',
  'Biru Spin Studio',
]
const ownerNames = [
  'Loop Laundry Group',
  'Suds Studio Group',
  'Bandar Wash Services',
  'Mentari Laundry Co.',
  'Rinse Retail Group',
  'Blue Basket Group',
  'Canopy Laundry Co.',
  'Tropika Wash Group',
  'Hujan Laundry Co.',
  'Kapas Services',
  'Rimba Laundry Group',
  'Biru Wash Co.',
]
const kinds: IntegrationKind[] = ['Vendor API', 'QR controller', 'IoT retrofit']
const counterIndices = new Set([0, 1, 2, 4, 6, 9, 12, 20])
const twoDigits = (n: number) => String(n).padStart(2, '0')

function seedCounter(index: number): Counter {
  return {
    accepting: index !== 4,
    capacity: index === 2 ? 3 : 8,
    minutesPerHandover: index === 0 ? 5 : 4 + (index % 4),
    cutoffMinutes: 0,
    hours: weekly(index === 1 ? '12:00' : '09:00', '18:00', [1, 2, 3, 4, 5, 6]),
    services: [
      { id: 'wash-fold', name: 'Wash & fold', pricePerBag: 12 + (index % 3) * 2 },
      { id: 'dry-fold', name: 'Dry & fold', pricePerBag: 8 + (index % 3) },
    ],
  }
}

export function createSeed(): Workspace {
  const owners: Record<string, Owner> = Object.fromEntries(
    ownerNames.map((name, index) => {
      const id = `owner-${twoDigits(index + 1)}`
      return [id, { id, name }]
    }),
  )
  const shops: Record<string, Shop> = {}
  const integrations: Record<string, Integration> = {}
  const machines: Record<string, Machine> = {}
  const cycles: Record<string, Cycle> = {}

  for (const [index, name] of shopNames.entries()) {
    const id = ['loop-lagoon', 'suds-studio', 'pjs-spin'][index] ?? `shop-${twoDigits(index + 1)}`
    const area = areas[index % areas.length]
    const shop: Shop = {
      id,
      name,
      area,
      location: `${area}, Bandar Sunway`,
      ownerId: `owner-${twoDigits(index === 2 || index === 8 ? 1 : ((Math.floor(index / 3) + index) % 12) + 1)}`,
      distanceKm: index < 3 ? [0.3, 0.6, 0.9][index] : Math.round((0.7 + index * 0.091) * 10) / 10,
      x: index < 3 ? [30, 63, 46][index] : 9 + ((index * 19) % 82),
      y: index < 3 ? [34, 34, 58][index] : 12 + ((index * 29) % 76),
      hours: index % 6 === 5 ? weekly('12:00', '22:00') : weekly('00:00', '24:00'),
      payments:
        index % 3 === 0 ? ['QR', 'Coins'] : index % 3 === 1 ? ['QR', 'Card'] : ['Coins', 'Tokens'],
      amenities:
        index % 2 === 0
          ? ['Seating', 'Detergent dispenser', 'Step-free entry']
          : ['Seating', 'Detergent dispenser'],
      counter: counterIndices.has(index) ? seedCounter(index) : undefined,
    }
    shops[id] = shop
    integrations[id] = {
      shopId: id,
      kind: kinds[index % kinds.length],
      connected: index !== 14,
      lastSeen: DEMO_START - (index === 14 ? 18 : index % 4) * MINUTE,
    }

    for (const type of ['washer', 'dryer'] as const) {
      const count = type === 'washer' ? 6 + (index % 4) : 4 + (index % 3)
      for (let position = 1; position <= count; position++) {
        const machineId = `${id}-${type[0]}${twoDigits(position)}`
        const capacityKg =
          index === 0 && type === 'washer' && position === 1
            ? 12
            : [8, 10, 12, 16][(index + position - 1) % 4]
        const pattern = (position * 11 + index * 7 + (type === 'washer' ? 0 : 3)) % 10
        let state: Machine['state'] = pattern < 5 ? 'ready' : pattern < 9 ? 'running' : 'completed'
        if (index === 0 && type === 'washer') {
          if (position === 2) state = 'running'
          if (position === 3) state = 'completed'
          if (position === 4) state = 'fault'
          if ([1, 5, 6].includes(position)) state = 'ready'
        }
        if (index === 1 && type === 'washer' && position === 5) state = 'unconfirmed'
        const supportsTimer = index % 3 !== 2 || position % 3 === 0
        const machine: Machine = {
          id: machineId,
          shopId: id,
          type,
          capacityKg,
          state,
          supportsTimer,
          label: `${type === 'washer' ? 'Washer' : 'Dryer'} ${twoDigits(position)}`,
          price:
            type === 'washer'
              ? 4 + (capacityKg - 8) * 0.25 + (index % 3) * 0.5
              : 3 + (capacityKg - 8) * 0.2,
          updatedAt: integrations[id].lastSeen,
          supportsSession: index % 3 === 0 || (index % 3 === 1 && position % 2 === 0),
          supportsReadiness: index % 3 !== 2 || position % 2 === 0,
        }
        if (state === 'running') {
          const cycleId = `${machineId}-seed-cycle`
          const demoSession = machineId === 'loop-lagoon-w02'
          machine.cycleId = cycleId
          cycles[cycleId] = {
            id: cycleId,
            machineId,
            code: demoSession
              ? 'LOOP-4281'
              : `LOOP-${twoDigits(index + 1)}${type[0].toUpperCase()}${twoDigits(position)}`,
            startedAt: DEMO_START - (demoSession ? 22 : 6 + ((position * 3) % 18)) * MINUTE,
            endsAt: DEMO_START + (demoSession ? 8 : 10 + ((index * 7 + position * 3) % 26)) * MINUTE,
          }
        }
        machines[machineId] = machine
      }
    }
  }

  const tickets: Record<string, QueueTicket> = {}
  for (let index = 0; index < 5; index++) {
    const id = `Q-${String(index + 1).padStart(3, '0')}`
    const time = DEMO_START - (9 - index) * MINUTE
    tickets[id] = {
      id,
      shopId: index < 2 ? 'loop-lagoon' : 'pjs-spin',
      customerId: `guest-${index + 1}`,
      customerName: ['Afiq', 'Mira', 'Wei', 'Nora', 'Hana'][index],
      serviceId: 'wash-fold',
      serviceName: 'Wash & fold',
      bags: (index % 2) + 1,
      note: '',
      status: 'waiting',
      joinedAt: time,
      updatedAt: time,
    }
  }
  const faultTime = DEMO_START - 44 * MINUTE
  const cases: Record<string, MaintenanceCase> = {
    'M-001': {
      id: 'M-001',
      shopId: 'loop-lagoon',
      machineId: 'loop-lagoon-w04',
      category: 'Door error',
      description: 'The machine controller reported a door lock fault during start-up.',
      source: 'Telemetry',
      status: 'progress',
      priority: 'high',
      assignee: 'Technical team',
      createdAt: faultTime,
      restrictedSince: faultTime,
      downtimeMinutes: 0,
      timeline: [
        { at: faultTime, label: 'Fault verified', publicNote: 'This washer is out of service.' },
      ],
    },
    'M-002': {
      id: 'M-002',
      shopId: 'suds-studio',
      machineId: 'suds-studio-d02',
      category: 'Unusual noise',
      description: 'A dryer was reported to be unusually loud during the last cycle.',
      source: 'Operator',
      status: 'pending',
      priority: 'normal',
      assignee: '',
      createdAt: DEMO_START - 25 * MINUTE,
      downtimeMinutes: 0,
      timeline: [{ at: DEMO_START - 25 * MINUTE, label: 'Received' }],
    },
  }

  return {
    schemaVersion: 1,
    now: DEMO_START,
    clockMode: 'presentation',
    owners,
    shops,
    machines,
    integrations,
    cycles,
    cases,
    tickets,
    tracking: {},
    reports: {},
    orders: {},
    notifications: {},
    incidents: {
      'I-001': { id: 'I-001', shopId: 'shop-15', startedAt: integrations['shop-15'].lastSeen },
    },
    events: [],
    favourites: [],
    comparison: [],
    follows: [],
    preferences: {
      displayName: 'Alex',
      defaultArea: '',
      preferredType: 'any',
      alerts: { cycle: true, queue: true, maintenance: true, availability: true, integration: true, promo: true },
      remindBefore: 5,
    },
  }
}
