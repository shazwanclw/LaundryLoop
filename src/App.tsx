import {
  Bell,
  Building2,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock3,
  Compass,
  House,
  ListOrdered,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  PackageCheck,
  Settings,
  SlidersHorizontal,
  Store,
  UsersRound,
  WashingMachine,
  Wifi,
  ClipboardCheck,
  Flag,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ComponentType } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { customerActivity } from './domain/activity'
import { ageLabel, fmtTime, scopedNotifications } from './domain/selectors'
import type { Category, Role } from './domain/types'
import { Compare, CustomerOverview, Explore, ShopDetail } from './pages/Discovery'
import { useDelivery } from './delivery'
import { NotificationSettings } from './pages/NotificationSettings'
import { SignIn } from './pages/SignIn'
import { accountHome, businessShops, logOut, useAccount } from './account'
import { useWorkspace } from './store'
import { CloudSaveStatus } from './team/CloudPersistence'
import { Select } from './Select'
import { ActionLink, Badge, Button, compactNavigation, Cover, Dialog, EmptyState, Field, PageHeader, Panel, useMediaQuery } from './ui'
import { useKept, useRememberedScroll } from './visits'

function lazyPage<Name extends string>(load: () => Promise<Record<Name, ComponentType>>, name: Name) {
  return lazy(async () => ({ default: (await load())[name] }))
}

const admin = () => import('./pages/Admin')
const activity = () => import('./pages/CustomerActivity')
const operator = () => import('./pages/Operator')
const analytics = () => import('./pages/Analytics')
const AdminAlerts = lazyPage(admin, 'AdminAlerts')
const AdminControls = lazyPage(admin, 'AdminControls')
const AdminDirectory = lazyPage(admin, 'AdminDirectory')
const AdminIntegrations = lazyPage(admin, 'AdminIntegrations')
const AdminOverview = lazyPage(admin, 'AdminOverview')
const AdminUsers = lazyPage(admin, 'AdminUsers')
const CustomerMachine = lazyPage(activity, 'CustomerMachine')
const DropOffDetail = lazyPage(activity, 'DropOffDetail')
const DropOffServices = lazyPage(activity, 'DropOffServices')
const MyLaundry = lazyPage(activity, 'MyLaundry')
const MyQueue = lazyPage(activity, 'MyQueue')
const NewReport = lazyPage(() => import('./pages/ReportForm'), 'NewReport')
const Reports = lazyPage(activity, 'Reports')
const OperatorBranches = lazyPage(operator, 'OperatorBranches')
const OperatorChecks = lazyPage(operator, 'OperatorChecks')
const OperatorNewCheck = lazyPage(operator, 'OperatorNewCheck')
const OperatorCheckDetail = lazyPage(operator, 'OperatorCheckDetail')
const OperatorHours = lazyPage(operator, 'OperatorHours')
const OperatorIntegrations = lazyPage(operator, 'OperatorIntegrations')
const OperatorMachines = lazyPage(operator, 'OperatorMachines')
const OperatorMaintenance = lazyPage(operator, 'OperatorMaintenance')
const OperatorOrders = lazyPage(operator, 'OperatorOrders')
const OperatorOverview = lazyPage(operator, 'OperatorOverview')
const OperatorQueues = lazyPage(operator, 'OperatorQueues')
const OperatorSettings = lazyPage(operator, 'OperatorSettings')
const OperatorAnalytics = lazyPage(analytics, 'OperatorAnalytics')

interface NavItem {
  label: string
  route: string
  icon: LucideIcon
  /** Other pages that belong to this section, so it stays highlighted while the user works there. */
  also?: string[]
}

const inSection = (pathname: string, role: Role, item: Pick<NavItem, 'route' | 'also'>) =>
  [item.route, ...(item.also ?? [])].some(
    (route) => pathname === `/${role}/${route}` || pathname.startsWith(`/${role}/${route}/`),
  )

