import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bell,
  Building2, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck,
  Clock3, FileCheck2, FileText, Fingerprint, GitBranch, Layers3, LayoutDashboard, LockKeyhole,
  LogOut, Menu, Moon, MoreHorizontal, Plus, Search, Settings, Shield, ShieldAlert,
  ShieldCheck, SlidersHorizontal, Sun, Upload, Users, X,
} from 'lucide-react'
import {
  Link, Navigate, Route, Routes, useLocation, useNavigate,
} from 'react-router-dom'
import { AuthProvider } from './app/auth'
import { OrganizationProvider } from './app/organization-context'
import { OrganizationGate } from './app/organization-gate'
import { useAuth } from './app/use-auth'
import { isSupabaseConfigured } from './lib/environment'
import { OrganizationOnboardingPage } from './pages/OrganizationOnboarding'
import type { OrganizationMembership } from './services/organizations'
import './App.css'

const RiskTrendChart = lazy(() => import('./components/dashboard/RiskTrendChart'))
const RiskDistributionChart = lazy(() => import('./components/dashboard/RiskDistributionChart'))
const SuppliersWorkspace = lazy(() => import('./pages/SuppliersWorkspace').then(({ SuppliersWorkspace: Component }) => ({ default: Component })))
const ProcurementCasesWorkspace = lazy(() => import('./pages/ProcurementCasesWorkspace').then(({ ProcurementCasesWorkspace: Component }) => ({ default: Component })))
const EvidenceWorkspace = lazy(() => import('./pages/EvidenceWorkspace').then(({ EvidenceWorkspace: Component }) => ({ default: Component })))
const currentYear = new Date().getFullYear()

type Theme = 'light' | 'dark'
type NavItem = { label: string; path: string; icon: typeof LayoutDashboard }
type NavSection = { label: string; items: NavItem[] }

const navigation: NavSection[] = [
  { label: 'Overview', items: [{ label: 'Dashboard', path: '/', icon: LayoutDashboard }] },
  { label: 'Procurement', items: [
    { label: 'Suppliers', path: '/suppliers', icon: Building2 },
    { label: 'Procurement cases', path: '/cases', icon: ClipboardCheck },
  ] },
  { label: 'Intelligence', items: [
    { label: 'Evidence centre', path: '/evidence', icon: FileText },
    { label: 'Conflict centre', path: '/conflicts', icon: GitBranch },
    { label: 'Evidence graph', path: '/evidence-graph', icon: Layers3 },
  ] },
  { label: 'Decision intelligence', items: [
    { label: 'Decisions', path: '/decisions', icon: ShieldCheck },
    { label: 'Decision simulator', path: '/simulator', icon: SlidersHorizontal },
    { label: 'Decision replay', path: '/replay', icon: Activity },
  ] },
  { label: 'Governance', items: [
    { label: 'Audit ledger', path: '/audit', icon: Fingerprint },
    { label: 'Policy playground', path: '/policies', icon: FileCheck2 },
  ] },
  { label: 'Insights', items: [{ label: 'Analytics', path: '/analytics', icon: BarChart3 }] },
  { label: 'System', items: [{ label: 'Settings', path: '/settings', icon: Settings }] },
]

const pageDetails: Record<string, { title: string; eyebrow: string; description: string }> = {
  '/': { title: 'Workspace overview', eyebrow: new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()), description: 'Your supplier risk overview and procurement activity.' },
  '/suppliers': { title: 'Suppliers', eyebrow: 'Procurement', description: 'Manage supplier relationships and monitor evidence health.' },
  '/cases': { title: 'Procurement cases', eyebrow: 'Procurement', description: 'Track sourcing activity from intake through human review.' },
  '/evidence': { title: 'Evidence centre', eyebrow: 'Intelligence', description: 'A clear view of documents, provenance and evidence freshness.' },
  '/conflicts': { title: 'Conflict centre', eyebrow: 'Intelligence', description: 'Investigate contradictions across supplier-submitted evidence.' },
  '/evidence-graph': { title: 'Evidence graph', eyebrow: 'Intelligence', description: 'Trace the relationships between evidence, claims, policies and decisions.' },
  '/decisions': { title: 'Decision workspace', eyebrow: 'Decision intelligence', description: 'Review explainable recommendations before a human makes the call.' },
  '/simulator': { title: 'Decision simulator', eyebrow: 'Decision intelligence', description: 'Explore how evidence changes may affect a future risk assessment.' },
  '/replay': { title: 'Decision replay', eyebrow: 'Decision intelligence', description: 'Reconstruct a decision from its evidence, policy and review history.' },
  '/audit': { title: 'Audit ledger', eyebrow: 'Governance', description: 'A chronological record of activity, ready for integrity verification.' },
  '/policies': { title: 'Policy playground', eyebrow: 'Governance', description: 'Prepare transparent, versioned procurement rules for your organisation.' },
  '/analytics': { title: 'Analytics', eyebrow: 'Insights', description: 'Understand supplier risk, evidence quality and decision outcomes.' },
  '/settings': { title: 'Settings', eyebrow: 'System', description: 'Manage your workspace preferences and organisation configuration.' },
}

const demoSuppliers = [
  { name: 'Northstar Logistics', initials: 'NL', category: 'Transportation', country: 'United States', risk: 'Low', status: 'Active', color: 'blue' },
  { name: 'Meridian Components', initials: 'MC', category: 'Manufacturing', country: 'Germany', risk: 'Medium', status: 'Under review', color: 'violet' },
  { name: 'Atlas Cloud Services', initials: 'AC', category: 'Technology', country: 'United Kingdom', risk: 'Low', status: 'Active', color: 'green' },
  { name: 'Cedar Peak Energy', initials: 'CP', category: 'Energy', country: 'Canada', risk: 'High', status: 'On hold', color: 'copper' },
]

