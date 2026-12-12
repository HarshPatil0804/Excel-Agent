import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import DataWorkspace from '../components/upload/DataWorkspace'
import { useDatasetStore } from '../store/datasetStore'
import { Badge, Button, Card, Modal, Skeleton, Tabs, Toast } from '../components/ui'

type ThemeMode = 'light' | 'dark' | 'system'

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span>
}

function NavIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    overview: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    explorer: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></>,
    profile: <><path d="M4 19V9m5 10V5m5 14v-7m5 7V3" /></>,
    clean: <><path d="m5 19 7-7m-3-3 3 3m2-9 4 4-8.5 8.5a3 3 0 0 1-4.2-4.2L13 4Z" /></>,
    ai: <><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" /><circle cx="12" cy="12" r="3.5" /></>,
    quality: <><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3Z" /><path d="m8.5 12 2.2 2.2 4.8-5" /></>,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" /><path d="M12 7v5l3 2" /></>,
    export: <><path d="M12 3v12m0 0 4-4m-4 4-4-4" /><path d="M4 17v3h16v-3" /></>,
  }
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('excel-agent-theme')
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
    } catch { return 'system' }
  })
  const [systemDark, setSystemDark] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const applied = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const change = () => setSystemDark(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = applied
    document.documentElement.style.colorScheme = applied
    try { localStorage.setItem('excel-agent-theme', mode) } catch { /* appearance only */ }
  }, [applied, mode])
  return { mode, setMode, applied }
}

function ThemeControl({ mode, setMode }: { mode: ThemeMode; setMode: (mode: ThemeMode) => void }) {
  return <div className="theme-control" role="group" aria-label="Appearance">
    {(['light', 'dark', 'system'] as const).map((item) => <button key={item} aria-pressed={mode === item} className={mode === item ? 'active' : ''} onClick={() => setMode(item)} aria-label={`${item[0]!.toUpperCase()}${item.slice(1)} appearance`} title={`${item[0]!.toUpperCase()}${item.slice(1)} appearance`}>{item === 'light' ? '☼' : item === 'dark' ? '◐' : '◑'}<span>{item[0]!.toUpperCase() + item.slice(1)}</span></button>)}
  </div>
}

const NAV = [
  { id: 'overview', label: 'Overview', icon: 'overview' },
  { id: 'data-explorer', label: 'Data Explorer', icon: 'explorer' },
  { id: 'profiling', label: 'Data Profiling', icon: 'profile' },
  { id: 'smart-clean', label: 'Smart Clean', icon: 'clean' },
  { id: 'ai-imputation', label: 'AI Imputation', icon: 'ai' },
  { id: 'data-quality', label: 'Data Quality', icon: 'quality' },
  { id: 'history', label: 'Change History', icon: 'history' },
  { id: 'export', label: 'Export Data', icon: 'export' },
]

function WorkspaceShell({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const dataset = useDatasetStore((state) => state.dataset)
  const profile = useDatasetStore((state) => state.profile)
  const [collapsed, setCollapsed] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [active, setActive] = useState('overview')
  const [mobileNav, setMobileNav] = useState(false)
  const helpCloseRef = useRef<HTMLButtonElement>(null)
  const helpReturnFocus = useRef<HTMLElement | null>(null)
  const hasDataset = Boolean(dataset && profile)
  const isLarge = dataset?.largeFileMode === true
  const nav = useMemo(() => NAV.filter((item) => !(isLarge && item.id === 'ai-imputation')), [isLarge])
  const scrollTo = (id: string) => {
    setActive(id); setMobileNav(false)
    document.getElementById(id)?.scrollIntoView({ behavior: typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }
  useEffect(() => {
    if (!helpOpen) return
    helpReturnFocus.current = document.activeElement as HTMLElement | null
    helpCloseRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setHelpOpen(false); return }
      if (event.key !== 'Tab') return
      const dialog = document.getElementById('help-dialog')
      const focusable = dialog ? [...dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((element) => !element.hasAttribute('disabled')) : []
      if (!focusable.length) return
      const first = focusable[0]!
      const last = focusable.at(-1)!
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); helpReturnFocus.current?.focus() }
  }, [helpOpen])

  return <div className={`${hasDataset ? 'app-shell workspace-shell' : 'app-shell landing-shell'}${collapsed ? ' sidebar-collapsed' : ''}`}>
    {hasDataset && <a className="skip-link" href="#workspace-content">Skip to workspace</a>}
    <header className={`topbar ${hasDataset ? 'workspace-topbar' : 'landing-topbar'}`}>
      {hasDataset ? <div className="topbar-left"><button className="icon-button nav-toggle" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}><span className="menu-glyph" /></button><a className="brand" href="/" aria-label="Excel-Agent home"><BrandMark /><span className="brand-name">EXCEL-AGENT</span></a><span className="topbar-divider" /><div className="dataset-identity"><span className="dataset-label">{dataset?.name}</span><span className="dataset-meta">{profile?.summary.rows.toLocaleString()} rows · {profile?.summary.columns.toLocaleString()} columns</span></div></div> : <a className="brand" href="/" aria-label="Excel-Agent home"><BrandMark /><span className="brand-name">EXCEL-AGENT</span><span className="beta">BETA</span></a>}
      <div className="topbar-actions"><span className="local-pill"><span className="pulse-dot" />{hasDataset ? 'Local processing' : 'Local only'}</span><ThemeControl mode={theme.mode} setMode={theme.setMode} /><button className="icon-button" onClick={() => setHelpOpen(true)} aria-label="Open help">?</button></div>
    </header>
    <div className={hasDataset ? 'workspace-frame' : 'landing-frame'}>
      {hasDataset && <aside className={mobileNav ? 'sidebar open' : 'sidebar'} aria-label="Workspace navigation">
        <div className="sidebar-profile"><span className="sidebar-kicker">CURRENT DATASET</span><strong title={dataset?.name}>{dataset?.name}</strong><span className={`status-chip ${dataset?.largeFileMode ? 'large' : ''}`}>{dataset?.largeFileMode ? 'DuckDB · Large file' : 'In-memory · Ready'}</span></div>
        <nav className="side-nav">{nav.map((item) => <button key={item.id} className={active === item.id ? 'active' : ''} onClick={() => scrollTo(item.id)} aria-current={active === item.id ? 'page' : undefined}><NavIcon name={item.icon} /><span>{item.label}</span></button>)}</nav>
        <div className="sidebar-foot"><Badge tone="success">Verified local</Badge><p>No upload. No server copy. Private processing in this tab.</p></div>
      </aside>}
      {hasDataset && mobileNav && <button className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <main className={hasDataset ? 'workspace-content' : 'workspace-main landing-main'} id={hasDataset ? 'workspace-content' : 'landing-content'}>
        <DataWorkspace />
        <div className={hasDataset ? 'privacy-callout compact' : 'privacy-callout'}><span aria-hidden="true">◇</span><p><strong>{hasDataset ? 'Local by design.' : 'Private by design.'}</strong> Your data never leaves your browser.</p></div>
      </main>
    </div>
    <footer className="site-footer"><span>© 2026 Excel-Agent</span><span>{hasDataset ? 'Processed locally · No dataset upload' : 'Local-first data preparation'}</span><a href="/docs/components">Design system</a></footer>
    {hasDataset && <button className="mobile-nav-button" onClick={() => setMobileNav(!mobileNav)} aria-label="Open workspace navigation" aria-expanded={mobileNav}>☰<span>Menu</span></button>}
    <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} closeRef={helpCloseRef} />
  </div>
}