/** Count of in-progress items shown on My Laundry wherever the customer is. */
function ActivityCount({ route }: { route: string }) {
  const ws = useWorkspace((state) => state.ws)
  if (route !== 'my-laundry') return null
  const { count } = customerActivity(ws)
  return count ? (
    <span className="nav-count" aria-label={`${count} in progress`}>
      {count}
    </span>
  ) : null
}
const menus: Record<Role, { label: string; items: NavItem[] }[]> = {
  customer: [
    {
      label: 'Laundry',
      items: [
        { label: 'Home', route: 'overview', icon: House },
        { label: 'Find laundry', route: 'explore', also: ['laundromats', 'compare'], icon: Compass },
        { label: 'Drop-off', route: 'drop-off', icon: Store },
      ],
    },
    {
      label: 'Yours',
      items: [
        { label: 'My Laundry', route: 'my-laundry', also: ['my-queue', 'reports'], icon: PackageCheck },
      ],
    },
  ],
  operator: [
    {
      label: 'Operations',
      items: [
        { label: 'Overview', route: 'overview', icon: House },
        { label: 'Machines', route: 'machines', icon: WashingMachine },
        { label: 'Reports', route: 'maintenance', icon: Flag },
        { label: 'Machine check', route: 'checks', icon: ClipboardCheck },
        { label: 'Counter queue', route: 'queues', icon: ListOrdered },
        { label: 'Drop-off orders', route: 'drop-off-orders', icon: PackageCheck },
        { label: 'Usage analytics', route: 'analytics', icon: ChartNoAxesCombined },
      ],
    },
    {
      label: 'Your business',
      items: [
        { label: 'Branches', route: 'branches', icon: Building2 },
        { label: 'Integrations', route: 'integrations', icon: Wifi },
      ],
    },
  ],
  admin: [
    {
      label: 'Network',
      items: [
        { label: 'Overview', route: 'overview', icon: House },
        { label: 'Integrations', route: 'integrations', icon: Wifi },
        { label: 'Laundromats', route: 'laundromats', icon: Store },
        { label: 'Technical Alerts', route: 'alerts', icon: CircleAlert },
        { label: 'Owners', route: 'users', icon: UsersRound },
      ],
    },
    {
      label: 'System',
      items: [{ label: 'System Controls', route: 'controls', icon: SlidersHorizontal }],
    },
  ],
}
const homes: Record<Role, string> = {
  customer: '/customer/overview',
  operator: '/operator/overview',
  admin: '/admin/overview',
}
const roleLabels: Record<Role, string> = {
  customer: 'Customer',
  operator: 'Business owner',
  admin: 'Administrator',
}
const categoryLabels: Record<Category, string> = {
  cycle: 'Cycle',
  availability: 'Availability',
  queue: 'Queue',
  maintenance: 'Reports',
  integration: 'Integration',
  promo: 'Offers and tips',
}

