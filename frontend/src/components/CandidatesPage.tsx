import ResumePreview from './ResumePreview'
import { InterviewsSection, JoiningFact } from './CandidateExtras'
import { showBlob } from '../showBlob'
import { LoadingNote, SkeletonTable, Spinner } from './Loading'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatCtc } from '../positionFormat'
import {
  fetchSubmissionResume,
  getSubmissionHistory,
  parseResume,
  setOfferedCtc,
  uploadSubmissionResume,
  type ResumeFields,
  submitCandidate,
  updateSubmissionStatus,
  type CandidatePermissions,
  type CandidateSubmission,
  type Client,
  type Job,
  type SubmissionHistoryEntry,
} from '../api/client'
import {
  DROPPED_STATUSES,
  IN_PROCESS_STATUSES,
  PLACED_STATUSES,
  STAGE_ORDER,
  statusLabel,
  formatDate,
  formatDateTime,
} from '../dashboardStats'

// Filters other pages can pre-set (e.g. "Candidates (3)" on a client, vendor or job row).
export type CandidateFilters = {
  clientId?: number | null
  vendorId?: number | 'internal' | null
  jobId?: number | null
  status?: string
  // Open the submit form straight away (e.g. "Submit candidate" on a requirement).
  openSubmit?: boolean
  // Pre-fill the search box (global search)
  search?: string
}

type Props = {
  token: string | null
  submissions: CandidateSubmission[]
  jobs: Job[]
  clients: Client[]
  loading: boolean
  permissions: CandidatePermissions
  initialFilters?: CandidateFilters
  loadError?: string | null
  onReload: () => Promise<void>
  onOpenJob: (jobId: number) => void
  // who is signed in: a TAS may change only candidates on jobs they own; the Super Admin may change all
  currentUserId?: number | null
  isSuperAdmin?: boolean
}

type Banner = { kind: 'success' | 'error'; text: string } | null

const PAGE_SIZE = 12

function groupOf(status: string): 'inprocess' | 'placed' | 'dropped' {
  if (PLACED_STATUSES.includes(status)) return 'placed'
  if (DROPPED_STATUSES.includes(status)) return 'dropped'
  return 'inprocess'
}

function matchesStatus(status: string, filter: string): boolean {
  if (filter === 'all') return true
  if (filter === 'group:inprocess') return IN_PROCESS_STATUSES.includes(status)
  if (filter === 'group:placed') return PLACED_STATUSES.includes(status)
  if (filter === 'group:dropped') return DROPPED_STATUSES.includes(status)
  return status === filter
}

function CandidateStatusBadge({ status }: { status: string }) {
  return <span className={`cd-badge cd-badge-${groupOf(status)} cd-badge-${status.toLowerCase().replace(/\s+/g, '-')}`}>{statusLabel(status)}</span>
}

const isLink = (value: string) => /^https?:\/\//i.test(value)

// ---------------------------------------------------------------------------
// Submit candidate
// ---------------------------------------------------------------------------

type SubmitForm = {
  job_id: string
  full_name: string
  email: string
  phone: string
  pan_number: string
  total_experience: string
  relevant_experience: string
  current_employer: string
  current_location: string
  highest_qualification: string
  primary_skills: string
  resume_filename: string
  notes: string
}

const RESUME_FIELDS: Array<keyof ResumeFields & keyof SubmitForm> = [
  'full_name', 'email', 'phone', 'pan_number', 'total_experience', 'relevant_experience',
  'current_employer', 'current_location', 'highest_qualification', 'primary_skills',
]

function numberOrNull(value: string): number | null | 'invalid' {
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 'invalid'
}