const riskTrend = [
  { month: 'Jan', score: 44 }, { month: 'Feb', score: 39 }, { month: 'Mar', score: 47 },
  { month: 'Apr', score: 36 }, { month: 'May', score: 41 }, { month: 'Jun', score: 32 },
]
const riskDistribution = [
  { name: 'Low risk', value: 62, color: 'var(--emerald)' },
  { name: 'Medium', value: 26, color: 'var(--gold)' },
  { name: 'High risk', value: 12, color: 'var(--copper)' },
]

function getStoredTheme(): Theme {
  const saved = window.localStorage.getItem('trustchain-theme')
  return saved === 'light' || saved === 'dark' ? saved : 'dark'
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(getStoredTheme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('trustchain-theme', theme)
  }, [theme])

  return (
    <button className="icon-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} type="button">
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  )
}

function ProtectedApp() {
  const { loading, session } = useAuth()
  const location = useLocation()
  const demoMode = import.meta.env.DEV && new URLSearchParams(location.search).get('demo') === '1'
  if (demoMode) return <AppShell demoMode />
  if (loading) return <div className="auth-loading"><span className="spinner" />Restoring secure session…</div>
  if (!session) return <Navigate to="/sign-in" replace state={{ from: location }} />
  return <OrganizationProvider><ProtectedOrganizationApp /></OrganizationProvider>
}

function ProtectedOrganizationApp() {
  return <OrganizationGate onboarding={<OrganizationOnboardingPage themeToggle={<ThemeToggle />} />}>
    {({ organization, notice, dismissNotice }) => (
      <AppShell
        demoMode={false}
        organization={organization}
        organizationNotice={notice}
        onDismissOrganizationNotice={dismissNotice}
      />
    )}
  </OrganizationGate>
}