function NavItems({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  const location = useLocation()
  const oneShop = useBusinessShops().length === 1
  const carriesDiscoveryFilters = location.pathname === '/customer/explore'
  return (
    <>
      {menus[role].map((section) => (
        <div className="nav-section" key={section.label}>
          {role !== 'customer' && <p className="nav-section-title">{section.label}</p>}
          {section.items.map((item) => {
            const { icon: Icon, route } = item
            const label = route === 'branches' && oneShop ? 'Your shop' : item.label
            const filters =
              carriesDiscoveryFilters && route === 'explore' ? location.search : ''
            const current = inSection(location.pathname, role, item)
            return (
              <Link
                key={route}
                to={`/${role}/${route}${filters}`}
                className={`sidebar-link${current ? ' active' : ''}`}
                aria-current={current ? 'page' : undefined}
                onClick={onNavigate}
              >
                <Icon size={19} strokeWidth={1.85} aria-hidden="true" />
                {label}
                {role === 'customer' && <ActivityCount route={route} />}
              </Link>
            )
          })}
        </div>
      ))}
    </>
  )
}

/** The shops the business account may see. */
function useBusinessShops() {
  const ws = useWorkspace((state) => state.ws)
  const ownerId = useWorkspace((state) => state.ownerId)
  const account = useAccount((state) => state.account)
  return businessShops(ws, ownerId, account)
}

function useNotifications(role: Role) {
  const ws = useWorkspace((state) => state.ws)
  const ownerId = useWorkspace((state) => state.ownerId)
  const shops = useBusinessShops()
  return scopedNotifications(ws, role, ownerId).filter(
    (item) => role !== 'operator' || shops.some((shop) => shop.id === item.shopId),
  )
}

/** Log out, or Log in for a guest in the customer app. */
function AccountLink({ role }: { role: Role }) {
  const guest = useAccount((state) => state.account?.kind === 'guest')
  return guest && role === 'customer' ? (
    <Link to="/login" className="sidebar-link">
      <LogIn size={19} aria-hidden="true" />
      Log in
    </Link>
  ) : (
    <button type="button" className="sidebar-link" onClick={logOut}>
      <LogOut size={19} aria-hidden="true" />
      Log out
    </button>
  )
}

function Notifications({ role }: { role: Role }) {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const [unreadOnly, setUnreadOnly] = useKept('unread', false)
  const [category, setCategory] = useKept('category', 'all')
  const all = useNotifications(role)
  const unread = all.filter((item) => !item.read).length
  const items = all.filter(
    (item) => (!unreadOnly || !item.read) && (category === 'all' || item.category === category),
  )
  const heading = (
    <PageHeader
      title="Notifications"
      description={
        role === 'customer'
          ? 'Your cycles, queue turns and reports.'
          : 'Updates from the LaundryLoop workspace.'
      }
      actions={
        <>
          {role === 'customer' && (
            <ActionLink to="/customer/notifications/customise">
              Customise notifications
            </ActionLink>
          )}
          {(unread > 0 || role !== 'customer') && (
            <Button onClick={() => dispatch({ type: 'read-all', role })} disabled={!unread}>
              Mark all read
            </Button>
          )}
        </>
      }
    />
  )
  return (
    <div className="stack">
      {role === 'customer' ? <Cover>{heading}</Cover> : heading}
      <Panel>
        <div className="split filter-toolbar">
          <div className="segmented" aria-label="Read status">
            <Button
              variant={unreadOnly ? 'ghost' : 'secondary'}
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </Button>
            <Button
              variant={unreadOnly ? 'secondary' : 'ghost'}
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
            >
              Unread · {unread}
            </Button>
          </div>
          <Select
            aria-label="Notification category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">All categories</option>
            {Object.entries(categoryLabels)
              .filter(([id]) => (role === 'customer' ? id !== 'integration' : id !== 'promo'))
              .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {items.length ? (
          <ul className="notification-list">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  to={item.href}
                  onClick={() => dispatch({ type: 'read-notification', role, id: item.id })}
                  className={item.read ? '' : 'unread'}
                >
                  <span className="notification-icon">
                    <Bell size={19} aria-hidden="true" />
                  </span>
                  <span className="notification-content">
                    <strong>{item.title}</strong>
                    <span>{item.body}</span>
                  </span>
                  <span className="notification-meta">
                    <Badge tone={item.read ? 'neutral' : 'gold'}>
                      {item.read ? categoryLabels[item.category] : 'Unread'}
                    </Badge>
                    <small>{ageLabel(ws.now, item.createdAt)}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={all.length ? 'No matching notifications' : 'You’re all caught up'}
            description="Cycle, queue and report updates will appear here when they arrive."
            icon={<Bell size={25} />}
          />
        )}
      </Panel>
    </div>
  )
}

function CustomerSettings() {
  const ws = useWorkspace((state) => state.ws)
  const dispatch = useWorkspace((state) => state.dispatch)
  const flash = useWorkspace((state) => state.flash)
  const [preferences, setPreferences] = useState(ws.preferences)
  const [error, setError] = useState('')
  const areas = [...new Set(Object.values(ws.shops).map((shop) => shop.area))].sort()
  return (
    <div className="stack">
      <Cover>
        <PageHeader title="Settings" description="Personalise your search and notifications." />
      </Cover>
      <Link className="settings-link" to="/customer/notifications/customise">
        <Bell size={21} aria-hidden="true" />
        <span>
          <strong>Customise notifications</strong>
          <small>Reminder times, device pop-ups, sound and types</small>
        </span>
        <ChevronRight size={20} aria-hidden="true" />
      </Link>
      <Panel className="form-panel">
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            const result = dispatch({ type: 'save-preferences', preferences })
            setError(result.ok ? '' : result.error)
            if (result.ok) flash('Preferences saved.')
          }}
        >
          <h2>Your profile</h2>
          <Field label="Display name">
            <input
              required
              maxLength={35}
              value={preferences.displayName}
              onChange={(event) => setPreferences({ ...preferences, displayName: event.target.value })}
            />
          </Field>
          <div className="form-grid">
            <Field label="Default area">
              <Select
                value={preferences.defaultArea}
                onChange={(event) => setPreferences({ ...preferences, defaultArea: event.target.value })}
              >
                <option value="">All of Bandar Sunway</option>
                {areas.map((area) => (
                  <option key={area}>{area}</option>
                ))}
              </Select>
            </Field>
            <Field label="Preferred machine">
              <Select
                value={preferences.preferredType}
                onChange={(event) =>
                  setPreferences({
                    ...preferences,
                    preferredType: event.target.value as typeof preferences.preferredType,
                  })
                }
              >
                <option value="any">Any machine</option>
                <option value="washer">Washer</option>
                <option value="dryer">Dryer</option>
              </Select>
            </Field>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div>
            <Button type="submit" variant="primary">
              Save preferences
            </Button>
          </div>
        </form>
      </Panel>
    </div>
  )
}

