import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, Bell, Building2, ChevronRight, CircleCheck, ClipboardCheck,
  FileText, FolderClosed, GitPullRequest, Layers3, LayoutDashboard, Upload,
} from 'lucide-react'
import { api } from './api'
import DocumentComparison, { ChangeTable } from './DocumentComparison'
import SignIn from './SignIn'
import './App.css'

const navigation = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderClosed },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'reviews', label: 'Reviews', icon: ClipboardCheck },
  { id: 'alerts', label: 'Alerts', icon: Bell },
]

const descriptions = {
  dashboard: 'Track project documents, changes and reviews in your organisation.',
  projects: 'Browse projects in your organisation.',
  documents: 'Compare two TXT versions and see the latest status of project documents.',
  reviews: 'See the changes that are waiting for review.',
  alerts: 'See project updates that need your attention.',
}

const activityIcons = {
  version: { icon: Upload, tone: 'blue' },
  approved: { icon: CircleCheck, tone: 'green' },
  review: { icon: ClipboardCheck, tone: 'amber' },
}

function currentPage() {
  const id = window.location.hash.slice(1)
  return navigation.find((item) => item.id === id) ?? navigation[0]
}

function Sidebar({ page, user }) {
  return (
    <aside className="sidebar">
      <a className="brand" href="#dashboard">
        <span className="brand-icon"><Layers3 size={22} aria-hidden="true" /></span>
        Project Change Desk
      </a>

      <div className="sidebar-content">
        <nav aria-label="Main navigation">
          <p className="sidebar-label">Workspace</p>
          {navigation.map(({ id, label, icon: Icon }) => (
            <a className="nav-link" key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>

        <div className="sidebar-organisations">
          <p className="sidebar-label">Organisation</p>
          <div className="organisation-link">
            <span className="organisation-initial" aria-hidden="true">{user.organisationName[0]}</span>
            {user.organisationName}
          </div>
        </div>
      </div>

    </aside>
  )
}

function Header({ page, user, onSignOut, signingOut }) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span>Workspace</span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong>{page}</strong>
      </div>
      <div className="account-controls">
        <Building2 size={17} aria-hidden="true" />
        <span>{user.name}</span>
        <button className="workspace-button" type="button" onClick={onSignOut} disabled={signingOut}>Sign out</button>
      </div>
    </header>
  )
}

function OverviewBanner({ marketing }) {
  return (
    <section className="overview-banner" aria-labelledby="overview-heading">
      <div className="blueprint" aria-hidden="true">
        <div className="floor-plan">
          <i className="room room-one" />
          <i className="room room-two" />
          <i className="room room-three" />
          <i className="room room-four" />
          <i className="room room-five" />
          <i className="room room-six" />
        </div>
      </div>
      <div className="overview-content">
        <h2 id="overview-heading">Project change overview</h2>
        <p>{marketing ? 'See the changes approved for your organisation.' : 'See what’s changed, what’s been approved and what’s waiting for review.'}</p>
        <a className="overview-link" href="#reviews">{marketing ? 'View approved changes' : 'View pending reviews'} <ArrowRight size={16} aria-hidden="true" /></a>
      </div>
    </section>
  )
}

function SummaryCard({ label, value, icon: Icon, tone, page }) {
  return (
    <a className="summary-card" href={`#${page}`}>
      <span className={`icon-tile ${tone}`}><Icon size={20} aria-hidden="true" /></span>
      <ArrowRight className="summary-arrow" size={16} aria-hidden="true" />
      <span className="summary-value">{value}</span>
      <span className="summary-label">{label}</span>
    </a>
  )
}

function DocumentTable({ versions, projects, preview = false }) {
  return (
    <section className="panel" aria-labelledby="documents-heading">
      <div className="panel-heading">
        <h2 id="documents-heading">{preview ? 'Document versions' : 'Version history'}</h2>
        {preview && <a className="text-link" href="#documents">View all <ArrowRight size={15} aria-hidden="true" /></a>}
      </div>
      {versions.length === 0 ? <p className="panel-message">No TXT versions have been uploaded.</p> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Version</th>
                {!preview && <th scope="col">Uploaded by</th>}
                <th scope="col">Uploaded</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((version) => (
                <tr key={version.id}>
                  <th scope="row">
                    <div className="document-name">
                      <span className="document-icon"><FileText size={17} aria-hidden="true" /></span>
                      <div><strong>{version.name}</strong><span>{projects.find(({ id }) => id === version.project)?.name}</span></div>
                    </div>
                  </th>
                  <td><span className="version">v{version.number}</span></td>
                  {!preview && <td>{version.uploader}</td>}
                  <td><time dateTime={version.uploadedAt}>{new Date(version.uploadedAt).toLocaleString()}</time></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function RecentActivity({ items }) {
  return (
    <section className="panel" aria-labelledby="activity-heading">
      <div className="panel-heading"><h2 id="activity-heading">Recent activity</h2></div>
      {items.length === 0 ? <p className="panel-message">No recent activity.</p> : (
        <ol className="activity-list">
          {items.map(({ id, kind, title, detail, date }) => {
            const { icon: Icon, tone } = activityIcons[kind]
            return (
              <li key={id}>
                <span className={`activity-icon ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                <div>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                  <p className="activity-date"><time dateTime={date}>{new Date(date).toLocaleString()}</time></p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function Projects({ data, visibleChanges, marketing }) {
  return (
    <div className="project-grid">
      {data.projects.map((project) => (
        <article className="panel project-card" key={project.id}>
          <span className="icon-tile blue"><FolderClosed size={20} aria-hidden="true" /></span>
          <h2>{project.name}</h2>
          <p>{data.user.organisationName} · {project.code}</p>
          <dl>
            {!marketing && <div><dt>Document versions</dt><dd>{data.versions.filter((version) => version.project === project.id).length}</dd></div>}
            <div><dt>{marketing ? 'Approved changes' : 'Pending changes'}</dt><dd>{visibleChanges.filter((change) => change.project === project.id).length}</dd></div>
          </dl>
        </article>
      ))}
    </div>
  )
}

function Reviews({ items, projects, marketing, onDecision, deciding }) {
  const title = marketing ? 'Approved changes' : 'Pending changes'
  return (
    <section className="panel" aria-labelledby="reviews-heading">
      <div className="panel-heading"><h2 id="reviews-heading">{title}</h2></div>
      {items.length ? (
        <ChangeTable changes={items} projects={projects} onDecision={onDecision} deciding={deciding} />
      ) : <p className="panel-message">{marketing ? 'No changes have been approved.' : 'No changes are waiting for review.'}</p>}
    </section>
  )
}

function Alerts({ items }) {
  return (
    <section className="panel" aria-labelledby="alerts-heading">
      <div className="panel-heading"><h2 id="alerts-heading">Open alerts</h2></div>
      {items.length === 0 ? <p className="panel-message">No open alerts.</p> : (
        <ul className="activity-list">
          {items.map((alert) => (
            <li key={alert.id}>
              <span className="activity-icon violet"><Bell size={16} aria-hidden="true" /></span>
              <div>
                <h3>{alert.department} · Change approved</h3>
                <p>{alert.projectName} · v{alert.version}</p>
                {alert.suggestedAction && <p>{alert.suggestedAction}</p>}
                <p className="activity-date"><time dateTime={alert.createdAt}>{new Date(alert.createdAt).toLocaleString()}</time></p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function getActivity({ projects, versions, changes }) {
  function projectName(id) {
    return projects.find((project) => project.id === id)?.name
  }

  const uploads = versions.map((version) => ({
    id: `version-${version.id}`,
    kind: 'version',
    title: 'New version uploaded',
    detail: `${projectName(version.project)} · v${version.number}`,
    date: version.uploadedAt,
  }))
  const decisions = changes.filter((change) => change.decidedAt).map((change) => ({
    id: `change-${change.id}`,
    kind: change.status === 'Approved' ? 'approved' : 'review',
    title: `Change ${change.status.toLowerCase()}`,
    detail: `${projectName(change.project)} · v${change.version} · ${change.aiDetails ? 'AI change' : 'line'} ${change.line}`,
    date: change.decidedAt,
  }))
  return [...uploads, ...decisions].sort((first, second) => second.date.localeCompare(first.date)).slice(0, 4)
}

function Workspace({ data, refresh, onSessionExpired }) {
  const [page, setPage] = useState(currentPage)
  const [projectId, setProjectId] = useState('')
  const [error, setError] = useState('')
  const [deciding, setDeciding] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    function handleNavigation() {
      setPage(currentPage())
      setError('')
      window.scrollTo(0, 0)
    }

    window.addEventListener('hashchange', handleNavigation)
    return () => window.removeEventListener('hashchange', handleNavigation)
  }, [])

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      await api('/logout', { method: 'POST' })
      onSessionExpired()
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setError(error.message)
    } finally {
      setSigningOut(false)
    }
  }

  async function decide(id, status, comment) {
    setDeciding(true)
    setError('')
    try {
      await api(`/changes/${id}/decision`, { method: 'POST', body: { status, comment } })
      await refresh()
      return true
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setError(error.message)
    } finally {
      setDeciding(false)
    }
  }

  const marketing = data.user.role === 'marketing'
  const onDecision = data.user.role === 'reviewer' ? decide : undefined
  const visibleChanges = data.changes.filter(({ status }) => status === (marketing ? 'Approved' : 'Pending'))
  const project = data.projects.find(({ id }) => id === projectId) ?? data.projects[0]
  const reviews = <Reviews items={visibleChanges} projects={data.projects} marketing={marketing} onDecision={onDecision} deciding={deciding} />

  return (
    <div className="app-shell" style={{ '--organisation-brand': data.user.brandColor }}>
      <Sidebar page={page.id} user={data.user} />
      <div className="workspace">
        <Header page={page.label} user={data.user} onSignOut={signOut} signingOut={signingOut} />
        <main className="main-content">
          <div className="page-heading">
            <div>
              <h1>{page.label}</h1>
              <p>{marketing && ['reviews', 'documents'].includes(page.id) ? 'See approved changes in your organisation.' : descriptions[page.id]}</p>
            </div>
          </div>
          {error && <p className="panel-message upload-error" role="alert">{error}</p>}

          {page.id === 'dashboard' && (
            <>
              <OverviewBanner marketing={marketing} />
              <section className="summary-grid" aria-label="Workspace totals">
                <SummaryCard label="Active projects" value={data.projects.length} icon={FolderClosed} tone="blue" page="projects" />
                {!marketing && <SummaryCard label="Document versions" value={data.versions.length} icon={Layers3} tone="blue" page="documents" />}
                <SummaryCard label={marketing ? 'Approved changes' : 'Pending changes'} value={visibleChanges.length} icon={GitPullRequest} tone="amber" page="reviews" />
                <SummaryCard label="Open alerts" value={data.alerts.length} icon={Bell} tone="violet" page="alerts" />
              </section>
              <div className="dashboard-panels">
                {marketing ? reviews : <DocumentTable versions={data.versions.slice(0, 4)} projects={data.projects} preview />}
                <RecentActivity items={getActivity(data)} />
              </div>
            </>
          )}
          {page.id === 'projects' && <Projects data={data} visibleChanges={visibleChanges} marketing={marketing} />}
          {page.id === 'documents' && (marketing ? reviews : (
            <div className="documents-page">
              {data.projects.length > 1 && (
                <label className="version-picker">Project
                  <select value={project.id} onChange={(event) => setProjectId(event.target.value)}>
                    {data.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
              )}
              {project && <DocumentComparison key={project.id} data={data} project={project} refresh={refresh} onSessionExpired={onSessionExpired} onDecision={onDecision} deciding={deciding} />}
              <DocumentTable versions={data.versions.filter((version) => version.project === project?.id)} projects={data.projects} />
            </div>
          ))}
          {page.id === 'reviews' && reviews}
          {page.id === 'alerts' && <Alerts items={data.alerts} />}
        </main>
      </div>
    </div>
  )
}

function App() {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState('')
  const sessionGeneration = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    api('/workspace', { signal: controller.signal }).then(setData).catch((error) => {
      if (controller.signal.aborted) return
      if (error.status === 401) setData(null)
      else setError(error.message)
    })
    return () => controller.abort()
  }, [])

  async function signIn() {
    const workspace = await api('/workspace')
    sessionGeneration.current += 1
    setData(workspace)
  }

  function endSession() {
    sessionGeneration.current += 1
    setData(null)
  }

  async function refresh() {
    const generation = sessionGeneration.current
    const workspace = await api('/workspace')
    if (generation === sessionGeneration.current) setData(workspace)
  }

  if (error) {
    return <main className="sign-in"><div className="panel sign-in-form"><h1>Project Change Desk</h1><p role="alert">{error}</p><button className="workspace-button" type="button" onClick={() => window.location.reload()}>Retry</button></div></main>
  }
  if (data === undefined) return <main className="sign-in"><p role="status">Loading workspace…</p></main>
  if (data === null) return <SignIn onSignIn={signIn} />
  return <Workspace data={data} refresh={refresh} onSessionExpired={endSession} />
}

export default App