function SubmitCandidateModal({
  token,
  jobs,
  showClients,
  clientNameOf,
  submittingAs,
  defaultJobId,
  onClose,
  onSubmitted,
}: {
  token: string | null
  jobs: Job[]
  showClients: boolean
  clientNameOf: (clientId: number | null | undefined) => string
  submittingAs: string
  defaultJobId: number | null
  onClose: () => void
  // warning = the candidate was submitted but the resume file could not be attached
  onSubmitted: (created: CandidateSubmission, warning: string | null) => Promise<void>
}) {
  const [form, setForm] = useState<SubmitForm>({
    job_id: defaultJobId && jobs.some((job) => job.id === defaultJobId) ? String(defaultJobId) : '',
    full_name: '',
    email: '',
    phone: '',
    pan_number: '',
    total_experience: '',
    relevant_experience: '',
    current_employer: '',
    current_location: '',
    highest_qualification: '',
    primary_skills: '',
    resume_filename: '',
    notes: '',
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [autoFilled, setAutoFilled] = useState<Set<keyof SubmitForm>>(new Set())
  const [resumeNote, setResumeNote] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)
  const [consent, setConsent] = useState(false)

  const selectedJob = jobs.find((job) => String(job.id) === form.job_id)
  const set = (key: keyof SubmitForm) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [key]: value }))
    // once edited by hand, a value is no longer "from resume"
    setAutoFilled((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  }
  const fromResume = (key: keyof SubmitForm) => (autoFilled.has(key) ? <em className="rs-tag">from resume</em> : null)

  async function handleResume(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!token) return setResumeNote({ kind: 'error', text: 'Your session has expired. Please sign in again.' })
    setResumeNote(null)
    setReading(true)
    try {
      const result = await parseResume(token, file)
      const next = { ...form }
      const filled = new Set<keyof SubmitForm>()
      for (const key of RESUME_FIELDS) {
        const value = result.fields[key]
        const typedByHand = form[key].trim() !== '' && !autoFilled.has(key)
        if (value === null || value === undefined || value === '' || typedByHand) {
          // a value left over from an earlier resume is cleared rather than kept
          if (autoFilled.has(key)) next[key] = ''
          continue
        }
        next[key] = String(value)
        filled.add(key)
      }
      setForm(next)
      setAutoFilled(filled)
      setResumeFile(file)
      setResumeNote(
        filled.size > 0
          ? { kind: 'ok', text: `Filled ${filled.size} field${filled.size === 1 ? '' : 's'} from ${file.name}. Please check them before submitting.` }
          : { kind: 'warn', text: `No details could be read from ${file.name}. Fill in the form below; the resume will still be attached.` },
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read this resume.'
      if (message.startsWith('Unable to read text')) {
        // a valid file we could not read (e.g. a scan): still attach it
        setResumeFile(file)
        setResumeNote({ kind: 'warn', text: `${message}` })
      } else {
        setResumeNote({ kind: 'error', text: message })
      }
    } finally {
      setReading(false)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (!token) return setError('Your session has expired. Please sign in again.')
    if (!form.job_id) return setError('Choose the job this candidate is being submitted for.')
    if (!form.full_name.trim()) return setError('Enter the candidate’s full name.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError('Enter a valid email address.')
    const total = numberOrNull(form.total_experience)
    const relevant = numberOrNull(form.relevant_experience)
    if (total === 'invalid' || relevant === 'invalid') return setError('Experience must be a number of years (0 or more).')
    const pan = form.pan_number.replace(/[\s-]/g, '').toUpperCase()
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return setError('PAN must be 10 characters: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).')

    const text = (value: string) => (value.trim() === '' ? null : value.trim())
    setSaving(true)
    try {
      const created = await submitCandidate(token, {
        job_id: Number(form.job_id),
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: text(form.phone),
        pan_number: pan || null,
        total_experience: total,
        relevant_experience: relevant,
        current_employer: text(form.current_employer),
        current_location: text(form.current_location),
        highest_qualification: text(form.highest_qualification),
        primary_skills: text(form.primary_skills),
        resume_filename: text(form.resume_filename),
        notes: text(form.notes),
        consent,
      })
      let warning: string | null = null
      if (resumeFile) {
        try {
          await uploadSubmissionResume(token, created.id, resumeFile)
        } catch (err) {
          warning = err instanceof Error ? err.message : 'The resume could not be attached.'
        }
      }
      await onSubmitted(created, warning)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit the candidate.')
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="job-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="job-details-modal cd-submit-modal" role="dialog" aria-modal="true" aria-labelledby="cd-submit-title" onSubmit={handleSubmit}>
        <div className="cd-modal-head">
          <div>
            <h2 id="cd-submit-title">Submit Candidate</h2>
            <p>{submittingAs}</p>
          </div>
          <button type="button" className="job-modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>

        {jobs.length === 0 ? (
          <p className="cd-empty-note">
            There are no open jobs available to you yet. Candidates can only be submitted to open jobs
            that are assigned to you.
          </p>
        ) : (
          <>
            <div className="cd-form-grid">
              <div className="cd-field-wide rs-upload">
                <div className="rs-upload-text">
                  <strong>Resume</strong>
                  <small>{resumeFile ? resumeFile.name : 'PDF or DOCX, up to 10 MB. Details below are filled in from it.'}</small>
                </div>
                <div className="rs-upload-actions">
                  {resumeFile && !reading && (
                    <button type="button" className="rs-remove" onClick={() => { setResumeFile(null); setResumeNote(null) }}>Remove</button>
                  )}
                  <label className={`rs-pick${reading ? ' rs-busy' : ''}`}>
                    {reading ? <><Spinner />Reading resume…</> : resumeFile ? 'Replace' : 'Upload resume'}
                    <input
                      type="file"
                      hidden
                      aria-label="Upload resume"
                      accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={(event) => void handleResume(event)}
                      disabled={reading || saving}
                    />
                  </label>
                </div>
                {resumeNote && <p className={`rs-note rs-note-${resumeNote.kind}`} role={resumeNote.kind === 'error' ? 'alert' : 'status'}>{resumeNote.text}</p>}
              </div>

              <label className="cd-field cd-field-wide">
                <span>Job *</span>
                <select value={form.job_id} onChange={set('job_id')} required>
                  <option value="">Select a job…</option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {showClients ? `${job.title} — ${clientNameOf(job.client_id)}` : job.title}
                    </option>
                  ))}
                </select>
                {selectedJob && showClients && <small>Client: <strong>{clientNameOf(selectedJob.client_id)}</strong></small>}
              </label>

              <label className="cd-field"><span>Full name *{fromResume('full_name')}</span><input value={form.full_name} onChange={set('full_name')} className={autoFilled.has('full_name') ? 'rs-filled' : undefined} maxLength={200} required /></label>
              <label className="cd-field"><span>Email *{fromResume('email')}</span><input type="email" value={form.email} onChange={set('email')} className={autoFilled.has('email') ? 'rs-filled' : undefined} maxLength={320} required /></label>
              <label className="cd-field"><span>Phone{fromResume('phone')}</span><input value={form.phone} onChange={set('phone')} className={autoFilled.has('phone') ? 'rs-filled' : undefined} maxLength={30} /></label>
              <label className="cd-field"><span>PAN number{fromResume('pan_number')}</span><input value={form.pan_number} onChange={set('pan_number')} className={autoFilled.has('pan_number') ? 'rs-filled cd-pan' : 'cd-pan'} maxLength={10} placeholder="ABCDE1234F" autoComplete="off" spellCheck={false} aria-describedby="pan-hint" /><small id="pan-hint">10 characters: 5 letters, 4 digits, 1 letter.</small></label>
              <label className="cd-field"><span>Current location{fromResume('current_location')}</span><input value={form.current_location} onChange={set('current_location')} className={autoFilled.has('current_location') ? 'rs-filled' : undefined} maxLength={200} /></label>
              <label className="cd-field"><span>Total experience (years){fromResume('total_experience')}</span><input type="number" min="0" step="0.1" value={form.total_experience} onChange={set('total_experience')} className={autoFilled.has('total_experience') ? 'rs-filled' : undefined} /></label>
              <label className="cd-field"><span>Relevant experience (years){fromResume('relevant_experience')}</span><input type="number" min="0" step="0.1" value={form.relevant_experience} onChange={set('relevant_experience')} className={autoFilled.has('relevant_experience') ? 'rs-filled' : undefined} /></label>
              <label className="cd-field"><span>Current employer{fromResume('current_employer')}</span><input value={form.current_employer} onChange={set('current_employer')} className={autoFilled.has('current_employer') ? 'rs-filled' : undefined} maxLength={200} /></label>
              <label className="cd-field"><span>Highest qualification{fromResume('highest_qualification')}</span><input value={form.highest_qualification} onChange={set('highest_qualification')} className={autoFilled.has('highest_qualification') ? 'rs-filled' : undefined} maxLength={300} /></label>
              <label className="cd-field cd-field-wide"><span>Primary skills{fromResume('primary_skills')}</span><textarea rows={2} value={form.primary_skills} onChange={set('primary_skills')} className={autoFilled.has('primary_skills') ? 'rs-filled' : undefined} placeholder="e.g. Oracle PLM, SQL, Python" /></label>
              {!resumeFile && (
                <label className="cd-field cd-field-wide">
                  <span>Resume link (optional)</span>
                  <input value={form.resume_filename} onChange={set('resume_filename')} maxLength={500} placeholder="https://…" />
                  <small>No file? Paste a shared link to the resume instead.</small>
                </label>
              )}
              <label className="cd-field cd-field-wide"><span>Notes for the TAS</span><textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
            </div>
            <label className="cd-consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>The candidate has agreed that their details and resume may be stored and shared with the client for this and similar roles.</span>
            </label>
            <p className="cd-hint">If this email already exists, the existing candidate profile is reused (consent already given is kept). A candidate can only be submitted once per job.</p>
          </>
        )}

        {error && <p className="error-message" role="alert">{error}</p>}

        <div className="cd-modal-actions">
          <button type="button" className="cd-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving || jobs.length === 0}>{saving ? <><Spinner />Submitting…</> : 'Submit candidate'}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// Detail drawer
// ---------------------------------------------------------------------------

function Fact({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'cd-fact cd-fact-wide' : 'cd-fact'}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function ResumeFact({
  token,
  submission,
  canAttach,
  onChanged,
}: {
  token: string | null
  submission: CandidateSubmission
  canAttach: boolean
  onChanged: (message: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileName = submission.resume_file_name

  async function openFile(download: boolean) {
    if (!token || !fileName) return
    setError(null)
    const isPdf = fileName.toLowerCase().endsWith('.pdf')
    const tab = !download && isPdf ? window.open('', '_blank') : null   // open now so popup blockers allow it
    try {
      showBlob(await fetchSubmissionResume(token, submission.id), fileName, tab)
    } catch (err) {
      tab?.close()
      setError(err instanceof Error ? err.message : 'Unable to open the resume.')
    }
  }

  async function attach(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !token) return
    setBusy(true)
    setError(null)
    try {
      await uploadSubmissionResume(token, submission.id, file)
      await onChanged(`Resume attached for ${submission.candidate_name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach the resume.')
    } finally {
      setBusy(false)
    }
  }

  const picker = (label: string) => (
    <label className="cd-link rs-inline-pick">
      {busy ? <><Spinner />Uploading…</> : label}
      <input type="file" hidden aria-label={label} accept=".pdf,.docx" onChange={(event) => void attach(event)} disabled={busy} />
    </label>
  )

  return (
    <>
      {fileName ? (
        <>
          <span className="rs-file-name" title={fileName}>{fileName}</span>
          <span className="rs-actions">
            <button type="button" className="cd-link" onClick={() => void openFile(false)}>Open</button>
            <button type="button" className="cd-link" onClick={() => void openFile(true)}>Download</button>
            {canAttach && picker('Replace')}
          </span>
        </>
      ) : (
        <>
          {!submission.resume_filename ? 'No file attached' : isLink(submission.resume_filename) ? (
            <a href={submission.resume_filename} target="_blank" rel="noopener noreferrer">Open resume link</a>
          ) : submission.resume_filename}
          {canAttach && <span className="rs-actions">{picker('Attach resume file')}</span>}
        </>
      )}
      {error && <small className="rs-error" role="alert">{error}</small>}
    </>
  )
}

function OfferCtcFact({
  token,
  submission,
  canEdit,
  onChanged,
}: {
  token: string | null
  submission: CandidateSubmission
  canEdit: boolean
  onChanged: (message: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [lakhs, setLakhs] = useState(submission.offered_ctc ? String(submission.offered_ctc / 100000) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!token) return
    const value = lakhs.trim() ? Number(lakhs) : null
    if (value !== null && (!Number.isFinite(value) || value <= 0 || value > 1000)) {
      setError('Enter the annual CTC in lakhs, e.g. 12.5')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await setOfferedCtc(token, submission.id, value === null ? null : Math.round(value * 100000))
      setEditing(false)
      await onChanged(value === null ? 'Offered CTC cleared.' : `Offered CTC saved: ${formatCtc(Math.round(value * 100000))}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the CTC.')
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <span className="rv-ctc-edit">
        <input aria-label="Annual CTC offered in lakhs" type="number" min="0.1" step="0.1" placeholder="e.g. 12.5" value={lakhs} onChange={(event) => setLakhs(event.target.value)} />
        <span>LPA</span>
        <button type="button" className="cd-link" disabled={busy} onClick={() => void save()}>{busy ? <><Spinner />Saving…</> : 'Save'}</button>
        <button type="button" className="cd-link" onClick={() => setEditing(false)}>Cancel</button>
        {error && <small className="rs-error" role="alert">{error}</small>}
      </span>
    )
  }
  return (
    <>
      {submission.offered_ctc ? formatCtc(submission.offered_ctc) : 'Not recorded'}
      {canEdit && (
        <button type="button" className="cd-link rv-ctc-link" onClick={() => setEditing(true)}>
          {submission.offered_ctc ? 'Edit' : 'Add CTC'}
        </button>
      )}
    </>
  )
}

function SubmissionDrawer({
  token,
  submission,
  permissions,
  canUpdate,
  showClients,
  onClose,
  onOpenJob,
  onFilterClient,
  onFilterVendor,
  onChanged,
}: {
  token: string | null
  submission: CandidateSubmission
  permissions: CandidatePermissions
  canUpdate: boolean
  showClients: boolean
  onClose: () => void
  onOpenJob: (jobId: number) => void
  onFilterClient: (clientId: number) => void
  onFilterVendor: (vendorId: number | 'internal') => void
  onChanged: (message: string) => Promise<void>
}) {
  const [showCv, setShowCv] = useState(true)
  const [history, setHistory] = useState<SubmissionHistoryEntry[] | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [newStatus, setNewStatus] = useState(submission.status)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    getSubmissionHistory(token, submission.id)
      .then((entries) => {
        if (!cancelled) setHistory(entries)
      })
      .catch((err) => {
        if (!cancelled) setHistoryError(err instanceof Error ? err.message : 'Unable to load the status history.')
      })
    return () => {
      cancelled = true
    }
  }, [token, submission.id, historyVersion])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function moveTo(status: string, message?: string) {
    if (!token || status === submission.status) return
    setError(null)
    setSaving(true)
    try {
      await updateSubmissionStatus(token, submission.id, status, note.trim() || null)
      setNewStatus(status)
      setNote('')
      setHistory(null)
      setHistoryVersion((version) => version + 1)
      await onChanged(message ?? `${submission.candidate_name} moved to “${statusLabel(status)}”.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the status.')
    } finally {
      setSaving(false)
    }
  }

  async function handleStatusUpdate(event: React.FormEvent) {
    event.preventDefault()
    await moveTo(newStatus)
  }

  // after the candidate goes to the client, the TAS waits for the client's feedback
  const waitingForClient = ['Sent to Client', 'On Hold', 'Interview Scheduled'].includes(submission.status)
  const beforeClient = ['Submitted', 'Screening', 'Shortlisted'].includes(submission.status)

  const skills = (submission.primary_skills ?? '').split(/[,;\n]/).map((skill) => skill.trim()).filter(Boolean)
  const experience = (value?: number | null) => (value == null ? 'Not provided' : `${value} yrs`)

  return createPortal(
    <div className="cd-drawer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="cd-drawer" role="dialog" aria-modal="true" aria-labelledby="cd-drawer-title">
        <div className="cd-drawer-head">
          <div>
            <h2 id="cd-drawer-title">{submission.candidate_name}</h2>
            <a href={`mailto:${submission.candidate_email}`}>{submission.candidate_email}</a>
          </div>
          <button type="button" className="job-modal-close" aria-label="Close candidate details" onClick={onClose}>×</button>
        </div>

        <div className="cd-drawer-status"><CandidateStatusBadge status={submission.status} /></div>

        {canUpdate && (waitingForClient || beforeClient) && (
          <section className="cd-drawer-section cd-feedback" aria-label="Client feedback">
            <h3>{waitingForClient ? 'Client feedback' : 'Send to the client'}</h3>
            {waitingForClient ? (
              <p className="cd-hint">
                {submission.status === 'On Hold' ? 'The client has put this candidate on hold.' : submission.status === 'Interview Scheduled' ? 'The client is interviewing this candidate.' : 'Sent to the client. Waiting for their feedback.'}{' '}
                When the client says yes, mark it as your closure.
              </p>
            ) : (
              <p className="cd-hint">Once the profile is ready, send it to the client and wait for their feedback.</p>
            )}
            <label className="cd-field">
              <span>Client’s feedback / note (optional)</span>
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Client confirmed by e-mail on 24 Nov" />
            </label>
            <div className="cd-feedback-actions">
              {beforeClient && (
                <button type="button" className="cd-fb-primary" disabled={saving} onClick={() => void moveTo('Sent to Client', `${submission.candidate_name} sent to the client. Waiting for feedback.`)}>
                  {saving ? <><Spinner />Saving…</> : 'Sent to client'}
                </button>
              )}
              {waitingForClient && (
                <>
                  <button type="button" className="cd-fb-closure" disabled={saving} onClick={() => void moveTo('Selected', `Closure recorded: the client selected ${submission.candidate_name}.`)}>
                    {saving ? <><Spinner />Saving…</> : '✓ Mark as closure'}
                  </button>
                  {submission.status !== 'Sent to Client' && (
                    <button type="button" disabled={saving} onClick={() => void moveTo('Sent to Client')}>In process</button>
                  )}
                  {submission.status !== 'On Hold' && (
                    <button type="button" disabled={saving} onClick={() => void moveTo('On Hold')}>On hold</button>
                  )}
                  <button type="button" disabled={saving} onClick={() => void moveTo('Duplicate', `${submission.candidate_name} marked as a duplicate (the client already had this profile).`)}>Duplicate</button>
                  <button type="button" className="cd-fb-reject" disabled={saving} onClick={() => void moveTo('Rejected')}>Not selected</button>
                </>
              )}
            </div>
            {error && <p className="error-message" role="alert">{error}</p>}
          </section>
        )}


        <section className="cd-drawer-section">
          <h3>Submission</h3>
          <dl className="cd-facts">
            <Fact label="Job">
              <button type="button" className="cd-link" onClick={() => onOpenJob(submission.job_id)}>{submission.job_title}</button>
            </Fact>
            {showClients && <Fact label="Client">
              {submission.client_id != null ? (
                <button type="button" className="cd-link" onClick={() => onFilterClient(submission.client_id as number)}>
                  {submission.client_name ?? `Client #${submission.client_id}`}
                </button>
              ) : 'Not linked'}
            </Fact>}
            <Fact label="Vendor">
              {permissions.is_vendor_user ? (
                submission.vendor_name ?? 'Your vendor'
              ) : (
                <button type="button" className="cd-link" onClick={() => onFilterVendor(submission.vendor_id ?? 'internal')}>
                  {submission.vendor_id == null ? 'Internal (direct)' : submission.vendor_name ?? `Vendor #${submission.vendor_id}`}
                </button>
              )}
            </Fact>
            <Fact label="Submitted">{formatDate(submission.created_at)}</Fact>
            <Fact label="Last updated">{formatDate(submission.updated_at)}</Fact>
            {(permissions.can_update_status || submission.offered_ctc) && (
              <Fact label="Annual CTC offered">
                <OfferCtcFact token={token} submission={submission} canEdit={permissions.can_update_status && !permissions.is_vendor_user} onChanged={onChanged} />
              </Fact>
            )}
            {['Selected', 'Offer Accepted', 'Joined'].includes(submission.status) && !permissions.is_vendor_user && (
              <Fact label="Joining">
                <JoiningFact token={token} submission={submission} canEdit={permissions.can_update_status} onChanged={onChanged} />
              </Fact>
            )}
            {submission.submitted_by_email && (
              <Fact label="Submitted by" wide>
                <span className="cd-submitter">
                  <span className="cd-submitter-name">{submission.submitted_by_name}</span>
                  <span className={`cd-submitter-type cd-submitter-${(submission.submitted_by_type ?? 'team').toLowerCase()}`}>{submission.submitted_by_type}</span>
                  {submission.submitted_by_role && <span className="cd-submitter-role">{submission.submitted_by_role}</span>}
                </span>
                <span className="cd-submitter-email">Login: {submission.submitted_by_email}</span>
              </Fact>
            )}
          </dl>
          {submission.notes && <p className="cd-notes"><strong>Notes:</strong> {submission.notes}</p>}
        </section>

        <section className="cd-drawer-section">
          <h3>Candidate profile</h3>
          <dl className="cd-facts">
            <Fact label="Phone">{submission.phone ? <a href={`tel:${submission.phone}`}>{submission.phone}</a> : 'Not provided'}</Fact>
            <Fact label="PAN number">{submission.pan_number || 'Not provided'}</Fact>
            <Fact label="Current location">{submission.current_location || 'Not provided'}</Fact>
            <Fact label="Total experience">{experience(submission.total_experience)}</Fact>
            <Fact label="Relevant experience">{experience(submission.relevant_experience)}</Fact>
            <Fact label="Current employer">{submission.current_employer || 'Not provided'}</Fact>
            <Fact label="Qualification">{submission.highest_qualification || 'Not provided'}</Fact>
            <Fact label="Resume">
              <ResumeFact token={token} submission={submission} canAttach={permissions.can_submit} onChanged={onChanged} />
            </Fact>
          </dl>
          {skills.length > 0 && (
            <div className="cd-skills" aria-label="Primary skills">
              {skills.map((skill, index) => <span key={`${skill}-${index}`} className="jd-chip">{skill}</span>)}
            </div>
          )}
        </section>

        {submission.resume_file_name && token && (
          <section className="cd-drawer-section" aria-label="Resume">
            <div className="cd-cv-head">
              <h3>CV</h3>
              <button type="button" className="cd-link" onClick={() => setShowCv((shown) => !shown)} aria-expanded={showCv}>
                {showCv ? 'Hide CV' : 'Show CV'}
              </button>
            </div>
            {showCv && (
              <ResumePreview
                key={`${submission.id}-${submission.resume_file_name}`}
                fileName={submission.resume_file_name}
                load={() => fetchSubmissionResume(token, submission.id)}
              />
            )}
          </section>
        )}

        {!permissions.is_vendor_user && permissions.can_update_status && (
          <InterviewsSection token={token} submission={submission} canEdit={canUpdate} onChanged={onChanged} />
        )}

        <section className="cd-drawer-section">
          <h3>Status</h3>
          {canUpdate ? (
            <form className="cd-status-form" onSubmit={handleStatusUpdate}>
              <label className="cd-field">
                <span>Move to</span>
                <select value={newStatus} onChange={(event) => setNewStatus(event.target.value)}>
                  {STAGE_ORDER.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
                </select>
              </label>
              <label className="cd-field">
                <span>Note (optional)</span>
                <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Client liked the profile" />
              </label>
              <button type="submit" disabled={saving || newStatus === submission.status}>{saving ? <><Spinner />Updating…</> : 'Update status'}</button>
              {error && !(waitingForClient || beforeClient) && <p className="error-message" role="alert">{error}</p>}
            </form>
          ) : (
            <p className="cd-hint">
              {permissions.can_update_status
                ? 'Only the TAS who owns this job (or the Super Admin) can change this candidate’s status.'
                : 'Only the recruitment team can change a submission’s status.'}
            </p>
          )}
        </section>

        <section className="cd-drawer-section">
          <h3>Status history</h3>
          {historyError ? (
            <p className="error-message" role="alert">{historyError}</p>
          ) : history === null ? (
            <LoadingNote className="cd-hint">Loading history…</LoadingNote>
          ) : (
            <ol className="cd-timeline">
              {history.map((entry) => (
                <li key={entry.id}>
                  <div className="cd-timeline-title">
                    {entry.old_status ? <>{statusLabel(entry.old_status)} → <strong>{statusLabel(entry.new_status)}</strong></> : <strong>{statusLabel(entry.new_status)}</strong>}
                  </div>
                  <div className="cd-timeline-meta">
                    {formatDateTime(entry.changed_at)} · {entry.changed_by_email ?? `User #${entry.changed_by_user_id}`}
                  </div>
                  {entry.note && <div className="cd-timeline-note">{entry.note}</div>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </aside>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export default function CandidatesPage({
  token,
  submissions,
  jobs,
  clients,
  loading,
  permissions,
  initialFilters,
  loadError,
  onReload,
  onOpenJob,
  currentUserId = null,
  isSuperAdmin = false,
}: Props) {
  const [search, setSearch] = useState(initialFilters?.search ?? '')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [bulkStatus, setBulkStatus] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [statusFilter, setStatusFilter] = useState(initialFilters?.status ?? 'all')
  const [clientFilter, setClientFilter] = useState(initialFilters?.clientId != null ? String(initialFilters.clientId) : 'all')
  const [vendorFilter, setVendorFilter] = useState(initialFilters?.vendorId != null ? String(initialFilters.vendorId) : 'all')
  const [jobFilter, setJobFilter] = useState(initialFilters?.jobId != null ? String(initialFilters.jobId) : 'all')
  const [pageNumber, setPageNumber] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [showSubmit, setShowSubmit] = useState(Boolean(initialFilters?.openSubmit && permissions.can_submit))
  // Partners may not be allowed to know which client a job is for.
  const showClients = !permissions.is_vendor_user || permissions.can_see_clients !== false
  const [banner, setBanner] = useState<Banner>(null)

  const clientNameOf = (clientId: number | null | undefined): string => {
    if (clientId == null) return 'No client linked'
    return (
      clients.find((client) => client.id === clientId)?.company_name ??
      jobs.find((job) => job.client_id === clientId && job.client_name)?.client_name ??
      submissions.find((item) => item.client_id === clientId && item.client_name)?.client_name ??
      `Client #${clientId}`
    )
  }

  // Filter choices come from the data itself, so they work for every role
  // (vendors and recruiters cannot list all clients/vendors).
  const clientOptions = useMemo(() => {
    const seen = new Map<number, string>()
    for (const item of submissions) if (item.client_id != null) seen.set(item.client_id, item.client_name ?? `Client #${item.client_id}`)
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [submissions])
  const vendorOptions = useMemo(() => {
    const seen = new Map<number, string>()
    for (const item of submissions) if (item.vendor_id != null) seen.set(item.vendor_id, item.vendor_name ?? `Vendor #${item.vendor_id}`)
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [submissions])
  const hasInternal = submissions.some((item) => item.vendor_id == null)
  const jobOptions = useMemo(() => {
    const seen = new Map<number, string>()
    for (const item of submissions) seen.set(item.job_id, item.job_title)
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [submissions])

  const query = search.trim().toLowerCase()
  const beforeStatus = submissions.filter((item) => {
    if (clientFilter !== 'all' && String(item.client_id) !== clientFilter) return false
    if (vendorFilter === 'internal' ? item.vendor_id != null : vendorFilter !== 'all' && String(item.vendor_id) !== vendorFilter) return false
    if (jobFilter !== 'all' && String(item.job_id) !== jobFilter) return false
    if (!query) return true
    return [item.candidate_name, item.candidate_email, item.job_title, item.client_name, item.vendor_name, item.primary_skills, item.current_employer, item.current_location]
      .some((value) => String(value ?? '').toLowerCase().includes(query))
  })
  const filtered = beforeStatus.filter((item) => matchesStatus(item.status, statusFilter))

  const counts = {
    all: beforeStatus.length,
    inprocess: beforeStatus.filter((item) => IN_PROCESS_STATUSES.includes(item.status)).length,
    placed: beforeStatus.filter((item) => PLACED_STATUSES.includes(item.status)).length,
    dropped: beforeStatus.filter((item) => DROPPED_STATUSES.includes(item.status)).length,
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(pageNumber, totalPages)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const filtersActive = Boolean(query) || statusFilter !== 'all' || clientFilter !== 'all' || vendorFilter !== 'all' || jobFilter !== 'all'

  const selected = submissions.find((item) => item.id === selectedId) ?? null
  const openJobs = jobs.filter((job) => job.status === 'open')
  const vendorName = submissions.find((item) => item.vendor_name)?.vendor_name
  const submittingAs = permissions.is_vendor_user
    ? `Submitting as ${vendorName ?? 'your vendor'} (set by your account)`
    : 'Internal submission — not linked to a vendor'

  function changeFilter<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setPageNumber(1)
    }
  }
  const setStatus = changeFilter(setStatusFilter)
  const setClient = changeFilter(setClientFilter)
  const setVendor = changeFilter(setVendorFilter)
  const setJob = changeFilter(setJobFilter)

  function clearFilters() {
    setSearch('')
    setStatusFilter('all')
    setClientFilter('all')
    setVendorFilter('all')
    setJobFilter('all')
    setPageNumber(1)
  }

  async function handleReload() {
    setBanner(null)
    try {
      await onReload()
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to refresh candidates.' })
    }
  }

  // Bulk status change: only rows this user may update (their own jobs, or every job for the Super Admin).
  const canUpdateRow = (item: CandidateSubmission) =>
    permissions.can_update_status && !permissions.is_vendor_user && (isSuperAdmin || (item.job_recruiter_id != null && item.job_recruiter_id === currentUserId))
  const showBulk = permissions.can_update_status && !permissions.is_vendor_user
  const togglePick = (id: number) => setPicked((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const pickable = visible.filter(canUpdateRow)
  const allPicked = pickable.length > 0 && pickable.every((item) => picked.has(item.id))

  async function applyBulk() {
    if (!token || !bulkStatus || picked.size === 0) return
    const rows = submissions.filter((item) => picked.has(item.id) && item.status !== bulkStatus)
    if (!window.confirm(`Move ${rows.length} candidate(s) to “${statusLabel(bulkStatus)}”?`)) return
    setBulkBusy(true)
    setBanner(null)
    // one request per candidate, so each keeps its own history entry and permission check
    const results = await Promise.allSettled(rows.map((item) => updateSubmissionStatus(token, item.id, bulkStatus)))
    const failed = results.flatMap((result, index) => (result.status === 'rejected' ? [`${rows[index].candidate_name}: ${result.reason instanceof Error ? result.reason.message : 'failed'}`] : []))
    setBulkBusy(false)
    setPicked(new Set())
    await onReload().catch(() => undefined)
    setBanner(failed.length
      ? { kind: 'error', text: `${rows.length - failed.length} moved; ${failed.length} not changed. ${failed.join('; ')}` }
      : { kind: 'success', text: `${rows.length} candidate(s) moved to “${statusLabel(bulkStatus)}”.` })
  }

  const tiles: Array<{ key: string; label: string; value: number; filter: string }> = [
    { key: 'all', label: 'Total submissions', value: counts.all, filter: 'all' },
    { key: 'inprocess', label: 'In process', value: counts.inprocess, filter: 'group:inprocess' },
    { key: 'placed', label: 'Placed', value: counts.placed, filter: 'group:placed' },
    { key: 'dropped', label: 'Dropped', value: counts.dropped, filter: 'group:dropped' },
  ]

  return (
    <>
      <header className="page-header" id="candidates">
        <h1>{permissions.is_vendor_user ? 'My Submissions' : 'Candidates'}</h1>
        <p>
          {permissions.is_vendor_user
            ? 'Candidates your vendor has submitted, and where they stand.'
            : 'Candidate submissions across jobs, clients and vendors.'}
        </p>
      </header>

      {loadError && !banner && <p className="error-message" role="alert">{loadError}</p>}

      {banner && (
        <p className={banner.kind === 'error' ? 'error-message' : 'success-message'} role={banner.kind === 'error' ? 'alert' : 'status'}>
          {banner.text}
        </p>
      )}

      <section className="welcome-card jobs-card cd-card">
        <div className="jobs-heading">
          <div>
            <h2>Candidate Submissions</h2>
            <p>{loading ? <><Spinner />Loading candidates…</> : `${filtered.length} of ${submissions.length} submission(s)`}</p>
          </div>
          <div className="jobs-actions">
            {permissions.can_submit && (
              <button data-tour="submit-candidate" type="button" onClick={() => { setBanner(null); setShowSubmit(true) }}>+ Submit Candidate</button>
            )}
            <button type="button" onClick={() => void handleReload()} disabled={loading}>{loading ? <><Spinner />Refreshing…</> : 'Refresh'}</button>
          </div>
        </div>

        <div className="cd-tiles" role="group" aria-label="Filter by pipeline stage">
          {tiles.map((tile) => (
            <button
              key={tile.key}
              type="button"
              className={`cd-tile cd-tile-${tile.key}${statusFilter === tile.filter ? ' active' : ''}`}
              aria-pressed={statusFilter === tile.filter}
              onClick={() => setStatus(tile.filter)}
            >
              <span>{tile.label}</span>
              <strong>{tile.value}</strong>
            </button>
          ))}
        </div>

        <div className="cd-filters">
          <input
            type="search"
            className="jobs-search-input"
            placeholder={showClients ? 'Search candidate, email, job, client, vendor or skill…' : 'Search candidate, email, job or skill…'}
            aria-label="Search candidates"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPageNumber(1) }}
          />
          <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="group:inprocess">In process (all)</option>
            <option value="group:placed">Placed (all)</option>
            <option value="group:dropped">Dropped (all)</option>
            {STAGE_ORDER.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
          {showClients && (
            <select aria-label="Filter by client" value={clientFilter} onChange={(event) => setClient(event.target.value)}>
              <option value="all">All clients</option>
              {clientOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {!permissions.is_vendor_user && (
            <select aria-label="Filter by vendor" value={vendorFilter} onChange={(event) => setVendor(event.target.value)}>
              <option value="all">All vendors</option>
              {hasInternal && <option value="internal">Internal (direct)</option>}
              {vendorOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          <select aria-label="Filter by job" value={jobFilter} onChange={(event) => setJob(event.target.value)}>
            <option value="all">All jobs</option>
            {jobOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
          {filtersActive && <button type="button" className="jobs-search-clear" onClick={clearFilters}>Clear filters</button>}
        </div>

        {showBulk && picked.size > 0 && (
          <div className="cd-bulk-bar" role="region" aria-label="Bulk actions">
            <strong>{picked.size} selected</strong>
            <select aria-label="New status for the selected candidates" value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value)}>
              <option value="">Move to…</option>
              {STAGE_ORDER.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
            </select>
            <button type="button" disabled={!bulkStatus || bulkBusy} onClick={() => void applyBulk()}>{bulkBusy ? <><Spinner />Updating…</> : 'Apply'}</button>
            <button type="button" className="cd-secondary" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
        )}

        {loading && submissions.length === 0 ? (
          <SkeletonTable rows={6} columns={7} label="Loading candidates…" />
        ) : !loading && submissions.length === 0 ? (
          <div className="cd-empty">
            <strong>{permissions.is_vendor_user ? 'You haven’t submitted any candidates yet.' : 'No candidates have been submitted yet.'}</strong>
            <p>{permissions.can_submit ? 'Use “Submit Candidate” to add the first one.' : 'Submissions from vendors will appear here.'}</p>
          </div>
        ) : !loading && filtered.length === 0 ? (
          <div className="cd-empty">
            <strong>No candidates match these filters.</strong>
            <button type="button" className="jobs-search-clear" onClick={clearFilters}>Clear filters</button>
          </div>
        ) : (
          <div className="jobs-table-wrapper">
            <table className="jobs-table cd-table">
              <thead>
                <tr>
                  {showBulk && (
                    <th className="cd-pick-col">
                      <input type="checkbox" aria-label="Select all on this page that you can update" checked={allPicked} disabled={pickable.length === 0}
                        onChange={() => setPicked((current) => {
                          const next = new Set(current)
                          for (const item of pickable) {
                            if (allPicked) next.delete(item.id)
                            else next.add(item.id)
                          }
                          return next
                        })} />
                    </th>
                  )}
                  <th className="sno-col">S.No</th>
                  <th>Candidate</th>
                  <th>Job</th>
                  {showClients && <th>Client</th>}
                  {!permissions.is_vendor_user && <th>Vendor</th>}
                  <th>Status</th>
                  <th>Submitted</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item, index) => (
                  <tr key={item.id}>
                    {showBulk && (
                      <td className="cd-pick-col">
                        <input type="checkbox" aria-label={`Select ${item.candidate_name}`} checked={picked.has(item.id)} disabled={!canUpdateRow(item)}
                          title={canUpdateRow(item) ? undefined : 'Only the TAS who owns this job can change it'} onChange={() => togglePick(item.id)} />
                      </td>
                    )}
                    <td className="sno-col">{(currentPage - 1) * PAGE_SIZE + index + 1}</td>
                    <td>
                      <strong>{item.candidate_name}</strong>
                      <span className="job-id">{item.candidate_email}</span>
                    </td>
                    <td>
                      <button type="button" className="cd-link" onClick={() => onOpenJob(item.job_id)} aria-label={`View JD for ${item.job_title}`}>
                        {item.job_title}
                      </button>
                    </td>
                    {showClients && <td>
                      {item.client_id != null ? (
                        <button type="button" className="cd-link" onClick={() => setClient(String(item.client_id))} title="Show only this client’s candidates">
                          {item.client_name ?? `Client #${item.client_id}`}
                        </button>
                      ) : <span className="cd-muted">Not linked</span>}
                    </td>}
                    {!permissions.is_vendor_user && (
                      <td>
                        <button type="button" className="cd-link" onClick={() => setVendor(item.vendor_id == null ? 'internal' : String(item.vendor_id))} title="Show only this vendor’s candidates">
                          {item.vendor_id == null ? 'Internal (direct)' : item.vendor_name ?? `Vendor #${item.vendor_id}`}
                        </button>
                        {item.submitted_by_name && (
                          <small className="cd-sub cd-by" title={item.submitted_by_email ?? undefined}>
                            by {item.submitted_by_name} · {item.submitted_by_type}
                          </small>
                        )}
                      </td>
                    )}
                    <td><CandidateStatusBadge status={item.status} /></td>
                    <td>{formatDate(item.created_at)}</td>
                    <td>
                      <button type="button" className="cd-view" onClick={() => setSelectedId(item.id)} aria-label={`View details for ${item.candidate_name}`}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <nav className="cd-pager" aria-label="Candidate pages">
            <button type="button" disabled={currentPage === 1} onClick={() => setPageNumber(currentPage - 1)}>‹ Previous</button>
            <span>Page {currentPage} of {totalPages}</span>
            <button type="button" disabled={currentPage === totalPages} onClick={() => setPageNumber(currentPage + 1)}>Next ›</button>
          </nav>
        )}
      </section>

      {selected && (
        <SubmissionDrawer
          key={selected.id}
          token={token}
          submission={selected}
          permissions={permissions}
          canUpdate={permissions.can_update_status && (isSuperAdmin || (selected.job_recruiter_id != null && selected.job_recruiter_id === currentUserId))}
          showClients={showClients}
          onClose={() => setSelectedId(null)}
          onOpenJob={onOpenJob}
          onFilterClient={(clientId) => { setClient(String(clientId)); setSelectedId(null) }}
          onFilterVendor={(vendorId) => { setVendor(String(vendorId)); setSelectedId(null) }}
          onChanged={async (message) => {
            await onReload()
            setBanner({ kind: 'success', text: message })
          }}
        />
      )}

      {showSubmit && (
        <SubmitCandidateModal
          token={token}
          jobs={openJobs}
          showClients={showClients}
          clientNameOf={clientNameOf}
          submittingAs={submittingAs}
          defaultJobId={jobFilter !== 'all' ? Number(jobFilter) : null}
          onClose={() => setShowSubmit(false)}
          onSubmitted={async (created, warning) => {
            setShowSubmit(false)
            await onReload()
            setBanner(
              warning
                ? { kind: 'error', text: `${created.candidate_name} was submitted for ${created.job_title}, but the resume was not attached: ${warning} Open the candidate to attach it again.` }
                : { kind: 'success', text: `${created.candidate_name} was submitted for ${created.job_title}.` },
            )
          }}
        />
      )}
    </>
  )
}