function LegacyBusyHours() {
  const { search } = useLocation()
  const requestedShop = new URLSearchParams(search).get('shop')
  const shop = useWorkspace((state) => state.ws.shops[requestedShop ?? 'loop-lagoon'])
  return (
    <Navigate
      replace
      to={shop ? '/customer/laundromats/' + shop.id : '/customer/explore'}
      state={{ tab: 'busy' }}
    />
  )
}

function AppRoutes({ role }: { role: Role }) {
  return (
    <Routes>
      <Route path="/customer" element={<Navigate replace to="/customer/overview" />} />
      <Route path="/customer/overview" element={<CustomerOverview />} />
      <Route path="/customer/explore" element={<Explore />} />
      <Route path="/customer/favourites" element={<Navigate replace to="/customer/explore?saved=1" />} />
      <Route path="/customer/compare" element={<Compare />} />
      <Route path="/customer/machines" element={<Navigate replace to="/customer/explore" />} />
      <Route path="/customer/laundromats/:shopId" element={<ShopDetail />} />
      <Route path="/customer/laundromats/:shopId/machines/:machineId" element={<CustomerMachine />} />
      <Route path="/customer/my-laundry" element={<MyLaundry />} />
      <Route path="/customer/drop-off" element={<DropOffServices />} />
      <Route path="/customer/drop-off/:shopId" element={<DropOffDetail />} />
      <Route path="/customer/my-queue" element={<MyQueue />} />
      <Route path="/customer/usage" element={<LegacyBusyHours />} />
      <Route path="/customer/reports/new" element={<NewReport />} />
      <Route path="/customer/reports/:id?" element={<Reports />} />
      <Route path="/customer/notifications/customise" element={<NotificationSettings />} />
      <Route path="/customer/settings" element={<CustomerSettings />} />
      <Route path="/operator" element={<Navigate replace to="/operator/overview" />} />
      <Route path="/operator/overview" element={<OperatorOverview />} />
      <Route path="/operator/machines/:machineId?" element={<OperatorMachines />} />
      <Route path="/operator/maintenance/:caseId?" element={<OperatorMaintenance />} />
      <Route path="/operator/checks" element={<OperatorChecks />} />
      <Route path="/operator/checks/new" element={<OperatorNewCheck />} />
      <Route path="/operator/checks/:checkId" element={<OperatorCheckDetail />} />
      <Route path="/operator/queues" element={<OperatorQueues />} />
      <Route path="/operator/drop-off-orders" element={<OperatorOrders />} />
      <Route path="/operator/analytics" element={<OperatorAnalytics />} />
      <Route path="/operator/branches" element={<OperatorBranches />} />
      <Route path="/operator/office-hours" element={<OperatorHours />} />
      <Route path="/operator/integrations" element={<OperatorIntegrations />} />
      <Route path="/operator/settings" element={<OperatorSettings />} />
      <Route path="/admin" element={<Navigate replace to="/admin/overview" />} />
      <Route path="/admin/overview" element={<AdminOverview />} />
      <Route path="/admin/integrations" element={<AdminIntegrations />} />
      <Route path="/admin/controls" element={<AdminControls />} />
      <Route path="/admin/demo" element={<Navigate replace to="/admin/controls" />} />
      <Route path="/admin/laundromats" element={<AdminDirectory />} />
      <Route path="/admin/laundromats/new" element={<AdminDirectory />} />
      <Route path="/admin/alerts" element={<AdminAlerts />} />
      <Route path="/admin/users" element={<AdminUsers />} />
      {(['customer', 'operator', 'admin'] as const).map((item) => (
        <Route
          key={item}
          path={`/${item}/notifications`}
          element={<Notifications key={item} role={item} />}
        />
      ))}
      <Route
        path="*"
        element={
          <Panel>
            <EmptyState
              title="Page unavailable"
              description="Return to your dashboard to continue."
              action={
                <ActionLink to={`/${role}/overview`} variant="primary">
                  Back to overview
                </ActionLink>
              }
            />
          </Panel>
        }
      />
    </Routes>
  )
}