function HelpDialog({ open, onClose, closeRef }: { open: boolean; onClose: () => void; closeRef: RefObject<HTMLButtonElement | null> }) {
  if (!open) return null
  return <div className="help-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="help-dialog" id="help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title"><button ref={closeRef} className="icon-button help-close" onClick={onClose} aria-label="Close help">×</button><p className="eyebrow">QUICK HELP</p><h2 id="help-title">A calm path from raw file to clean data</h2><ol className="help-steps"><li><strong>Upload</strong><span>Choose a CSV, TSV, Excel or JSON file. It opens in this browser only.</span></li><li><strong>Understand</strong><span>Review rows, columns, types, duplicates and missing values.</span></li><li><strong>Clean</strong><span>Run deterministic Smart Clean rules. Risky changes wait for your approval.</span></li><li><strong>Review</strong><span>Inspect before/after samples, decide individual cells and undo any step.</span></li><li><strong>Export</strong><span>Download CSV, XLSX, JSON, a ZIP bundle or a cleaning report.</span></li></ol><div className="help-privacy"><strong>Privacy</strong><p>Your datasets are processed locally in your browser. Excel-Agent does not upload or store your datasets on its servers. The hosting provider still receives normal request metadata, and exported files remain on your device.</p></div><Button variant="primary" onClick={onClose}>Back to workspace</Button></section></div>
}

function DocsPreview() {
  const [modalOpen, setModalOpen] = useState(false)
  return (
    <main className="docs-page">
      <a className="back-link" href="/">← Back to workspace</a>
      <p className="eyebrow">DESIGN SYSTEM</p>
      <h1>Component preview</h1>
      <p className="muted">A small reference for the reusable interface building blocks.</p>
      <section className="preview-grid">
        <Card><h2>Actions</h2><div className="row"><Button>Primary action</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Quiet action</Button></div></Card>
        <Card><h2>Status</h2><div className="row"><Badge tone="success">Ready</Badge><Badge tone="warning">Review</Badge><Badge tone="danger">Issue</Badge><Badge>Neutral</Badge></div></Card>
        <Card><h2>Tabs</h2><Tabs items={['Overview', 'Columns', 'History']} /></Card>
        <Card><h2>Loading</h2><Skeleton /><Skeleton width="70%" /></Card>
        <Card><h2>Dialog</h2><Button onClick={() => setModalOpen(true)}>Open dialog</Button><Modal open={modalOpen} title="Example dialog" onClose={() => setModalOpen(false)}>Dialogs keep focus on a single task.</Modal></Card>
        <Card><h2>Toast</h2><Toast>Changes saved locally</Toast></Card>
      </section>
    </main>
  )
}

export default function App() {
  const theme = useTheme()
  if (window.location.pathname === '/docs/components') return <DocsPreview />
  return <WorkspaceShell theme={theme} />
}
