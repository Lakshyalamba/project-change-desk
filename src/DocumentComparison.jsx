import { useState } from 'react'
import { FileText, Upload } from 'lucide-react'
import { api } from './api'
import './DocumentComparison.css'

const statusTone = {
  Pending: 'amber',
  Approved: 'green',
  Rejected: 'rejected',
}

function VersionCard({ label, file, uploadLabel, reading, onUpload }) {
  return (
    <div className="upload-card">
      <div className="upload-heading">
        <span className="icon-tile blue"><FileText size={19} aria-hidden="true" /></span>
        <h3>{label}</h3>
        {file && <span className="version">v{file.number}</span>}
      </div>

      <div className="upload-metadata">
        {file ? (
          <>
            <strong>{file.name}</strong>
            <p>Uploaded by {file.uploader}</p>
            <p><time dateTime={file.uploadedAt}>{new Date(file.uploadedAt).toLocaleString()}</time></p>
          </>
        ) : <p>No version uploaded</p>}
      </div>

      {onUpload && (
        <label className="file-picker">
          <input
            type="file"
            accept=".txt"
            aria-label={uploadLabel}
            disabled={reading}
            onChange={onUpload}
          />
          <Upload size={16} aria-hidden="true" />
          {reading ? 'Saving TXT file…' : uploadLabel}
        </label>
      )}
    </div>
  )
}

function LineValue({ value, ai }) {
  if (value === null) return <span className="line-note">{ai ? 'No value' : 'No line'}</span>
  if (value === '') return <span className="line-note">Blank line</span>
  return <code>{value}</code>
}

function GeminiDetails({ details }) {
  return (
    <details className="change-details">
      <summary>Evidence and impact</summary>
      <dl>
        <dt>Old evidence</dt><dd>{details.oldEvidence}</dd>
        <dt>New evidence</dt><dd>{details.newEvidence}</dd>
        <dt>Affected department</dt><dd>{details.affectedDepartment}</dd>
        <dt>Suggested action</dt><dd>{details.suggestedAction}</dd>
        <dt>Uncertainty</dt><dd>{details.uncertainty}</dd>
      </dl>
    </details>
  )
}

function ReviewForm({ change, onDecision, deciding }) {
  const [comment, setComment] = useState('')
  const label = `${change.aiDetails ? 'change' : 'line'} ${change.line} in version ${change.version}`
  const disabled = deciding || !comment.trim()

  async function submit(event) {
    event.preventDefault()
    const status = event.nativeEvent.submitter?.value
    if (!status || disabled || status === change.status) return
    if (await onDecision(change.id, status, comment.trim())) setComment('')
  }

  return (
    <form className="review-form" onSubmit={submit}>
      <label>
        Review comment
        <textarea aria-label={`Review comment for ${label}`} rows={2} maxLength={600} required
          value={comment} onChange={(event) => setComment(event.target.value)} disabled={deciding} />
      </label>
      <div className="change-actions">
        <button type="submit" value="Approved" aria-label={`Approve ${label}`} aria-pressed={change.status === 'Approved'}
          disabled={disabled || change.status === 'Approved'}>Approve</button>
        <button type="submit" value="Rejected" aria-label={`Reject ${label}`} aria-pressed={change.status === 'Rejected'}
          disabled={disabled || change.status === 'Rejected'}>Reject</button>
      </div>
    </form>
  )
}

