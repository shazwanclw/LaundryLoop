export type Role = 'customer' | 'operator' | 'admin'
export type MachineType = 'washer' | 'dryer'
export type MachineState = 'available' | 'in-use' | 'cycle-finished' | 'out-of-service' | 'unknown'
export type TelemetryState = 'ready' | 'running' | 'completed' | 'fault' | 'unconfirmed'
export type IntegrationKind = 'Vendor API' | 'QR controller' | 'IoT retrofit'
export type Priority = 'normal' | 'high' | 'urgent'
export type CaseStatus =
  | 'pending'
  | 'investigating'
  | 'progress'
  | 'verification'
  | 'resolved'
  | 'duplicate'
  | 'unconfirmed'
export type TicketStatus = 'waiting' | 'called' | 'serving' | 'handed-over' | 'cancelled' | 'no-show'
export type OrderStatus = 'received' | 'washing' | 'drying' | 'ready' | 'collected'
export type CounterState = 'open' | 'closed' | 'paused' | 'full' | 'cutoff'
export type Category = 'cycle' | 'availability' | 'queue' | 'maintenance' | 'integration' | 'promo'

export interface DayHours {
  open: string
  close: string
}
export type WeeklyHours = Partial<Record<number, DayHours>>
export interface CounterService {
  id: string
  name: string
  pricePerBag: number
}
export interface Counter {
  hours: WeeklyHours
  accepting: boolean
  capacity: number
  minutesPerHandover: number
  cutoffMinutes: number
  services: CounterService[]
}
export interface Owner {
  id: string
  name: string
}
export interface Shop {
  id: string
  name: string
  ownerId: string
  area: string
  location: string
  distanceKm: number
  x: number
  y: number
  hours: WeeklyHours
  payments: string[]
  amenities: string[]
  counter?: Counter
}
export interface Integration {
  shopId: string
  kind: IntegrationKind
  connected: boolean
  lastSeen: number
}
export interface Machine {
  id: string
  shopId: string
  label: string
  type: MachineType
  capacityKg: number
  price: number
  state: TelemetryState
  updatedAt: number
  supportsTimer: boolean
  supportsReadiness: boolean
  cycleId?: string
}
export interface Cycle {
  id: string
  machineId: string
  startedAt: number
  endsAt: number
  finishedAt?: number
}
/** A machine the customer added to My Laundry. */
export interface Tracking {
  id: string
  machineId: string
  /** 'verified' follows the machine itself. 'reminder' is a plain timer from an older save. */
  kind: 'verified' | 'reminder'
  /** Missing until the machine starts a cycle. */
  cycleId?: string
  startedAt: number
  endsAt: number
  completedAt?: number
  stoppedAt?: number
  /** Tell the customer when the cycle ends. */
  alerts: boolean
  /** This laundry's own choices. Missing ones follow the customer's usual choices. */
  reminders?: number[]
  push?: boolean
  sound?: boolean
  /** One warning, from saves made before several could be picked. */
  remindBefore?: number
  /** A reminder at a time the customer picked. Cleared once it is sent. */
  remindAt?: number
}
/** A part of a shop, other than a machine, that can have a problem. */
export type PlaceId = 'payment' | 'cleanliness' | 'power' | 'water' | 'counter' | 'other'
export interface FaultReport {
  id: string
  /** Missing when the report is about a place in the shop. */
  machineId?: string
  place?: PlaceId
  shopId: string
  caseId: string
  category: string
  description: string
  photo?: string
  createdAt: number
  /** Who sent it. Missing in older saves, where every report is the customer's own. */
  reporterId?: string
  reporterName?: string
}
export interface CaseEvent {
  at: number
  label: string
  note?: string
  publicNote?: string
}
export interface MaintenanceCase {
  id: string
  shopId: string
  /** Missing when the case is about a place in the shop. */
  machineId?: string
  place?: PlaceId
  category: string
  description: string
  source: 'Customer' | 'Operator' | 'Telemetry'
  status: CaseStatus
  priority: Priority
  assignee: string
  createdAt: number
  closedAt?: number
  restrictedSince?: number
  downtimeMinutes: number
  linkedCaseId?: string
  timeline: CaseEvent[]
}
export interface CheckResult {
  machineId: string
  ok: boolean
  category?: string
  note?: string
  caseId?: string
  /** Reports the owner closed because the machine works. */
  closedCases?: string[]
}
/** A visit where the owner looked at every machine in a shop. */
export interface MachineCheck {
  id: string
  shopId: string
  /** The day of the visit. */
  date: string
  /** When it was submitted. */
  at: number
  by: string
  results: CheckResult[]
}
export interface QueueTicket {
  id: string
  shopId: string
  customerId: string
  customerName: string
  serviceId: string
  serviceName: string
  bags: number
  note: string
  status: TicketStatus
  joinedAt: number
  updatedAt: number
  calledAt?: number
  reason?: string
  orderId?: string
}
export interface DropOffOrder {
  id: string
  ticketId: string
  shopId: string
  customerId: string
  serviceName: string
  bags: number
  status: OrderStatus
  createdAt: number
  updatedAt: number
}
export interface Notification {
  id: string
  role: Role
  category: Category
  shopId?: string
  title: string
  body: string
  href: string
  createdAt: number
  read: boolean
  /** How to deliver it besides the list. Missing in older saves. */
  push?: boolean
  sound?: boolean
}
export interface Incident {
  id: string
  shopId: string
  startedAt: number
  acknowledgedAt?: number
  resolvedAt?: number
}
export interface MachineEvent {
  id: string
  machineId: string
  at: number
  state: TelemetryState
  label: string
}
export interface Preferences {
  displayName: string
  defaultArea: string
  preferredType: 'any' | MachineType
  /** A category is on unless it is set to false, so older saves get new kinds of notification. */
  alerts: Partial<Record<Category, boolean>>
  /** Minutes before a cycle ends to send a reminder, for laundry without its own choice. */
  reminders?: number[]
  /** Also show notifications on the device. Off unless the customer turns it on. */
  push?: boolean
  /** Play a sound with each notification. On unless the customer turns it off. */
  sound?: boolean
  /** One warning, from saves made before several could be picked. */
  remindBefore?: number
}
/** When and how laundry reminders reach the customer. */
export interface AlertSettings {
  reminders: number[]
  push: boolean
  sound: boolean
}
export interface Workspace {
  schemaVersion: 1
  now: number
  clockMode: 'presentation' | 'auto'
  clockDriverId?: string
  owners: Record<string, Owner>
  shops: Record<string, Shop>
  machines: Record<string, Machine>
  integrations: Record<string, Integration>
  cycles: Record<string, Cycle>
  tracking: Record<string, Tracking>
  reports: Record<string, FaultReport>
  cases: Record<string, MaintenanceCase>
  checks: Record<string, MachineCheck>
  tickets: Record<string, QueueTicket>
  orders: Record<string, DropOffOrder>
  notifications: Record<string, Notification>
  incidents: Record<string, Incident>
  events: MachineEvent[]
  favourites: string[]
  comparison: string[]
  follows: string[]
  preferences: Preferences
}
export type Result = { ok: true; id?: string; ids?: string[] } | { ok: false; error: string }

