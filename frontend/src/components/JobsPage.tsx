import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { SkeletonTable, Spinner } from './Loading'
import StatusBadge from './StatusBadge'
import type { CandidateFilters } from './CandidatesPage'
import { JD_ACCEPT } from '../jdFiles'
import { formatCtc } from '../positionFormat'
import {
  createJob,
  parseJobDescription,
  updateJob,
  updateJobDetails,
  uploadJobJDFile,
  type CandidateSubmission,
  type Client,
  type CreateJobInput,
  type Job,
  type JobAssignment,
} from '../api/client'

// Another page asking to open the job form: blank (optionally for a client), or to edit `job`.
// `key` tells repeated requests apart.
export type JobFormRequest = { key: number; clientId?: number; job?: Job }

const EMPTY_JOB_FORM: CreateJobInput = {
  title: '',
  client_id: null,
  description: '',
  mandatory_skills: null,
  preferred_skills: null,
  min_experience: 0,
  max_experience: null,
  qualification: null,
  location: '',
  work_arrangement: null,
  budget_min: null,
  budget_max: null,
  openings: 1,
  status: 'draft',
}

function formFromJob(job: Job): CreateJobInput {
  return {
    title: job.title,
    client_id: job.client_id ?? null,
    description: job.description ?? '',
    mandatory_skills: job.mandatory_skills ?? null,
    preferred_skills: job.preferred_skills ?? null,
    min_experience: job.min_experience ?? 0,
    max_experience: job.max_experience ?? null,
    qualification: job.qualification ?? null,
    location: job.location ?? '',
    work_arrangement: job.work_arrangement ?? null,
    budget_min: job.budget_min ?? null,
    budget_max: job.budget_max ?? null,
    openings: job.openings ?? 1,
    status: job.status as CreateJobInput['status'],
    recruiter_id: job.recruiter_id ?? null,
  }
}