export function ChangeTable({ changes, projects, onDecision, deciding }) {
  const showDetails = changes.some((change) => change.aiDetails)
  return (
    <div className="table-scroll">
      <table className="change-table" aria-label="Document changes">
        <thead>
          <tr>
            {projects && <th className="change-project" scope="col">Project</th>}
            <th className="change-line" scope="col">{showDetails ? 'Change' : 'Line'}</th>
            <th scope="col">Old value</th>
            <th scope="col">New value</th>
            {showDetails && <th className="change-detail-column" scope="col">Details</th>}
            <th scope="col">Decision</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => (
            <tr key={change.id}>
              {projects && (
                <td>{projects.find(({ id }) => id === change.project)?.name} · v{change.version}</td>
              )}
              <th scope="row">{change.aiDetails ? <><span className="line-note">Gemini</span> {change.line}</> : change.line}</th>
              <td><LineValue value={change.oldValue} ai={Boolean(change.aiDetails)} /></td>
              <td><LineValue value={change.newValue} ai={Boolean(change.aiDetails)} /></td>
              {showDetails && <td>{change.aiDetails ? <GeminiDetails details={change.aiDetails} /> : <span className="line-note">Rule-based</span>}</td>}
              <td>
                <span className={`status ${statusTone[change.status]}`} aria-live="polite">{change.status}</span>
                {change.review && (
                  <div className="review-note">
                    <p>{change.review.reviewerName ?? 'Reviewer'} · <time dateTime={change.decidedAt}>{new Date(change.decidedAt).toLocaleString()}</time></p>
                    {change.review.comment && <p>{change.review.comment}</p>}
                  </div>
                )}
                {onDecision && <ReviewForm change={change} onDecision={onDecision} deciding={deciding} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DocumentComparison({ data, project, refresh, onSessionExpired, onDecision, deciding }) {
  const { role } = data.user
  const [selectedVersion, setSelectedVersion] = useState(null)
  const [reading, setReading] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState('')
  const history = data.versions.filter((version) => version.project === project.id)
  const latest = history[0]?.number ?? 0
  const selectedNumber = selectedVersion ?? latest
  const oldFile = history.find(({ number }) => number === Math.max(1, selectedNumber - 1))
  const newFile = selectedNumber > 1 ? history.find(({ number }) => number === selectedNumber) : undefined
  const changes = data.changes.filter((change) => change.project === project.id && change.version === selectedNumber)
  const canUpload = role === 'designer' && selectedNumber === latest
  const comparisonStatus = newFile?.comparisonStatus
  const legacyComparison = newFile && !comparisonStatus
  const canRetry = comparisonStatus === 'failed' || comparisonStatus === 'pending'
  const busy = reading || retrying

  async function handleUpload(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return

    setError('')
    if (!file.name.toLowerCase().endsWith('.txt') || file.size > 128 * 1024) {
      setError('Choose a TXT file up to 128 KiB.')
      return
    }

    setReading(true)
    try {
      let text
      try {
        const bytes = await file.arrayBuffer()
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
      } catch {
        throw new Error('This file could not be read as UTF-8 text.')
      }

      await api(`/projects/${encodeURIComponent(project.id)}/versions`, {
        method: 'POST',
        body: { name: file.name, text, previousVersion: latest },
      })
      setSelectedVersion(null)
      await refresh()
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setError(error.message)
    } finally {
      setReading(false)
    }
  }

  async function retryComparison() {
    setRetrying(true)
    setError('')
    try {
      await api(`/projects/${encodeURIComponent(project.id)}/versions/${selectedNumber}/compare`, { method: 'POST' })
      await refresh()
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      else setError(error.message)
    } finally {
      setRetrying(false)
    }
  }

  return (
    <section className="panel comparison-panel" aria-labelledby="comparison-heading">
      <div className="panel-heading">
        <h2 id="comparison-heading">Compare TXT documents</h2>
        <span className="status blue">{legacyComparison ? 'Rule-based' : 'Gemini AI'}</span>
      </div>

      <div className="comparison-body">
        <p>{project.name} · {legacyComparison ? 'Earlier line-by-line comparison.' : 'Gemini compares consecutive TXT versions.'}</p>
        {history.length > 1 && (
          <label className="version-picker">
            Compare versions
            <select value={selectedVersion ?? ''} disabled={busy} onChange={(event) => {
              setSelectedVersion(Number(event.target.value) || null)
              setError('')
            }}>
              <option value="">Latest (v{latest - 1} and v{latest})</option>
              {history.filter(({ number }) => number > 1 && number < latest).map(({ number }) => (
                <option key={number} value={number}>v{number - 1} and v{number}</option>
              ))}
            </select>
          </label>
        )}
        <div className="upload-grid">
          <VersionCard label="Old document" file={oldFile} uploadLabel="Upload first TXT version" reading={busy} onUpload={canUpload && latest === 0 ? handleUpload : undefined} />
          <VersionCard label="New document" file={newFile} uploadLabel="Upload next TXT version" reading={busy} onUpload={canUpload && latest > 0 ? handleUpload : undefined} />
        </div>
        {error && <p className="upload-error" role="alert">{error}</p>}
        {comparisonStatus === 'failed' && <p className="upload-error" role="alert">{newFile.comparisonError}</p>}
      </div>

      <div className="panel-heading comparison-result">
        <h3>Changes</h3>
        <div className="comparison-controls">
          <p role="status">
            {reading && (latest ? 'Saving version and comparing with Gemini…' : 'Saving TXT version…')}
            {retrying && 'Comparing with Gemini…'}
            {!busy && !newFile && 'Two versions are needed to compare.'}
            {!busy && comparisonStatus === 'running' && 'Comparison in progress. Reload to check its status.'}
            {!busy && (legacyComparison || comparisonStatus === 'completed') && (
              changes.length ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'No differences found.'
            )}
          </p>
          {canRetry && <button className="workspace-button" type="button" onClick={retryComparison} disabled={busy}>Retry Gemini comparison</button>}
        </div>
      </div>
      {changes.length > 0 && <ChangeTable changes={changes} onDecision={onDecision} deciding={deciding} />}
    </section>
  )
}
