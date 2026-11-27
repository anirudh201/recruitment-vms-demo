import { useEffect, useState } from 'react'
import { Spinner } from './Loading'
import {
  cancelInterview,
  getInterviews,
  getUpcomingInterviews,
  scheduleInterview,
  setJoiningDates,
  type CandidateSubmission,
  type Interview,
  type InterviewMode,
} from '../api/client'
import { formatDate, formatDateTime } from '../dashboardStats'

const MODE_LABELS: Record<InterviewMode, string> = { ONLINE: 'Online', IN_PERSON: 'In person', PHONE: 'Phone' }

// Interview rounds for one submission: list, schedule, cancel.
export function InterviewsSection({ token, submission, canEdit, onChanged }: {
  token: string | null
  submission: CandidateSubmission
  canEdit: boolean
  onChanged: (message: string) => Promise<void>
}) {
  const [items, setItems] = useState<Interview[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ when: '', round: '', mode: 'ONLINE' as InterviewMode, interviewer: '', location: '', notes: '' })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    getInterviews(token, submission.id)
      .then((rows) => { if (!cancelled) setItems(rows) })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load interviews.') })
    return () => { cancelled = true }
  }, [token, submission.id, version])

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!token) return
    if (!form.when || !form.round.trim()) return setError('Enter the date, time and round.')
    setBusy(true)
    setError(null)
    try {
      const text = (value: string) => value.trim() || null
      // datetime-local is the viewer's local time; send it as an exact instant
      await scheduleInterview(token, submission.id, {
        scheduled_at: new Date(form.when).toISOString(), round: form.round.trim(), mode: form.mode,
        interviewer: text(form.interviewer), location: text(form.location), notes: text(form.notes),
      })
      setAdding(false)
      setForm({ when: '', round: '', mode: 'ONLINE', interviewer: '', location: '', notes: '' })
      setVersion((v) => v + 1)
      await onChanged(`Interview scheduled for ${submission.candidate_name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to schedule the interview.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(interview: Interview) {
    if (!token || !window.confirm(`Remove the ${interview.round} interview on ${formatDateTime(interview.scheduled_at)}?`)) return
    setError(null)
    try {
      await cancelInterview(token, interview.id)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove the interview.')
    }
  }

  return (
    <section className="cd-drawer-section" aria-label="Interviews">
      <div className="cd-cv-head">
        <h3>Interviews</h3>
        {canEdit && !adding && <button type="button" className="cd-link" onClick={() => setAdding(true)}>+ Schedule interview</button>}
      </div>
      {items === null && !error ? <p className="cd-hint">Loading…</p> : items && items.length === 0 && !adding ? (
        <p className="cd-hint">No interviews scheduled.</p>
      ) : (
        <ol className="cd-timeline">
          {(items ?? []).map((interview) => (
            <li key={interview.id}>
              <div className="cd-timeline-title"><strong>{interview.round}</strong> · {MODE_LABELS[interview.mode]}</div>
              <div className="cd-timeline-meta">
                {formatDateTime(interview.scheduled_at)}{interview.interviewer ? ` · with ${interview.interviewer}` : ''}
                {canEdit && <> · <button type="button" className="cd-link" onClick={() => void remove(interview)}>Remove</button></>}
              </div>
              {interview.location && (
                <div className="cd-timeline-note">
                  {/^https?:\/\//i.test(interview.location) ? <a href={interview.location} target="_blank" rel="noopener noreferrer">Join link</a> : interview.location}
                </div>
              )}
              {interview.notes && <div className="cd-timeline-note">{interview.notes}</div>}
            </li>
          ))}
        </ol>
      )}
      {adding && (
        <form className="cd-form-grid" onSubmit={save}>
          <label className="cd-field"><span>Date and time *</span><input type="datetime-local" value={form.when} onChange={set('when')} required /></label>
          <label className="cd-field"><span>Round *</span><input value={form.round} onChange={set('round')} maxLength={100} placeholder="e.g. Technical 1" required /></label>
          <label className="cd-field">
            <span>Mode</span>
            <select value={form.mode} onChange={set('mode')}>
              {(Object.keys(MODE_LABELS) as InterviewMode[]).map((mode) => <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>)}
            </select>
          </label>
          <label className="cd-field"><span>Interviewer</span><input value={form.interviewer} onChange={set('interviewer')} maxLength={200} /></label>
          <label className="cd-field cd-field-wide">
            <span>{form.mode === 'IN_PERSON' ? 'Address' : 'Meeting link / number'}</span>
            <input value={form.location} onChange={set('location')} maxLength={500} />
          </label>
          <label className="cd-field cd-field-wide"><span>Notes</span><input value={form.notes} onChange={set('notes')} maxLength={2000} /></label>
          <div className="cd-feedback-actions cd-field-wide">
            <button type="submit" disabled={busy}>{busy ? <><Spinner />Saving…</> : 'Save interview'}</button>
            <button type="button" className="cd-secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
    </section>
  )
}

// Expected and actual joining dates (shown once there is an offer).
export function JoiningFact({ token, submission, canEdit, onChanged }: {
  token: string | null
  submission: CandidateSubmission
  canEdit: boolean
  onChanged: (message: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [expected, setExpected] = useState(submission.expected_joining_date ?? '')
  const [actual, setActual] = useState(submission.joining_date ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      await setJoiningDates(token, submission.id, { expected_joining_date: expected || null, joining_date: actual || null })
      setEditing(false)
      await onChanged('Joining dates saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the dates.')
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <span className="rv-ctc-edit">
        <label>Expected <input type="date" value={expected} onChange={(event) => setExpected(event.target.value)} /></label>
        <label>Joined <input type="date" value={actual} onChange={(event) => setActual(event.target.value)} /></label>
        <button type="button" className="cd-link" disabled={busy} onClick={() => void save()}>{busy ? <><Spinner />Saving…</> : 'Save'}</button>
        <button type="button" className="cd-link" onClick={() => setEditing(false)}>Cancel</button>
        {error && <small className="rs-error" role="alert">{error}</small>}
      </span>
    )
  }
  return (
    <>
      {submission.joining_date ? `Joined ${formatDate(submission.joining_date)}` : submission.expected_joining_date ? `Expected ${formatDate(submission.expected_joining_date)}` : 'Not recorded'}
      {canEdit && <button type="button" className="cd-link rv-ctc-link" onClick={() => setEditing(true)}>Edit</button>}
    </>
  )
}

// Dashboard: the next two weeks of interviews (a TAS sees their own jobs, the Super Admin all).
export function UpcomingInterviews({ token, hideClients }: { token: string; hideClients: boolean }) {
  const [items, setItems] = useState<Interview[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getUpcomingInterviews(token)
      .then((rows) => { if (active) setItems(rows) })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load interviews.') })
    return () => { active = false }
  }, [token])

  return (
    <section className="vx-card vx-interviews" aria-label="Upcoming interviews">
      <div className="vx-card-head">
        <h2>Upcoming interviews</h2>
        <span className="vx-card-sub">Next 14 days</span>
      </div>
      {error ? <p className="error-message" role="alert">{error}</p> : items === null ? <p className="vx-empty">Loading…</p> : items.length === 0 ? (
        <p className="vx-empty">No interviews scheduled. Open a candidate and use “Schedule interview”.</p>
      ) : (
        <ol className="vx-job-list">
          {items.map((interview) => (
            <li key={interview.id} className="vx-interview-row">
              <span className="vx-job-main">
                <strong>{interview.candidate_name} · {interview.round}</strong>
                <span>{[interview.job_title, hideClients ? null : interview.client_name, MODE_LABELS[interview.mode], interview.interviewer && `with ${interview.interviewer}`].filter(Boolean).join(' • ')}</span>
              </span>
              <span className="vx-job-count">{formatDateTime(interview.scheduled_at)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