export type Command =
  | { type: 'toggle-favourite'; shopId: string }
  | { type: 'toggle-comparison'; shopId: string }
  | { type: 'clear-comparison' }
  | { type: 'toggle-follow'; machineId: string }
  | { type: 'add-laundry'; machineId: string }
  | {
      type: 'laundry-alerts'
      id: string
      alerts?: boolean
      /** Minutes from now, or null to turn the reminder off. */
      remindIn?: number | null
    }
  | { type: 'stop-tracking'; id: string }
  /** About one or more machines, or about a place in the shop. */
  | {
      type: 'submit-report'
      shopId: string
      machineIds: string[]
      place?: PlaceId
      category: string
      description: string
      photo?: string
    }
  | {
      type: 'submit-check'
      shopId: string
      date: string
      by: string
      results: {
        machineId: string
        ok: boolean
        /** What is wrong, for a machine with a problem. */
        category?: string
        note?: string
        /** Whether customers can still use a machine with a problem. */
        usable?: boolean
        /** Close the open reports about a machine that works. */
        closeReports?: boolean
      }[]
    }
  | {
      type: 'create-case'
      machineId: string
      category: string
      description: string
      priority?: Priority
    }
  | {
      type: 'case-action'
      caseId: string
      action:
        | 'investigate'
        | 'confirm'
        | 'restrict'
        | 'repair'
        | 'pass'
        | 'fail'
        | 'unconfirmed'
        | 'duplicate'
      note?: string
      priority?: Priority
      assignee?: string
      linkedCaseId?: string
    }
  | { type: 'join-queue'; shopId: string; serviceId: string; bags: number; note?: string }
  | { type: 'cancel-own-ticket'; id: string }
  | {
      type: 'queue-action'
      shopId: string
      action: 'call-next' | 'start' | 'handover' | 'no-show' | 'cancel'
      ticketId?: string
      reason?: string
    }
  | { type: 'advance-order'; orderId: string }
  | { type: 'set-counter-intake'; shopId: string; accepting: boolean }
  | { type: 'save-counter'; shopId: string; counter: Counter }
  | {
      type: 'save-shop'
      shopId: string
      updates: Pick<Shop, 'name' | 'location' | 'payments' | 'hours'>
    }
  | { type: 'save-preferences'; preferences: Preferences }
  /** With a laundry id only that laundry changes. Without one, laundry added from now on does. */
  | { type: 'save-alert-settings'; settings: AlertSettings; laundryId?: string }
  | { type: 'read-notification'; role: Role; id: string }
  | { type: 'read-all'; role: Role }
  | { type: 'advance-time'; minutes: number }
  | { type: 'set-clock-mode'; mode: Workspace['clockMode'] }
  | { type: 'set-demo-time'; preset: 'office' | 'after' }
  | { type: 'set-integration'; shopId: string; connected: boolean }
  | { type: 'acknowledge-incident'; id: string }
  | {
      type: 'simulate-machine'
      machineId: string
      action: 'start' | 'finish' | 'ready' | 'fault'
      durationMinutes?: number
    }
  | { type: 'add-queue-guest'; shopId: string }
  | {
      type: 'onboard-shop'
      name: string
      ownerId: string
      area: string
      integration: IntegrationKind
      machines: Pick<Machine, 'type' | 'capacityKg' | 'price'>[]
    }