const mobileRoutes: Record<Role, NavItem[]> = {
  customer: [
    { label: 'Home', route: 'overview', icon: House },
    { label: 'Find', route: 'explore', also: ['laundromats', 'compare'], icon: Compass },
    { label: 'Drop-off', route: 'drop-off', icon: Store },
    { label: 'My Laundry', route: 'my-laundry', also: ['my-queue', 'reports'], icon: WashingMachine },
  ],
  operator: [
    { label: 'Home', route: 'overview', icon: House },
    { label: 'Machines', route: 'machines', icon: WashingMachine },
    { label: 'Reports', route: 'maintenance', icon: Flag },
    { label: 'Check', route: 'checks', icon: ClipboardCheck },
    { label: 'Queues', route: 'queues', icon: ListOrdered },
  ],
  admin: [
    { label: 'Home', route: 'overview', icon: House },
    { label: 'Feeds', route: 'integrations', icon: Wifi },
    { label: 'Alerts', route: 'alerts', icon: Bell },
    { label: 'Controls', route: 'controls', icon: SlidersHorizontal },
  ],
}

/** Moves the clock while it runs. It stays on through the login page. */
function useRunningClock() {
  const running = useWorkspace((state) => state.ws.clockMode === 'auto' && state.runsClock)
  const fast = useWorkspace((state) => (state.ws.clockSpeed ?? 1) > 1)
  const tick = useWorkspace((state) => state.tick)
  useEffect(() => {
    if (!running) return
    let lastTick = Date.now()
    const interval = window.setInterval(
      () => {
        const now = Date.now()
        tick(now - lastTick)
        lastTick = now
      },
      fast ? 250 : 1000,
    )
    return () => window.clearInterval(interval)
  }, [running, fast, tick])
}

const isBusinessPage = (path: string) => /^\/operator(\/|\?|$)/.test(path)

export function App() {
  const { pathname, search, state } = useLocation()
  const { account, left } = useAccount()
  useRememberedScroll()
  useRunningClock()

  if (pathname === '/login' || pathname === '/register') {
    const from = typeof state?.from === 'string' ? state.from : ''
    const home = (next: NonNullable<typeof account>) =>
      from && from !== '/' && (next.kind === 'owner') === isBusinessPage(from) ? from : accountHome(next)
    if (account && account.kind !== 'guest')
      return <Navigate replace to={home(account)} />
    return <SignIn key={pathname} creating={pathname === '/register'} business={isBusinessPage(from)} from={from} home={home} />
  }
  if (!account)
    return <Navigate replace to="/login" state={left ? undefined : { from: pathname + search }} />
  if (pathname === '/') return <Navigate replace to={accountHome(account)} />
  return <Shell />
}