// The Jobs page for team logins: job requirements, the add/edit job form, owners and partners.
export default function JobsPage({
  token, jobs, setJobs, clients, assignments, recruiterOptions, loading, error, success, setError, setSuccess, reload,
  canManageJobs, canChangeJobStatus, jobFilter, candidateCount, openCandidates, togglingId, toggleActive, assignRecruiter,
  onManagePartners, onViewJD, onEditJob, formRequest, onFormRequestDone,
}: {
  token: string
  jobs: Job[]
  setJobs: Dispatch<SetStateAction<Job[]>>
  clients: Client[]
  assignments: JobAssignment[]
  recruiterOptions: Array<{ id: number; name: string }>
  loading: boolean
  error: string | null
  success: string | null
  setError: (message: string | null) => void
  setSuccess: (message: string | null) => void
  reload: () => Promise<void>
  canManageJobs: boolean
  canChangeJobStatus: boolean
  jobFilter: 'all' | 'open'
  candidateCount: (match: (item: CandidateSubmission) => boolean) => number
  openCandidates: (filters: CandidateFilters) => void
  togglingId: string | null
  toggleActive: (kind: 'job', id: number, name: string, makeActive: boolean) => Promise<void>
  assignRecruiter: (job: Job, recruiterId: number | null) => Promise<void>
  onManagePartners: (jobId: number) => void
  onViewJD: (job: Job) => void
  onEditJob: (job: Job) => void
  formRequest: JobFormRequest | null
  onFormRequestDone: () => void
}) {
  const [jobSearch, setJobSearch] = useState('')
  const [showInactiveJobs, setShowInactiveJobs] = useState(false)
  const [showJobForm, setShowJobForm] = useState(false)
  const [savingJob, setSavingJob] = useState(false)
  // set while the job form edits an existing job (null = adding a new one)
  const [editingJobId, setEditingJobId] = useState<number | null>(null)
  const [parsingJD, setParsingJD] = useState(false)
  // Original JD document chosen in the Add Job form; uploaded after the job is saved.
  const [jdFile, setJdFile] = useState<File | null>(null)
  const [jobForm, setJobForm] = useState<CreateJobInput>(EMPTY_JOB_FORM)

  // Apply a request from another page once (during render, so the form shows straight away).
  const [appliedRequest, setAppliedRequest] = useState<number | null>(null)
  if (formRequest && formRequest.key !== appliedRequest) {
    setAppliedRequest(formRequest.key)
    setJdFile(null)
    setEditingJobId(formRequest.job?.id ?? null)
    setJobForm(formRequest.job ? formFromJob(formRequest.job) : { ...EMPTY_JOB_FORM, client_id: formRequest.clientId ?? null })
    setShowJobForm(true)
  }
  useEffect(() => {
    if (!formRequest) return
    onFormRequestDone()
    if (formRequest.job) {
      window.setTimeout(() => document.getElementById('job-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    }
  }, [formRequest, onFormRequestDone])

  // Deactivated jobs are only listed when "Show deactivated" is on.
  const search = jobSearch.trim().toLowerCase()
  const listedJobs = jobs
    .filter((job) => (jobFilter === 'all' || job.status === 'open') && (showInactiveJobs || job.is_active !== false))
    .filter((job) => !search || [job.title, String(job.id), job.status, String(job.client_id ?? ''), job.location, job.description].some((value) => String(value ?? '').toLowerCase().includes(search)))
  const partnersOf = (jobId: number) => assignments.filter((item) => item.job_id === jobId)

  function cancelJobForm() {
    setShowJobForm(false)
    setEditingJobId(null)
    setJdFile(null)
    setJobForm(EMPTY_JOB_FORM)
  }

  async function handleJDFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setParsingJD(true)
    setError(null)
    setSuccess(null)
    try {
      const parsed = await parseJobDescription(token, file)
      setJobForm((current) => ({
        ...current,
        title: parsed.title?.trim() || current.title,
        description: parsed.description || current.description,
        mandatory_skills: parsed.mandatory_skills ?? current.mandatory_skills,
        preferred_skills: parsed.preferred_skills ?? current.preferred_skills,
        min_experience: parsed.min_experience ?? current.min_experience,
        max_experience: parsed.max_experience ?? current.max_experience,
        qualification: parsed.qualification ?? current.qualification,
        location: parsed.location ?? current.location,
        work_arrangement: parsed.work_arrangement ?? current.work_arrangement,
        budget_min: parsed.budget_min ?? current.budget_min,
        budget_max: parsed.budget_max ?? current.budget_max,
        openings: parsed.openings ?? current.openings,
      }))
      // keep the file even when its text couldn't be read (e.g. an image or an old .doc)
      setJdFile(file)
      setSuccess(parsed.notice ?? 'JD text extracted. Please review the populated fields before saving.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract text from this JD.')
    } finally {
      setParsingJD(false)
    }
  }

  async function handleJobStatusChange(jobId: number, status: 'draft' | 'open' | 'closed') {
    if (!canChangeJobStatus) {
      setError('Only Super Admin can change job status.')
      return
    }
    setError(null)
    setSuccess(null)
    try {
      await updateJob(token, jobId, { status })
      setJobs((current) => current.map((job) => job.id === jobId ? { ...job, status } : job))
      setSuccess('Job status updated successfully.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update job status.')
    }
  }

  async function handleSaveJob(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    if (!jobForm.title.trim()) {
      setError('Job title is required.')
      return
    }

    if (!jobForm.description.trim()) {
      setError('Job description is required.')
      return
    }

    if (!jobForm.location.trim()) {
      setError('Job location is required.')
      return
    }

    if (
      jobForm.max_experience !== null &&
      jobForm.max_experience < jobForm.min_experience
    ) {
      setError('Maximum experience cannot be less than minimum experience.')
      return
    }

    if (
      jobForm.budget_min !== null &&
      jobForm.budget_max !== null &&
      jobForm.budget_max < jobForm.budget_min
    ) {
      setError('Maximum budget cannot be less than minimum budget.')
      return
    }

    setSavingJob(true)
    setError(null)
    setSuccess(null)

    try {
      const details = {
        ...jobForm,
        title: jobForm.title.trim(),
        description: jobForm.description.trim(),
        location: jobForm.location.trim(),
      }
      const editing = editingJobId !== null
      const createdJob = editing ? await updateJobDetails(token, editingJobId, details) : await createJob(token, details)

      // Keep the original PDF/DOCX so "View JD" can open it later.
      let attachError: string | null = null
      if (jdFile) {
        try {
          await uploadJobJDFile(token, createdJob.id, jdFile)
        } catch (err) {
          attachError = err instanceof Error ? err.message : 'Unable to upload the JD file.'
        }
      }

      await reload()
      cancelJobForm()
      if (attachError) {
        setError(`Job saved, but the original JD file was not attached: ${attachError} You can attach it from View JD.`)
      } else {
        setSuccess(editing ? `${createdJob.title} was updated.` : 'Job requirement created successfully.')
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingJobId !== null ? 'Unable to save the changes.' : 'Unable to create the job requirement.',
      )
    } finally {
      setSavingJob(false)
    }
  }

  return (
    <>
      <header className="page-header" id="jobs">
        <h1>Jobs</h1>
        <p>View recruitment requirements available to your account.</p>
      </header>

      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}

      {success && (
        <p className="success-message" role="status">
          {success}
        </p>
      )}

      <section className="welcome-card jobs-card">
        <div className="jobs-heading">
          <div>
            <h2>Job Requirements</h2>
            <p>
              {loading
                ? <><Spinner />Loading job records…</>
                : `${listedJobs.length} job record(s)`}
            </p>
          </div>

                          
          <div className="jobs-actions">
              {canManageJobs && (
              <button data-tour="add-job"
                type="button"
                onClick={() => {
                  cancelJobForm()
                  setError(null)
                  setSuccess(null)
                  setShowJobForm(true)
                }}
              >
                + Add Job Requirement
              </button>
              )}

              <button
                type="button"
                onClick={() => void reload()}
                disabled={loading}
              >
                {loading ? <><Spinner />Refreshing…</> : 'Refresh jobs'}
              </button>
            </div>
        </div>

        <div className="jobs-search-row">
          <label className="jobs-search-label" htmlFor="jobs-search">Search jobs</label>
          <input
            id="jobs-search"
            type="search"
            className="jobs-search-input"
            placeholder="Search by job title, job ID, status, client ID, location, or description..."
            value={jobSearch}
            onChange={(event) => setJobSearch(event.target.value)}
            aria-label="Search jobs"
          />
          {jobSearch && (
            <button type="button" className="jobs-search-clear" onClick={() => setJobSearch('')}>Clear</button>
          )}
          {canManageJobs && jobs.some((job) => job.is_active === false) && (
            <label className="da-toggle">
              <input type="checkbox" checked={showInactiveJobs} onChange={(event) => setShowInactiveJobs(event.target.checked)} />
              Show deactivated ({jobs.filter((job) => job.is_active === false).length})
            </label>
          )}
        </div>

        {showJobForm && (
          <form className="job-form" id="job-form" onSubmit={handleSaveJob}>
            <h3>{editingJobId !== null ? 'Edit Job Requirement' : 'Add Job Requirement'}</h3>

            <div className="jd-upload-row">
              <label htmlFor="job-jd-upload">Upload JD (PDF, Word, image or flyer)</label>
              <input id="job-jd-upload" type="file" accept={JD_ACCEPT} onChange={handleJDFileSelected} disabled={parsingJD || savingJob} />
              <span>{parsingJD ? 'Reading the JD… images and flyers can take up to 20 seconds.' : jdFile ? `Original file “${jdFile.name}” will be saved with this job.` : editingJobId !== null && jobs.find((job) => job.id === editingJobId)?.jd_file_name ? `Current file “${jobs.find((job) => job.id === editingJobId)?.jd_file_name}” is kept. Choose a new file to replace it.` : 'PDF, DOCX, DOC, TXT, PNG, JPG or WEBP up to 10 MB. The text is filled into the job fields for you to review.'}</span>
            </div>

            <div className="vf-sections">
              <fieldset className="vf-section">
                <legend>Role</legend>
                <div className="vf-grid">
                <label className="vf-field vf-span-2">
                  <span className="vf-label">Job title<span className="vf-req" aria-hidden="true"> *</span></span>
                  <input required value={jobForm.title} onChange={(event) => setJobForm((current) => ({ ...current, title: event.target.value }))} />
                </label>
                <label className="vf-field">
                  <span className="vf-label">Client</span>
                  <select value={jobForm.client_id ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, client_id: event.target.value ? Number(event.target.value) : null }))}>
                <option value="">No client selected</option>
                {clients.filter((client) => client.is_active || client.id === jobForm.client_id).map((client) => <option key={client.id} value={client.id}>{client.company_name}</option>)}
              </select>
                </label>
                {canManageJobs && (
                <label className="vf-field">
                  <span className="vf-label">Talent Acquisition Specialist (TAS)</span>
                  <select value={jobForm.recruiter_id ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, recruiter_id: event.target.value ? Number(event.target.value) : null }))}>
                    <option value="">Unassigned</option>
                    {recruiterOptions.map((recruiter) => <option key={recruiter.id} value={recruiter.id}>{recruiter.name}</option>)}
                  </select>
                  <small className="vf-hint">Owns this position; their closures are counted from it.</small>
                </label>
                )}
                {canChangeJobStatus && (
                <label className="vf-field">
                  <span className="vf-label">Status</span>
                  <select value={jobForm.status} onChange={(event) => setJobForm((current) => ({ ...current, status: event.target.value as 'draft' | 'open' | 'closed' }))}>
                  <option value="draft">Draft</option>
                  <option value="open">Open</option>
                  <option value="closed">Close</option>
                </select>
                </label>
                )}
                <label className="vf-field">
                  <span className="vf-label">Location<span className="vf-req" aria-hidden="true"> *</span></span>
                  <input required value={jobForm.location} onChange={(event) => setJobForm((current) => ({ ...current, location: event.target.value }))} />
                </label>
                <label className="vf-field">
                  <span className="vf-label">Work arrangement</span>
                  <select value={jobForm.work_arrangement ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, work_arrangement: event.target.value || null }))}>
                <option value="">Select arrangement</option><option value="On-site">On-site</option><option value="Hybrid">Hybrid</option><option value="Remote">Remote</option>
              </select>
                </label>
                <label className="vf-field">
                  <span className="vf-label">Number of openings<span className="vf-req" aria-hidden="true"> *</span></span>
                  <input type="number" min="1" required value={jobForm.openings} onChange={(event) => setJobForm((current) => ({ ...current, openings: Number(event.target.value) }))} />
                </label>
                </div>
              </fieldset>

              <fieldset className="vf-section">
                <legend>Description and skills</legend>
                <div className="vf-grid vf-grid-2">
                <label className="vf-field vf-span-all">
                  <span className="vf-label">Job description<span className="vf-req" aria-hidden="true"> *</span></span>
                  <textarea className="vf-tall" required value={jobForm.description} onChange={(event) => setJobForm((current) => ({ ...current, description: event.target.value }))} />
                </label>
                <label className="vf-field">
                  <span className="vf-label">Mandatory skills</span>
                  <textarea value={jobForm.mandatory_skills ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, mandatory_skills: event.target.value || null }))} />
                  <small className="vf-hint">Separate skills with commas or new lines.</small>
                </label>
                <label className="vf-field">
                  <span className="vf-label">Preferred skills</span>
                  <textarea value={jobForm.preferred_skills ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, preferred_skills: event.target.value || null }))} />
                  <small className="vf-hint">Nice to have, not required.</small>
                </label>
                </div>
              </fieldset>

              <fieldset className="vf-section">
                <legend>Experience and qualification</legend>
                <div className="vf-grid">
                <label className="vf-field">
                  <span className="vf-label">Minimum experience (years)<span className="vf-req" aria-hidden="true"> *</span></span>
                  <input type="number" min="0" required value={jobForm.min_experience} onChange={(event) => setJobForm((current) => ({ ...current, min_experience: Number(event.target.value) }))} />
                </label>
                <label className="vf-field">
                  <span className="vf-label">Maximum experience (years)</span>
                  <input type="number" min="0" value={jobForm.max_experience ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, max_experience: event.target.value === '' ? null : Number(event.target.value) }))} />
                </label>
                <label className="vf-field">
                  <span className="vf-label">Qualification</span>
                  <input value={jobForm.qualification ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, qualification: event.target.value || null }))} />
                  <small className="vf-hint">e.g. B.Tech / MCA</small>
                </label>
                </div>
              </fieldset>

              <fieldset className="vf-section">
                <legend>Compensation</legend>
                <div className="vf-grid">
                <label className="vf-field">
                  <span className="vf-label">Minimum budget</span>
                  <input type="number" min="0" value={jobForm.budget_min ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, budget_min: event.target.value === '' ? null : Number(event.target.value) }))} />
                  <small className="vf-hint">{jobForm.budget_min ? `= ${formatCtc(Number(jobForm.budget_min))}` : 'Yearly CTC in rupees, e.g. 1200000 = 12 LPA'}</small>
                </label>
                <label className="vf-field">
                  <span className="vf-label">Maximum budget</span>
                  <input type="number" min="0" value={jobForm.budget_max ?? ''} onChange={(event) => setJobForm((current) => ({ ...current, budget_max: event.target.value === '' ? null : Number(event.target.value) }))} />
                  <small className="vf-hint">{jobForm.budget_max ? `= ${formatCtc(Number(jobForm.budget_max))}` : 'Yearly CTC in rupees, e.g. 1200000 = 12 LPA'}</small>
                </label>
                </div>
              </fieldset>
            </div>

            <div className="form-actions job-form-actions">
              <button type="button" onClick={cancelJobForm} disabled={savingJob}>Cancel</button>
              <button type="submit" disabled={savingJob}>{savingJob ? <><Spinner />Saving…</> : editingJobId !== null ? 'Save changes' : 'Save job'}</button>
            </div>
          </form>
        )}

        {loading ? (
          <SkeletonTable rows={6} columns={8} label="Loading jobs…" />
        ) : jobs.length === 0 ? (
          <p>No jobs were returned by the API.</p>
        ) : (
          <div className="jobs-table-wrapper">
            <table className="jobs-table">
              <thead>
                <tr>
                  <th className="sno-col">S.No</th>
                  <th>Job title</th>
                  <th>Status</th>
                  <th>Openings</th>
                  <th>Client</th>
                  <th>TAS</th>
                  <th>Candidates</th>
                  {canManageJobs && <th>Partners</th>}
                  <th>JD</th>
                  {canManageJobs && <th>Active</th>}
                </tr>
              </thead>

              <tbody>
                {listedJobs.map((job, index) => (
                  <tr key={job.id} className={job.is_active === false ? 'da-row-inactive' : undefined}>
                    <td className="sno-col">{index + 1}</td>
                    <td>
                      <strong>{job.title}</strong>
                      <span className="job-id">Job ID: {job.id}</span>
                      {canManageJobs && (
                        <button type="button" className="job-edit-link" aria-label={`Edit job ${job.title}`} onClick={() => onEditJob(job)}>
                          Edit
                        </button>
                      )}
                    </td>
                    <td>
                      <div className="job-status-control">
                        <StatusBadge status={job.status} />
                        {canChangeJobStatus && (
                          <select aria-label={`Change status for ${job.title}`} value={['draft', 'open', 'closed'].includes(job.status) ? job.status : 'draft'} onChange={(event) => void handleJobStatusChange(job.id, event.target.value as 'draft' | 'open' | 'closed')}>
                            <option value="draft">Draft</option>
                            <option value="open">Open</option>
                            <option value="closed">Close</option>
                          </select>
                        )}
                      </div>
                    </td>
                    <td>{job.openings}</td>
                    <td>{job.client_id == null ? 'Not linked' : clients.find((client) => client.id === job.client_id)?.company_name ?? `Client #${job.client_id}`}</td>
                    <td>
                      {canManageJobs ? (
                        <select
                          className="rb-assign"
                          aria-label={`TAS for ${job.title}`}
                          value={job.recruiter_id ?? ''}
                          disabled={togglingId !== null}
                          onChange={(event) => void assignRecruiter(job, event.target.value ? Number(event.target.value) : null)}
                        >
                          <option value="">Unassigned</option>
                          {recruiterOptions.map((recruiter) => <option key={recruiter.id} value={recruiter.id}>{recruiter.name}</option>)}
                          {job.recruiter_id != null && !recruiterOptions.some((recruiter) => recruiter.id === job.recruiter_id) && (
                            <option value={job.recruiter_id}>{job.recruiter_name ?? 'Former recruiter'} (inactive)</option>
                          )}
                        </select>
                      ) : (
                        job.recruiter_name ?? <span className="no-assigned-jd">Unassigned</span>
                      )}
                    </td>
                    <td>
                      {candidateCount((item) => item.job_id === job.id) === 0 ? (
                        <span className="no-assigned-jd">None yet</span>
                      ) : (
                        <button
                          type="button"
                          className="client-jd-button"
                          aria-label={`View candidates for ${job.title}`}
                          onClick={() => openCandidates({ jobId: job.id })}
                        >
                          Candidates ({candidateCount((item) => item.job_id === job.id)})
                        </button>
                      )}
                    </td>
                    {canManageJobs && (
                      <td>
                        <div className="pa-cell">
                          {partnersOf(job.id).length === 0 ? (
                            <span className="no-assigned-jd">None assigned</span>
                          ) : (
                            <span className="pa-names" title={partnersOf(job.id).map((item) => item.vendor_name).join(', ')}>
                              {partnersOf(job.id).slice(0, 2).map((item) => item.vendor_name).join(', ')}
                              {partnersOf(job.id).length > 2 && ` +${partnersOf(job.id).length - 2}`}
                            </span>
                          )}
                          <button
                            type="button"
                            className="pa-manage"
                            aria-label={`Manage partners for ${job.title}`}
                            onClick={() => onManagePartners(job.id)}
                          >
                            Manage
                          </button>
                        </div>
                      </td>
                    )}
                    <td>
                      <button
                        type="button"
                        className="job-view-button"
                        aria-label={`View JD for ${job.title}`}
                        onClick={() => onViewJD(job)}
                      >
                        {`${job.title}_JD`}
                      </button>
                    </td>
                    {canManageJobs && (
                      <td>
                        <button
                          type="button"
                          className={job.is_active === false ? 'da-activate' : 'da-deactivate'}
                          disabled={togglingId !== null}
                          aria-label={`${job.is_active === false ? 'Activate' : 'Deactivate'} job ${job.title}`}
                          onClick={() => void toggleActive('job', job.id, job.title, job.is_active === false)}
                        >
                          {togglingId === `job-${job.id}` ? <><Spinner />Saving…</> : job.is_active === false ? 'Activate' : 'Deactivate'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {listedJobs.length === 0 && (
                  <tr><td colSpan={20} className="jobs-no-results">No jobs match “{jobSearch}”. Try a different search.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
