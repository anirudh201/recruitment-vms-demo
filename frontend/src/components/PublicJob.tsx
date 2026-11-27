import { useEffect, useState } from 'react'
import { Spinner } from './Loading'
import { applyToPublicJob, getPublicJob, getShareRef, type PublicJob } from '../api/client'

const publicJobUrl = (ref: string) => `${window.location.origin}/?apply=${encodeURIComponent(ref)}`

// Job modal (job managers): the public link candidates apply through, and a LinkedIn share.
export function ShareJob({ token, jobId }: { token: string; jobId: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function getUrl(): Promise<string | null> {
    if (url) return url
    try {
      const { ref } = await getShareRef(token, jobId)
      setUrl(publicJobUrl(ref))
      return publicJobUrl(ref)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create the link.')
      return null
    }
  }

  async function copy() {
    const link = await getUrl()
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setError('Copy failed. Select the link below and copy it.')
    }
  }

  async function linkedIn() {
    const tab = window.open('', '_blank')  // open inside the click so pop-up blockers allow it
    const link = await getUrl()
    if (!link) return tab?.close()
    if (tab) tab.location.href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`
  }

  return (
    <div className="jd-sidebar-field jd-share">
      <span>Share this job</span>
      <div className="jd-share-actions">
        <button type="button" onClick={() => void copy()}>{copied ? 'Link copied' : 'Copy apply link'}</button>
        <button type="button" onClick={() => void linkedIn()}>Post on LinkedIn</button>
      </div>
      {url && <input readOnly value={url} aria-label="Public apply link" onFocus={(event) => event.target.select()} />}
      <small>Anyone with the link can read this job (without the client name or budget) and apply with a resume.</small>
      {error && <small className="rs-error" role="alert">{error}</small>}
    </div>
  )
}

// Signed-out page at /?apply=<ref>
export function PublicApplyPage({ jobRef }: { jobRef: string }) {
  const [job, setJob] = useState<PublicJob | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getPublicJob(jobRef).then(setJob).catch((err) => setLoadError(err instanceof Error ? err.message : 'This job is no longer open.'))
  }, [jobRef])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const file = form.get('file')
    if (!(file instanceof File) || !file.name) return setError('Attach your resume (PDF or DOCX).')
    if (form.get('total_experience') === '') form.delete('total_experience')
    form.set('consent', form.get('consent') ? 'true' : 'false')
    setBusy(true)
    setError(null)
    try {
      setDone((await applyToPublicJob(jobRef, form)).message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply.')
    } finally {
      setBusy(false)
    }
  }

  const experience = job && `${job.min_experience}${job.max_experience != null ? `–${job.max_experience}` : '+'} years`
  return (
    <main className="public-apply">
      {loadError ? <p className="error-message" role="alert">{loadError}</p> : !job ? <p><Spinner />Loading…</p> : (
        <>
          <header>
            <h1>{job.title}</h1>
            <p>{[job.location, job.work_arrangement, experience].filter(Boolean).join(' · ')}</p>
          </header>
          {job.mandatory_skills && <p><strong>Skills:</strong> {job.mandatory_skills}</p>}
          {job.qualification && <p><strong>Qualification:</strong> {job.qualification}</p>}
          <section className="public-apply-description">{job.description}</section>
          {done ? <p className="success-message" role="status">{done}</p> : (
            <form className="cd-form-grid" onSubmit={(event) => void submit(event)}>
              <h2 className="cd-field-wide">Apply for this job</h2>
              <label className="cd-field"><span>Full name *</span><input name="full_name" required maxLength={200} autoComplete="name" /></label>
              <label className="cd-field"><span>Email *</span><input name="email" type="email" required maxLength={320} autoComplete="email" /></label>
              <label className="cd-field"><span>Phone *</span><input name="phone" type="tel" required minLength={6} maxLength={30} autoComplete="tel" /></label>
              <label className="cd-field"><span>Total experience (years)</span><input name="total_experience" type="number" min="0" max="60" step="0.1" /></label>
              <label className="cd-field cd-field-wide"><span>Current location</span><input name="current_location" maxLength={200} /></label>
              <label className="cd-field cd-field-wide"><span>Resume * (PDF or DOCX, up to 10 MB)</span><input name="file" type="file" accept=".pdf,.docx" required /></label>
              <label className="cd-consent cd-field-wide">
                <input name="consent" type="checkbox" required />
                <span>I agree that DM&amp;I Technologies may store my details and resume and share them with their client for this and similar roles. I can ask for my data to be deleted at any time.</span>
              </label>
              {error && <p className="error-message cd-field-wide" role="alert">{error}</p>}
              <div className="cd-field-wide"><button type="submit" disabled={busy}>{busy ? <><Spinner />Sending…</> : 'Apply'}</button></div>
            </form>
          )}
        </>
      )}
    </main>
  )
}