function Shell() {
  const location = useLocation()
  const navigate = useNavigate()
  const segment = location.pathname.split('/')[1]
  const role: Role = segment === 'admin' || segment === 'operator' ? segment : 'customer'
  const ws = useWorkspace((state) => state.ws)
  const account = useAccount((state) => state.account)
  const shops = useBusinessShops()
  const branchId = useWorkspace((state) => state.branchId)
  const setBranch = useWorkspace((state) => state.setBranch)
  const toast = useWorkspace((state) => state.toast)
  const dismissToast = useWorkspace((state) => state.dismissToast)
  const storageStatus = useWorkspace((state) => state.storageStatus)
  const [menuOpen, setMenuOpen] = useState(false)
  const compact = useMediaQuery(compactNavigation)
  const [helpOpen, setHelpOpen] = useState(false)
  const main = useRef<HTMLElement>(null)
  useDelivery(role)
  const restarts = useWorkspace((state) => state.restarts)
  const recent = useRef(homes)
  const unread = useNotifications(role).filter((item) => !item.read).length
  const linkedBranch = new URLSearchParams(location.search).get('branch') ?? ''
  const displayedBranch = shops.some((shop) => shop.id === linkedBranch) ? linkedBranch : branchId
  const section = menus[role]
    .flatMap((group) => group.items)
    .find((item) => inSection(location.pathname, role, item))
  const pageLabel =
    section?.label ??
    (location.pathname.includes('/notifications')
      ? 'Notifications'
      : location.pathname.endsWith('/settings')
        ? 'Settings'
        : 'Workspace')

  useEffect(() => {
    if (location.pathname.startsWith(`/${role}/`))
      recent.current = { ...recent.current, [role]: location.pathname + location.search }
  }, [location.pathname, location.search, role])

  // After everything starts again, the other views open at their home page.
  useEffect(() => {
    recent.current = homes
  }, [restarts])

  useEffect(() => {
    if (!compact) setMenuOpen(false)
  }, [compact])

  useEffect(() => {
    document.title = `${pageLabel} · LaundryLoop`
    main.current?.focus({ preventScroll: true })
  }, [location.pathname, pageLabel])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(dismissToast, toast.tone === 'alert' ? 8000 : 4400)
    return () => window.clearTimeout(timer)
  }, [toast, dismissToast])

  return (
    <div className={`app-shell role-${role}`}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside className="sidebar">
        <Link className="wordmark" to={`/${role}/overview`}>
          <img width="40" height="40" src="/laundryloop.svg" alt="" />
          <span>
            Laundry<span>Loop</span>
            <small>Bandar Sunway</small>
          </span>
        </Link>
        <nav className="sidebar-nav" aria-label={`${roleLabels[role]} navigation`}>
          <NavItems role={role} />
        </nav>
        <div className="sidebar-bottom">
          {role !== 'admin' && (
            <NavLink to={`/${role}/settings`} className="sidebar-link">
              <Settings size={19} aria-hidden="true" />
              Settings
            </NavLink>
          )}
          <button type="button" className="sidebar-link" onClick={() => setHelpOpen(true)}>
            <CircleHelp size={19} aria-hidden="true" />
            Help &amp; about
          </button>
          <AccountLink role={role} />
        </div>
      </aside>
      <div className="workspace-shell">
        <header className="topbar">
          <div className="topbar-path">
            <House size={17} aria-hidden="true" />
            <span className="topbar-path-divider">/</span>
            <span>{pageLabel}</span>
          </div>
          <button
            type="button"
            className="menu-button"
            aria-label="More navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={23} aria-hidden="true" />
          </button>
          <Link className="mobile-wordmark" to={`/${role}/overview`}>
            <img width="32" height="32" src="/laundryloop.svg" alt="" />
            <span>
              Laundry<span>Loop</span>
              <small>Bandar Sunway</small>
            </span>
          </Link>
          <div className="topbar-actions">
            <span className="toolbar-time">
              <Clock3 size={15} aria-hidden="true" />
              {fmtTime(ws.now)} MYT
            </span>
            {!compact && (
              <label className="role-control">
                <span>View as</span>
                <span className="select-icon">
                  <Select
                    aria-label="View as"
                    value={role}
                    onChange={(event) => {
                      setMenuOpen(false)
                      navigate(recent.current[event.target.value as Role])
                    }}
                  >
                    {Object.entries(roleLabels).map(([id, label]) => (
                      <option value={id} key={id}>
                        {label}
                      </option>
                    ))}
                  </Select>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
              </label>
            )}
            <Link
              to={`/${role}/notifications`}
              className={`bell-link ${location.pathname.includes('/notifications') ? 'bell-active' : ''}`}
              aria-label="Notifications"
              title={unread ? `${unread} unread notifications` : 'Notifications'}
            >
              <Bell size={21} aria-hidden="true" />
              {unread > 0 && (
                <span className="bell-count" aria-hidden="true">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </Link>
          </div>
        </header>
        {role === 'operator' && (
          <div className="scope-strip">
            {shops.length === 1 ? (
              <p className="scope-shop">
                <Store size={18} aria-hidden="true" />
                <strong>{shops[0].name}</strong>
                <span>{shops[0].area}</span>
              </p>
            ) : (
              <label>
                <MapPin size={17} aria-hidden="true" />
                <span>Branch</span>
                <Select
                  aria-label="Branch"
                  value={displayedBranch}
                  onChange={(event) => {
                    setBranch(event.target.value)
                    const search = new URLSearchParams(location.search)
                    for (const key of ['branch', 'feed', 'order', 'about']) search.delete(key)
                    if (search.toString() !== location.search.slice(1))
                      navigate(
                        { pathname: location.pathname, search: search.toString() },
                        { replace: true },
                      )
                  }}
                >
                  <option value="">All owned branches</option>
                  {shops.map((shop) => (
                    <option key={shop.id} value={shop.id}>
                      {shop.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        )}
        <main id="main-content" className="app-main" tabIndex={-1} ref={main}>
          <CloudSaveStatus />
          {storageStatus === 'memory' && (
            <div className="banner warning" role="status">
              Your changes can’t be saved in this browser. To keep them, export a backup from System
              Controls.
            </div>
          )}
          <Suspense
            fallback={
              <Panel>
                <p role="status" className="muted">
                  Loading workspace…
                </p>
              </Panel>
            }
          >
            <AppRoutes role={role} />
          </Suspense>
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {mobileRoutes[role].map((item) => {
          const { label, route, icon: Icon } = item
          const current = inSection(location.pathname, role, item)
          return (
            <Link
              key={route}
              to={`/${role}/${route}`}
              className={current ? 'active' : undefined}
              aria-current={current ? 'page' : undefined}
            >
              <Icon size={21} strokeWidth={1.85} aria-hidden="true" />
              <span>{label}</span>
              {role === 'customer' && <ActivityCount route={route} />}
            </Link>
          )
        })}
      </nav>
      {compact && menuOpen && (
        <Dialog
          title={`${roleLabels[role]} navigation`}
          className="nav-drawer"
          onClose={() => setMenuOpen(false)}
        >
          <div className="drawer-brand">
            <img width="52" height="52" src="/laundryloop.svg" alt="" />
            <strong>LaundryLoop</strong>
            <span>
              {role === 'operator' || account?.kind === 'owner'
                ? shops.length === 1
                  ? shops[0].name
                  : `${shops.length} shops`
                : account?.kind === 'customer'
                  ? account.name
                  : 'Browsing as a guest'}
            </span>
          </div>
          <nav className="mobile-dialog-nav" aria-label="More navigation">
            <NavItems role={role} onNavigate={() => setMenuOpen(false)} />
            {role !== 'admin' && (
              <Link to={`/${role}/settings`} className="sidebar-link" onClick={() => setMenuOpen(false)}>
                <Settings size={19} />
                Settings
              </Link>
            )}
            <button
              className="sidebar-link"
              type="button"
              onClick={() => {
                setMenuOpen(false)
                setHelpOpen(true)
              }}
            >
              <CircleHelp size={19} />
              Help &amp; about
            </button>
            <AccountLink role={role} />
          </nav>
          <div className="drawer-roles" role="group" aria-label="View as">
            <p>View as</p>
            <div>
              {Object.entries(roleLabels).map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={id === role}
                  onClick={() => {
                    setMenuOpen(false)
                    navigate(recent.current[id as Role])
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Dialog>
      )}
      {helpOpen && (
        <Dialog title="About LaundryLoop" onClose={() => setHelpOpen(false)}>
          <div className="stack help-content">
            <p>
              LaundryLoop shows which washers and dryers are free in Bandar Sunway, tells you when your
              cycle is done and holds your place at staffed drop-off counters.
            </p>
            <p>
              Pay with the shop’s accepted methods. Staffed drop-off tickets give you a place in line to
              hand your laundry to staff.
            </p>
            <p>
              Use View as to switch between the customer, operator and administrator views.
            </p>
            <div className="row wrap">
              <Button variant="primary" onClick={() => setHelpOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {toast && (
        <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
          {toast.tone === 'success' ? (
            <CircleCheck size={21} aria-hidden="true" />
          ) : toast.tone === 'alert' ? (
            <Bell size={21} aria-hidden="true" />
          ) : (
            <CircleAlert size={21} aria-hidden="true" />
          )}
          <span>
            {toast.href ? (
              <Link to={toast.href} onClick={dismissToast}>
                {toast.message}
              </Link>
            ) : (
              toast.message
            )}
            {toast.detail && <small>{toast.detail}</small>}
          </span>
          <button type="button" aria-label="Dismiss notification" onClick={dismissToast}>
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  )
}