function AppShell({
  demoMode,
  organization,
  organizationNotice,
  onDismissOrganizationNotice,
}: {
  demoMode: boolean
  organization?: OrganizationMembership
  organizationNotice?: string | null
  onDismissOrganizationNotice?: () => void
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const { signOut, session } = useAuth()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [actionOpen, setActionOpen] = useState(false)
  const detail = location.pathname.startsWith('/suppliers/') ? {
    title: 'Supplier overview', eyebrow: 'Procurement', description: 'Review supplier identity and organization contact information.',
  } : location.pathname.startsWith('/cases/') ? {
    title: 'Procurement case', eyebrow: 'Procurement', description: 'Review supplier, scope and human-led case status.',
  } : pageDetails[location.pathname] ?? pageDetails['/']
  const navSuffix = demoMode ? '?demo=1' : ''
  const profileName = typeof session?.user.user_metadata.full_name === 'string'
    ? session.user.user_metadata.full_name
    : undefined
  const initials = profileName?.split(/\s+/).map((part: string) => part[0]).slice(0, 2).join('').toUpperCase() ?? 'U'

  async function handleSignOut() {
    try {
      await signOut()
      navigate('/sign-in')
    } catch (error) {
      console.error('Unable to sign out.', error)
    }
  }

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      {mobileOpen && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <Link to={`/${navSuffix}`} className="brand-lockup" aria-label="TrustChain AI dashboard">
          <img src="/branding/trustchain-icon.svg" alt="" className="brand-icon" />
          {!collapsed && <span className="brand-name">TrustChain <b>AI</b></span>}
        </Link>
        <button className="org-switcher" type="button" disabled title="Organisation switching will be available after workspace setup">
          <span className="org-avatar"><Building2 size={16} /></span>
          {!collapsed && <><span className="org-label"><b>{demoMode ? 'Preview workspace' : organization?.name ?? 'Your organisation'}</b><small>{demoMode ? 'Preview data' : organization?.role ?? 'Workspace'}</small></span><ChevronDown size={15} /></>}
        </button>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map((section) => (
            <div className="nav-section" key={section.label}>
              {!collapsed && <p className="nav-heading">{section.label}</p>}
              {section.items.map(({ label, path, icon: Icon }) => (
                <Link key={path} to={`${path}${navSuffix}`} onClick={() => setMobileOpen(false)}
                  className={`nav-link ${location.pathname === path || (path === '/suppliers' && location.pathname.startsWith('/suppliers/')) ? 'active' : ''}`} title={collapsed ? label : undefined}>
                  <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
                  {path === '/conflicts' && !collapsed && <span className="nav-count">3</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="support-card">
            {!collapsed && <><span className="support-icon"><CircleHelp size={17} /></span><b>Need a hand?</b><small>Visit our help centre</small></>}
            {collapsed && <CircleHelp size={18} />}
          </div>
          <div className="profile-row">
            <div className="profile-avatar">{initials}</div>
            {!collapsed && <div className="profile-copy"><b>{profileName ?? 'Workspace member'}</b><small>{session?.user.email ?? 'Preview mode'}</small></div>}
            {session && <button className="profile-menu icon-button" aria-label="Sign out" onClick={() => void handleSignOut()}><LogOut size={15} /></button>}
          </div>
        </div>
        <button type="button" className="collapse-button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed(!collapsed)}><ChevronLeft size={16} /></button>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
            <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={13} /><b>{detail.eyebrow}</b></div>
          </div>
          <div className="topbar-actions">
            <button type="button" className="search-trigger" onClick={() => setSearchOpen(!searchOpen)}><Search size={16} /><span>Search</span><kbd>⌘ K</kbd></button>
            {searchOpen && <div className="search-popover"><Search size={16} /><input autoFocus aria-label="Search workspace" placeholder="Search suppliers, cases…" /><button aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={15} /></button><small>Search is available when your workspace is connected.</small></div>}
            <ThemeToggle />
            <button className="icon-button notification-button" aria-label="Notifications" disabled title="Notifications are not connected"><Bell size={17} /><i /></button>
            <div className="topbar-divider" />
            <div className="topbar-user"><span>{initials}</span><ChevronDown size={14} /></div>
          </div>
        </header>
        <div className="page-scroll">
          {demoMode && <div className="demo-banner"><span><span className="demo-dot" />Demo workspace</span><span>Illustrative data only · no records are saved</span><button onClick={() => navigate('/sign-in')}><X size={14} /> Exit preview</button></div>}
          {organizationNotice && <div className="form-message success organization-notice" role="status"><Check size={15} /><span>{organizationNotice}</span><button type="button" aria-label="Dismiss organization notice" onClick={onDismissOrganizationNotice}><X size={14} /></button></div>}
          {!isSupabaseConfigured && !demoMode && <div className="connection-banner"><span><AlertTriangle size={15} />Workspace not connected</span><span>Add Supabase credentials to load organisation data or make changes.</span><Link to="/settings">Setup guide <ArrowRight size={13} /></Link></div>}
          <PageHeader detail={detail} demoMode={demoMode} onAction={() => setActionOpen(true)} />
          <PageContent pathname={location.pathname} demoMode={demoMode} organizationId={organization?.id} />
          {actionOpen && <ActionDialog pathname={location.pathname} onClose={() => setActionOpen(false)} />}
          <footer className="page-footer"><span>TrustChain AI <b>·</b> Decision intelligence, with evidence.</span><span>Evidence workflows <i /> {demoMode ? 'Preview environment' : 'Secure workspace'}</span></footer>
        </div>
      </main>
    </div>
  )
}

function PageHeader({ detail, demoMode, onAction }: { detail: { title: string; eyebrow: string; description: string }; demoMode: boolean; onAction: () => void }) {
  const location = useLocation()
  const actions: Record<string, string> = {
    '/suppliers': 'Add supplier', '/cases': 'Create case', '/evidence': 'Upload evidence',
    '/policies': 'New policy',
  }
  const path = location.pathname
  const action = actions[path] && (demoMode || path === '/policies') ? actions[path] : undefined
  return (
    <div className="page-header">
      <div><p className="eyebrow">{detail.eyebrow}</p><h1>{detail.title}</h1><p className="page-description">{detail.description}</p></div>
      {action && <button className="button button-primary" type="button" onClick={onAction}><Plus size={16} />{action}</button>}
    </div>
  )
}

function ActionDialog({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  const title = pathname === '/suppliers' ? 'Add supplier' : pathname === '/cases' ? 'Create procurement case' : 'Create policy'
  const fields = pathname === '/suppliers'
    ? ['Supplier name', 'Registration number', 'Country']
    : pathname === '/cases' ? ['Case title', 'Supplier'] : ['Policy name', 'Description']
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="action-dialog" role="dialog" aria-modal="true" aria-labelledby="action-dialog-title">
      <div className="dialog-heading"><div><span className="eyebrow">Workspace setup</span><h2 id="action-dialog-title">{title}</h2></div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={17} /></button></div>
      <p className="dialog-description">Enter details to prepare this record. Saving is disabled until a Supabase workspace is connected.</p>
      <form onSubmit={(event) => event.preventDefault()}>{fields.map((field) => <label key={field}>{field}<input disabled placeholder={field === 'Supplier' ? 'Connect supplier records first' : `Enter ${field.toLowerCase()}`} /></label>)}
        <div className="dialog-footer"><span><LockKeyhole size={13} />No changes will be saved in this preview.</span><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled>Save</button></div>
      </form>
    </section>
  </div>
}

function PageContent({ pathname, demoMode, organizationId }: { pathname: string; demoMode: boolean; organizationId?: string }) {
  if (pathname.startsWith('/suppliers/')) return demoMode
    ? <SupplierDetailPage pathname={pathname} demoMode />
    : <Suspense fallback={<WorkflowPageLoading />}><SuppliersWorkspace pathname={pathname} organizationId={organizationId} /></Suspense>
  if (pathname.startsWith('/cases/') && !demoMode) return <Suspense fallback={<WorkflowPageLoading />}><ProcurementCasesWorkspace pathname={pathname} organizationId={organizationId} /></Suspense>
  if (pathname === '/' || pathname === '/analytics') return <DashboardPage demoMode={demoMode} analytics={pathname === '/analytics'} />
  if (pathname === '/suppliers') return demoMode ? <SuppliersPage demoMode /> : <Suspense fallback={<WorkflowPageLoading />}><SuppliersWorkspace pathname={pathname} organizationId={organizationId} /></Suspense>
  if (pathname === '/cases') return demoMode ? <CasesPage demoMode /> : <Suspense fallback={<WorkflowPageLoading />}><ProcurementCasesWorkspace pathname={pathname} organizationId={organizationId} /></Suspense>
  if (pathname === '/evidence') return demoMode ? <EvidencePage demoMode /> : <Suspense fallback={<WorkflowPageLoading />}><EvidenceWorkspace organizationId={organizationId} /></Suspense>
  if (pathname === '/conflicts') return <ConflictsPage demoMode={demoMode} />
  if (pathname === '/evidence-graph') return <GraphPage />
  if (pathname === '/decisions') return <DecisionsPage demoMode={demoMode} />
  if (pathname === '/simulator') return <SimulatorPage />
  if (pathname === '/replay') return <ReplayPage />
  if (pathname === '/audit') return <AuditPage demoMode={demoMode} />
  if (pathname === '/policies') return <PoliciesPage />
  if (pathname === '/settings') return <SettingsPage />
  return <EmptyState title="This page is being prepared" description="The workspace navigation is ready; this area will be available in a future milestone." />
}

function WorkflowPageLoading() {
  return <div className="workflow-state" role="status"><span className="spinner" />Loading secure workflow…</div>
}

function DashboardPage({ demoMode, analytics }: { demoMode: boolean; analytics: boolean }) {
  return (
    <>
      <section className="metric-grid">
        <MetricCard title="Total suppliers" value={demoMode ? '248' : '—'} change="+12 this month" icon={<Users size={18} />} trend="positive" />
        <MetricCard title="Active cases" value={demoMode ? '36' : '—'} change="8 need attention" icon={<ClipboardCheck size={18} />} trend="neutral" />
        <MetricCard title="Pending reviews" value={demoMode ? '14' : '—'} change="Avg. 2.4 days" icon={<Clock3 size={18} />} trend="warning" />
        <MetricCard title="High-risk suppliers" value={demoMode ? '08' : '—'} change="3 unresolved conflicts" icon={<ShieldAlert size={18} />} trend="negative" />
      </section>
      <section className="dashboard-grid">
        <article className="panel trend-panel">
          <PanelHeading title={analytics ? 'Supplier risk over time' : 'Supplier risk trend'} subtitle="Average risk score · last 6 months" action="View report" />
          {demoMode ? <Suspense fallback={<ChartSkeleton />}><RiskTrendChart data={riskTrend} /></Suspense> : <ChartEmpty />}
        </article>
        <article className="panel distribution-panel">
          <PanelHeading title="Risk distribution" subtitle="Suppliers by current risk tier" />
          {demoMode ? <><div className="donut-wrap"><Suspense fallback={<ChartSkeleton />}><RiskDistributionChart data={riskDistribution} /></Suspense><div className="donut-label"><b>248</b><span>suppliers</span></div></div>
          <div className="legend-list">{riskDistribution.map((item) => <div key={item.name}><span><i style={{ background: item.color }} />{item.name}</span><b>{item.value}%</b></div>)}</div></> : <ChartEmpty />}
        </article>
      </section>
      <section className="dashboard-grid lower-grid">
        <article className="panel activity-panel">
          <PanelHeading title="Recent activity" subtitle="The latest updates across your workspace" action="View all" />
          {demoMode ? <div className="activity-list">
            <ActivityItem icon={<FileCheck2 size={15} />} color="gold" title="Evidence verified" detail="Atlas Cloud Services · ISO 27001" time="12 min ago" />
            <ActivityItem icon={<AlertTriangle size={15} />} color="copper" title="Conflict detected" detail="Cedar Peak Energy · Insurance coverage" time="48 min ago" />
            <ActivityItem icon={<ShieldCheck size={15} />} color="green" title="Review completed" detail="Northstar Logistics · Annual renewal" time="2 hours ago" />
            <ActivityItem icon={<Users size={15} />} color="violet" title="Supplier added" detail="Meridian Components · Manufacturing" time="Yesterday" />
          </div> : <InlineEmpty text="Activity will appear once your workspace is connected." />}
        </article>
        <article className="panel health-panel">
          <PanelHeading title="Evidence health" subtitle="Coverage across your supply base" />
          {demoMode ? <div className="health-content"><div className="health-score"><span>82</span><small>/ 100</small><span className="health-tag"><ArrowUpRight size={13} /> +4.2%</span></div><p>Evidence coverage is trending in the right direction.</p>
            <div className="progress-row"><div><span>Current documents</span><b>78%</b></div><div className="progress-track"><i style={{ width: '78%' }} /></div></div>
            <div className="progress-row"><div><span>Expiring in 30 days</span><b className="text-copper">12%</b></div><div className="progress-track warning"><i style={{ width: '12%' }} /></div></div>
          </div> : <InlineEmpty text="Evidence health requires connected supplier records." />}
        </article>
      </section>
      <section className="panel recent-panel"><PanelHeading title="Suppliers to review" subtitle="Prioritised by unresolved risk signals" action="All suppliers" />
        {demoMode ? <SupplierTable rows={demoSuppliers.slice(1, 4)} /> : <InlineEmpty text="Supplier records will show here when connected." />}
      </section>
    </>
  )
}

function MetricCard({ title, value, change, icon, trend }: { title: string; value: string; change: string; icon: ReactNode; trend: string }) {
  return <article className="metric-card"><div className="metric-top"><span>{title}</span><i className={`metric-icon ${trend}`}>{icon}</i></div><div className="metric-value">{value}</div><div className={`metric-change ${trend}`}>{trend === 'negative' ? <ArrowDownRight size={14} /> : trend === 'positive' ? <ArrowUpRight size={14} /> : <span className="change-dot" />}{change}</div></article>
}

function PanelHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: string }) {
  const location = useLocation()
  const actionPaths: Record<string, string> = {
    'View report': '/analytics',
    'View all': '/audit',
    'All suppliers': '/suppliers',
    'Filter cases': '/cases',
  }
  const actionPath = action ? actionPaths[action] : undefined
  return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{actionPath && <Link className="text-button" to={`${actionPath}${location.search}`}>{action}<ArrowRight size={14} /></Link>}</div>
}

function ActivityItem({ icon, color, title, detail, time }: { icon: ReactNode; color: string; title: string; detail: string; time: string }) {
  return <div className="activity-item"><span className={`activity-icon ${color}`}>{icon}</span><div className="activity-copy"><b>{title}</b><span>{detail}</span></div><time>{time}</time></div>
}

function SupplierTable({ rows }: { rows: typeof demoSuppliers }) {
  const location = useLocation()
  return <div className="table-scroll"><table><thead><tr><th>Supplier</th><th>Category</th><th>Risk level</th><th>Status</th></tr></thead><tbody>
    {rows.map((supplier) => <tr key={supplier.name}><td><Link className="supplier-cell supplier-link" to={`/suppliers/${supplier.name.toLowerCase().replaceAll(' ', '-')}${location.search}`}><span className={`supplier-avatar ${supplier.color}`}>{supplier.initials}</span><b>{supplier.name}</b></Link></td><td>{supplier.category}</td><td><span className={`risk-pill ${supplier.risk.toLowerCase()}`}><i />{supplier.risk}</span></td><td><span className="status-text">{supplier.status}</span></td></tr>)}
  </tbody></table></div>
}

function SupplierDetailPage({ pathname, demoMode }: { pathname: string; demoMode: boolean }) {
  const supplierSlug = pathname.split('/').pop()?.replaceAll('-', ' ') ?? ''
  const supplier = demoSuppliers.find((item) => item.name.toLowerCase() === supplierSlug)
  if (!demoMode || !supplier) {
    return <EmptyState title="Supplier record unavailable" description="This record is not connected to a live organisation database." icon={<Building2 size={24} />} />
  }
  return <div className="content-stack"><section className="panel supplier-detail">
    <div className="supplier-detail-head"><span className={`supplier-avatar large ${supplier.color}`}>{supplier.initials}</span><div><span className="eyebrow">Demo supplier profile</span><h2>{supplier.name}</h2><p>{supplier.category} <span>·</span> {supplier.country}</p></div><span className={`risk-pill ${supplier.risk.toLowerCase()}`}><i />{supplier.risk} risk</span></div>
    <div className="supplier-detail-grid"><div><small>Supplier status</small><b>{supplier.status}</b></div><div><small>Evidence health</small><b>Illustrative only</b></div><div><small>Open cases</small><b>Demo data unavailable</b></div><div><small>Last reviewed</small><b>Not connected</b></div></div>
  </section><FeatureNote title="Supplier records are not live" text="This profile is a design preview using illustrative information. Changes and evidence uploads are unavailable until Supabase is configured." icon={<LockKeyhole size={19} />} /></div>
}

function SuppliersPage({ demoMode }: { demoMode: boolean }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All suppliers')
  const rows = useMemo(() => demoSuppliers.filter((supplier) =>
    supplier.name.toLowerCase().includes(query.toLowerCase()) &&
    (filter === 'All suppliers' || supplier.risk === filter)), [filter, query])
  return <section className="panel table-panel"><div className="table-toolbar"><div><h2>Supplier directory</h2><p>{demoMode ? '248 suppliers · Demo dataset' : 'Records will appear when Supabase is connected.'}</p></div><div className="table-controls"><label className="input-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search suppliers" aria-label="Search suppliers" /></label><label className="select-control"><SlidersHorizontal size={15} /><select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter by risk"><option>All suppliers</option><option>Low</option><option>Medium</option><option>High</option></select></label></div></div>
    {demoMode ? rows.length ? <SupplierTable rows={rows} /> : <EmptyState title="No suppliers match" description="Try adjusting the search or risk filter." /> : <EmptyState title="No connected supplier data" description="Connect Supabase to securely load records for your organisation." icon={<Building2 size={24} />} />}
    <div className="table-pagination"><span>Showing {demoMode ? rows.length : 0} of {demoMode ? '248' : '0'} suppliers</span><div><button disabled aria-label="Previous page"><ChevronLeft size={15} /></button><button disabled aria-label="Next page"><ChevronRight size={15} /></button></div></div>
  </section>
}

function CasesPage({ demoMode }: { demoMode: boolean }) {
  return <div className="content-stack"><div className="metric-grid compact"><MetricCard title="Open cases" value={demoMode ? '36' : '—'} change="Across 4 categories" icon={<ClipboardCheck size={18} />} trend="neutral" /><MetricCard title="In review" value={demoMode ? '14' : '—'} change="Human review required" icon={<Clock3 size={18} />} trend="warning" /><MetricCard title="Completed this month" value={demoMode ? '28' : '—'} change="Decision recorded" icon={<Check size={18} />} trend="positive" /></div>
    <section className="panel table-panel"><PanelHeading title="Recent procurement cases" subtitle={demoMode ? 'Illustrative case pipeline' : 'Connect a workspace to see procurement activity'} action="Filter cases" />
      {demoMode ? <div className="case-list">{[['Annual logistics renewal', 'Northstar Logistics', 'In review', '24 Jun 2024'], ['Cloud infrastructure RFP', 'Atlas Cloud Services', 'Evidence requested', '21 Jun 2024'], ['Regional energy contract', 'Cedar Peak Energy', 'On hold', '18 Jun 2024']].map(([title, supplier, status, date]) => <div className="case-row" key={title}><span className="case-icon"><ClipboardCheck size={17} /></span><div className="case-copy"><b>{title}</b><span>{supplier}</span></div><span className={`case-status ${status.toLowerCase().replaceAll(' ', '-')}`}>{status}</span><time>{date}</time><ChevronRight size={15} /></div>)}</div> : <InlineEmpty text="Procurement cases will appear when connected." />}
    </section>
    <FeatureNote title="Human-led decisions" text="Recommendations are designed to support reviewers. TrustChain AI never autonomously approves a supplier." icon={<ShieldCheck size={19} />} />
  </div>
}

function EvidencePage({ demoMode }: { demoMode: boolean }) {
  return <div className="content-stack"><section className="upload-zone"><span className="upload-icon"><Upload size={19} /></span><h2>Secure evidence intake</h2><p>Private organisation-scoped storage is prepared for PDF and common document formats.</p><button className="button button-secondary" disabled title="Connect Supabase to enable secure uploads"><Upload size={15} />Upload documents</button><small>Upload becomes available after storage setup · Max file size: 20 MB</small></section>
    <section className="panel table-panel"><PanelHeading title="Recent documents" subtitle={demoMode ? 'Illustrative evidence records · extraction is not connected' : 'Documents remain private to your organisation'} />
      {demoMode ? <div className="document-list">{[['iso-cert.pdf', 'ISO 27001 certification', 'Verified · demo', '14 Jun 2024'], ['insurance-policy.pdf', 'Insurance coverage', 'Expires soon · demo', '09 Jun 2024'], ['supplier-questionnaire.pdf', 'Supplier questionnaire', 'Review needed · demo', '02 Jun 2024']].map(([file, label, status, date]) => <div className="document-row" key={file}><span className="document-icon"><FileText size={17} /></span><div className="document-copy"><b>{label}</b><span>{file} · PDF</span></div><span className="document-status">{status}</span><time>{date}</time><MoreHorizontal className="static-more" size={17} aria-hidden="true" /></div>)}</div> : <EmptyState title="No evidence documents yet" description="Documents will appear here after you connect Supabase Storage." icon={<FileText size={24} />} />}
    </section><FeatureNote title="AI extraction is not connected" text="Document interpretation and structured extraction are planned for a future milestone. No files are sent to third-party AI services." icon={<LockKeyhole size={19} />} /></div>
}

function ConflictsPage({ demoMode }: { demoMode: boolean }) {
  return <div className="content-stack"><section className="metric-grid compact"><MetricCard title="Open conflicts" value={demoMode ? '03' : '—'} change="2 require attention" icon={<GitBranch size={18} />} trend="warning" /><MetricCard title="Resolved this month" value={demoMode ? '12' : '—'} change="Human-reviewed outcomes" icon={<Check size={18} />} trend="positive" /></section>
    <section className="panel table-panel"><PanelHeading title="Investigation queue" subtitle="Compare claims and their source documents before resolving" />
    {demoMode ? <div className="conflict-list">{[['Insurance coverage differs', 'Cedar Peak Energy', 'High', '2 sources'], ['Registration number mismatch', 'Meridian Components', 'Medium', '3 sources'], ['Certification expiry date', 'Northstar Logistics', 'Low', '2 sources']].map(([title, supplier, severity, sources]) => <div className="conflict-card" key={title}><span className={`severity-mark ${severity.toLowerCase()}`}><AlertTriangle size={16} /></span><div className="conflict-copy"><b>{title}</b><span>{supplier} · {sources}</span></div><span className={`risk-pill ${severity.toLowerCase()}`}><i />{severity}</span><span className="future-action">Resolution workflow · planned</span></div>)}</div> : <EmptyState title="No conflict records available" description="Connect your workspace to populate the investigation queue." icon={<GitBranch size={24} />} />}
    </section><FeatureNote title="Review before resolution" text="Conflicts are a signal for human investigation, not an automatic rejection. Source provenance will be preserved." icon={<Shield size={19} />} /></div>
}

function GraphPage() {
  return <section className="graph-empty"><div className="graph-illustration"><div className="graph-line line-a" /><div className="graph-line line-b" /><div className="graph-line line-c" /><span className="graph-node node-a"><FileText size={17} /></span><span className="graph-node node-b"><Users size={17} /></span><span className="graph-node node-c"><ShieldCheck size={18} /></span><span className="graph-node node-d"><GitBranch size={17} /></span><span className="graph-node node-e"><ClipboardCheck size={17} /></span><span className="graph-node node-f"><Fingerprint size={17} /></span></div><p className="eyebrow">Evidence relationship graph</p><h2>Every decision has a story.</h2><p>Evidence, claims, policy checks and decisions will connect into a traceable relationship graph. No relationships are shown until verified records exist.</p><span className="coming-chip"><span />Prepared for a future milestone</span></section>
}

function DecisionsPage({ demoMode }: { demoMode: boolean }) {
  return <div className="content-stack"><div className="decision-banner"><span><Shield size={20} /></span><div><b>Recommendations inform. People decide.</b><p>Every outcome requires a human review. Automatic supplier approval is not supported.</p></div><span className="decision-pill"><span />Human review required</span></div>
    <section className="panel table-panel"><PanelHeading title="Decision queue" subtitle="Risk signals with policy and evidence context" />
      {demoMode ? <><div className="decision-summary"><div className="score-ring"><b>68</b><span>Risk score</span></div><div className="decision-main"><span className="eyebrow">Illustrative decision · not evaluated by live rules</span><h2>Meridian Components</h2><p>Evidence confidence <b>74%</b> <span>·</span> Policy checks <b>2 of 5</b> need attention</p><div className="decision-outcome"><span className="case-status in-review">REVIEW</span><span>Evidence and policy inputs require analyst attention.</span></div></div></div><div className="breakdown-list">{[['Financial stability', 81], ['Evidence completeness', 64], ['Regulatory exposure', 38]].map(([label, amount]) => <div key={label as string} className="breakdown-row"><span>{label}</span><div className="progress-track"><i style={{ width: `${amount}%` }} /></div><b>{amount}</b></div>)}</div></> : <InlineEmpty text="Decision context will appear once policy and evidence records are connected." />}
    </section></div>
}

function SimulatorPage() {
  return <div className="content-stack"><div className="feature-note"><span className="feature-icon"><SlidersHorizontal size={19} /></span><div><b>Scenario exploration is a design preview</b><p>No risk calculations run in this interface. Deterministic policy evaluation will be implemented in a later milestone.</p></div></div>
    <div className="simulator-grid"><section className="panel simulator-controls"><h2>Scenario inputs</h2><p>Adjustable evidence conditions</p>{[['Evidence coverage', 'Current', '—'], ['Open conflicts', 'Current', '—'], ['Expired documents', 'Current', '—']].map(([label, current, value]) => <div className="scenario-row" key={label}><div><b>{label}</b><span>{current} state</span></div><span className="scenario-value">{value}</span></div>)}<button className="button button-secondary" disabled><SlidersHorizontal size={15} />Configure scenario · Coming later</button></section>
      <section className="panel simulator-result"><div className="result-placeholder"><span><BarChart3 size={22} /></span><h2>Compare before and after</h2><p>Once deterministic policy evaluation is connected, this space will show transparent score deltas and their contributing evidence.</p></div></section></div></div>
}

function ReplayPage() {
  const events = [
    ['Evidence submitted', 'Supplier documents received and linked to this case.', FileText],
    ['Evidence extraction', 'Structured claims will be recorded with document and page provenance.', FileCheck2],
    ['Conflict investigation', 'Conflicting claims and human resolution will appear in sequence.', GitBranch],
    ['Policy evaluation', 'Versioned deterministic policy inputs will be preserved.', ShieldCheck],
    ['Human review', 'Final reviewer and outcome will complete the decision timeline.', Users],
  ] as const
  return <section className="panel replay-panel"><PanelHeading title="Decision timeline" subtitle="A replayable record, built from original evidence and policy versions" /><div className="timeline">{events.map(([title, description, Icon], index) => <div className={`timeline-item ${index === 0 ? 'current' : ''}`} key={title}><div className="timeline-marker"><Icon size={15} /></div><div><span className="timeline-step">0{index + 1} · {index === 0 ? 'ENTRY POINT' : 'PREPARED'}</span><h3>{title}</h3><p>{description}</p></div><span className="timeline-state">{index === 0 ? 'Awaiting data' : 'Future milestone'}</span></div>)}</div></section>
}

function AuditPage({ demoMode }: { demoMode: boolean }) {
  return <div className="content-stack"><div className="ledger-notice"><Fingerprint size={19} /><div><b>Integrity verification is not enabled</b><p>Hash linking is schema-prepared only. Do not treat this ledger as cryptographically verified.</p></div><span>Prepared</span></div><section className="panel table-panel"><PanelHeading title="Recent events" subtitle="Append-only application behavior is planned for audit events" />
    {demoMode ? <div className="document-list">{[['Supplier profile updated', 'Alex Smith', 'Supplier', '24 Jun 2024 · 10:42'], ['Evidence document added', 'Workspace member', 'Evidence', '24 Jun 2024 · 09:18'], ['Review assigned', 'Alex Smith', 'Decision', '23 Jun 2024 · 16:02']].map(([event, actor, kind, date]) => <div className="audit-row" key={event}><span className="audit-type">{kind}</span><div className="document-copy"><b>{event}</b><span>{actor}</span></div><time>{date}</time><span className="integrity-status"><span />Placeholder</span></div>)}</div> : <EmptyState title="No audit events available" description="Events are not fabricated; connected activity will be recorded here." icon={<Fingerprint size={24} />} />}
    </section></div>
}

function PoliciesPage() {
  return <div className="content-stack"><div className="policy-summary"><span className="feature-icon"><ShieldCheck size={20} /></span><div><b>Deterministic rules, transparent outcomes</b><p>Policies are designed to be versioned and auditable. Generative AI will not decide supplier approval.</p></div><span className="coming-chip"><span />Not connected</span></div>
    <section className="panel table-panel"><PanelHeading title="Policy library" subtitle="Rule sets and change history for your organisation" /><div className="policy-empty"><span className="policy-mark"><FileCheck2 size={21} /></span><h2>No policies configured</h2><p>Connect an organisation database to create versioned procurement policies. This preview does not save rules.</p><button className="button button-secondary" disabled><Plus size={15} />Create policy</button></div></section></div>
}

function SettingsPage() {
  return <div className="settings-grid"><section className="panel settings-nav"><p className="settings-label">Workspace sections</p><div className="selected"><Building2 size={16} />Organisation</div><div><Users size={16} />Profile <small>Planned</small></div><div><Sun size={16} />Appearance</div><div><LockKeyhole size={16} />Security <small>Planned</small></div><div><Layers3 size={16} />Integrations <small>Planned</small></div></section>
    <section className="panel settings-content"><PanelHeading title="Organisation settings" subtitle="Workspace profile and connection status" /><div className="setting-item"><div><b>Organisation name</b><span>Workspace display name</span></div><input value="Not configured" readOnly aria-label="Organisation name" /></div><div className="setting-item"><div><b>Database connection</b><span>Supabase URL and public anon key</span></div><span className={`connection-status ${isSupabaseConfigured ? 'connected' : ''}`}><i />{isSupabaseConfigured ? 'Configured' : 'Not connected'}</span></div><div className="setting-item"><div><b>AI provider</b><span>Supabase Edge Function · server-side secret</span></div><span className="connection-status"><i />Deployment required</span></div><div className="settings-help"><LockKeyhole size={17} /><span>Credentials are configured through local environment variables. Service-role keys and Gemini API keys must never be exposed in the browser.</span></div></section></div>
}

function FeatureNote({ title, text, icon }: { title: string; text: string; icon: ReactNode }) {
  return <div className="feature-note"><span className="feature-icon">{icon}</span><div><b>{title}</b><p>{text}</p></div></div>
}

function EmptyState({ title, description, icon }: { title: string; description: string; icon?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon">{icon ?? <Layers3 size={23} />}</span><h2>{title}</h2><p>{description}</p></div>
}

function InlineEmpty({ text }: { text: string }) {
  return <div className="inline-empty"><span className="empty-icon"><Layers3 size={20} /></span><p>{text}</p></div>
}

function ChartEmpty() {
  return <div className="chart-empty"><span className="empty-icon"><BarChart3 size={22} /></span><p>Connect workspace data to view this chart.</p></div>
}

function ChartSkeleton() {
  return <div className="chart-skeleton" aria-label="Loading chart"><span /><span /><span /><span /><span /></div>
}

function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' | 'reset-password' }) {
  const { connected, session, signIn, signUp, resetPassword } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const isSignUp = mode === 'sign-up'
  const isReset = mode === 'reset-password'
  if (session) return <Navigate to="/" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '')
    const password = String(formData.get('password') ?? '')
    const fullName = String(formData.get('fullName') ?? '')
    setBusy(true)
    try {
      if (isReset) {
        await resetPassword(email)
        setSuccess('If this email belongs to an account, password reset instructions have been sent.')
      } else if (isSignUp) {
        await signUp(email, password, fullName)
        setSuccess('Account created. Check your email to confirm your address before signing in.')
      } else {
        await signIn(email, password)
        navigate('/')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Authentication request failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="auth-layout"><section className="auth-aside"><Link to="/" className="brand-lockup"><img src="/branding/trustchain-icon.svg" alt="" className="brand-icon" /><span className="brand-name">TrustChain <b>AI</b></span></Link><div className="auth-quote"><span className="quote-mark">“</span><h1>Better decisions<br />start with better<br /><em>evidence.</em></h1><p>Procurement intelligence you can explain, trust and trace.</p><div className="auth-feature"><ShieldCheck size={17} /><span>Human-led decisions. Transparent by design.</span></div></div><div className="auth-aside-footer">© {currentYear} TrustChain AI <span>·</span> Decision intelligence</div></section>
    <section className="auth-main"><div className="auth-top"><span>{connected ? 'Secure workspace access' : 'Your procurement workspace'}</span><ThemeToggle /></div><div className="auth-card">
      <span className="auth-eyebrow">{isReset ? 'ACCOUNT RECOVERY' : isSignUp ? 'GET STARTED' : 'WELCOME BACK'}</span><h2>{isReset ? 'Reset your password' : isSignUp ? 'Create your account' : 'Sign in to your workspace'}</h2><p className="auth-description">{isReset ? 'We’ll send a secure reset link to your email.' : isSignUp ? 'Create an account to set up your secure workspace.' : 'Enter your credentials to continue to TrustChain AI.'}</p>
      {!connected && !isReset && <div className="auth-connection"><AlertTriangle size={15} /><span>Supabase is not connected. Authentication is unavailable until configured.</span></div>}
      {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
      {success && <div className="form-message success" role="status"><Check size={15} />{success}</div>}
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        {isSignUp && <label>Full name<input required name="fullName" autoComplete="name" placeholder="Your name" /></label>}
        <label>Email address<input required type="email" name="email" autoComplete="email" placeholder="name@company.com" /></label>
        {!isReset && <label>Password{!isSignUp && <Link to="/reset-password" className="form-link">Forgot password?</Link>}<input required type="password" name="password" minLength={8} autoComplete={isSignUp ? 'new-password' : 'current-password'} placeholder={isSignUp ? 'At least 8 characters' : 'Enter your password'} /></label>}
        <button className="button button-primary auth-submit" disabled={!connected || busy}>{busy ? <span className="spinner small" /> : null}{isReset ? 'Send reset link' : isSignUp ? 'Create account' : 'Sign in'}<ArrowRight size={16} /></button>
      </form>
      {!isReset && <p className="auth-switch">{isSignUp ? 'Already have an account?' : 'New to TrustChain AI?'} <Link to={isSignUp ? '/sign-in' : '/sign-up'}>{isSignUp ? 'Sign in' : 'Create account'}</Link></p>}
      {isReset && <p className="auth-switch"><Link to="/sign-in">Back to sign in</Link></p>}
      {import.meta.env.DEV && <div className="preview-box"><span><Activity size={15} /> Development preview</span><p>Explore the interface with clearly labelled illustrative data. No authentication or database writes are simulated.</p><button type="button" onClick={() => navigate('/?demo=1')}>Preview dashboard <ArrowRight size={14} /></button></div>}
    </div><div className="auth-legal"><LockKeyhole size={13} /> Your data is protected by organisation-level access controls.</div></section></div>
}

export default function App() {
  return <AuthProvider><Routes>
    <Route path="/sign-in" element={<AuthPage mode="sign-in" />} />
    <Route path="/sign-up" element={<AuthPage mode="sign-up" />} />
    <Route path="/reset-password" element={<AuthPage mode="reset-password" />} />
    <Route path="*" element={<ProtectedApp />} />
  </Routes></AuthProvider>
}
