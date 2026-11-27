
// Set VITE_API_URL when the backend runs somewhere else (e.g. a hosted demo).
export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '')
export const IS_DEMO = import.meta.env.VITE_DEMO_MODE === 'true'

// How many requests to the server are in progress, so the page can show a loading bar.
let requestsInFlight = 0
const activityListeners = new Set<(count: number) => void>()

export function onNetworkActivity(listener: (count: number) => void): () => void {
  activityListeners.add(listener)
  listener(requestsInFlight)
  return () => {
    activityListeners.delete(listener)
  }
}

function announceActivity() {
  for (const listener of activityListeners) listener(requestsInFlight)
}

// fetch() that also counts itself as "in progress" until the server answers.
async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  requestsInFlight += 1
  announceActivity()
  try {
    return await window.fetch(input, init)
  } finally {
    requestsInFlight -= 1
    announceActivity()
  }
}

export type LoginResponse = {
  access_token: string
  token_type: string
}

export type Job = {
  id: number
  title: string
  status: string
  openings: number
  client_id: number | null
  description?: string
  location?: string
  work_arrangement?: string | null
  responsibilities?: string | null
  qualification?: string | null
  min_experience?: number
  max_experience?: number | null
  mandatory_skills?: string | null
  preferred_skills?: string | null
  budget_min?: number | null
  budget_max?: number | null
  // Name of the original uploaded JD document (PDF/DOCX), if one is attached.
  jd_file_name?: string | null
  created_at?: string
  // Client company name (null for partner logins when clients are hidden from them).
  client_name?: string | null
  // false = deactivated (hidden from everyone except job managers; can be reactivated)
  is_active?: boolean
  recruiter_id?: number | null
  recruiter_name?: string | null
}

// One candidate submitted to one job (GET /candidates/submissions).
export type CandidateSubmission = {
  id: number
  // the TAS who owns the job: only they (or the Super Admin) may change the status
  job_recruiter_id?: number | null
  candidate_id: number
  candidate_name: string
  // null for client logins when candidate contact details are hidden from clients
  candidate_email: string | null
  job_id: number
  job_title: string
  vendor_id: number | null
  status: string
  notes: string | null
  created_at: string
  updated_at: string
  // Provided by the API so a submission can be linked to its client and vendor
  // (and show the candidate profile) for every role.
  client_id?: number | null
  client_name?: string | null
  vendor_name?: string | null
  // Who submitted it (hidden from client logins)
  submitted_by_name?: string | null
  submitted_by_email?: string | null
  submitted_by_type?: 'Team' | 'Partner' | null
  submitted_by_role?: string | null
  phone?: string | null
  pan_number?: string | null
  total_experience?: number | null
  relevant_experience?: number | null
  current_employer?: string | null
  current_location?: string | null
  highest_qualification?: string | null
  primary_skills?: string | null
  resume_filename?: string | null
  // Original name of an uploaded resume file attached to this submission
  resume_file_name?: string | null
  // annual CTC offered, in rupees (used for revenue)
  offered_ctc?: number | null
  expected_joining_date?: string | null
  joining_date?: string | null
}

export type CandidatePermissions = {
  can_submit: boolean
  can_update_status: boolean
  is_vendor_user: boolean
  // False for channel-partner logins unless the backend allows partners to see clients.
  can_see_clients?: boolean
  is_client_user?: boolean
  can_client_review?: boolean
}

// An active channel-partner (vendor) assignment to a job requirement.
export type JobAssignment = {
  job_id: number
  vendor_id: number
  vendor_name: string
  assigned_at: string
}

export type SubmissionHistoryEntry = {
  id: number
  old_status: string | null
  new_status: string
  changed_by_user_id: number
  changed_by_email?: string | null
  note: string | null
  changed_at: string
}

export type SubmitCandidateInput = {
  job_id: number
  full_name: string
  email: string
  phone?: string | null
  pan_number?: string | null
  total_experience?: number | null
  relevant_experience?: number | null
  current_employer?: string | null
  current_location?: string | null
  highest_qualification?: string | null
  primary_skills?: string | null
  resume_filename?: string | null
  notes?: string | null
  // the candidate agreed to their details being stored and shared (needed once per candidate)
  consent?: boolean
}

export type CreateJobInput = {
  title: string
  client_id: number | null
  description: string
  mandatory_skills: string | null
  preferred_skills: string | null
  min_experience: number
  max_experience: number | null
  qualification: string | null
  location: string
  work_arrangement: string | null
  budget_min: number | null
  budget_max: number | null
  openings: number
  status: 'draft' | 'open' | 'closed'
  // The recruiter who owns this position
  recruiter_id?: number | null
}

export type ParsedJobDescription = Partial<Omit<CreateJobInput, 'client_id' | 'status'>> & {
  description: string
  // set when text couldn't be read (image without OCR, old .doc) or was read by OCR
  notice?: string | null
}

// FULL_TIME = ongoing contract (no end date); FIXED_TERM = has an end date
export type ContractType = 'FULL_TIME' | 'FIXED_TERM'

export type Vendor = {
  id: number
  organization_id: number
  name: string
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  contract_type?: ContractType | null
  contract_start?: string | null
  contract_end?: string | null
  is_active: boolean
}

// SPOC = day-to-day contact, FINANCE = billing / accounts, MANAGER = hiring or company manager
export type ContactType = 'SPOC' | 'HR' | 'FINANCE' | 'MANAGER' | 'OTHER'


export type ClientContact = {
  id: number
  contact_type: ContactType
  name: string
  designation?: string | null
  email: string | null
  phone: string | null
  is_primary: boolean
  created_at: string
}

export type Client = {
  id: number
  organization_id: number
  company_name: string
  address: string | null
  notes: string | null
  // fee DM&I charges, % of the hire's annual CTC (null = default 8.33%)
  fee_percent?: number | null
  contract_type?: ContractType | null
  contract_start?: string | null
  contract_end?: string | null
  gstin?: string | null
  pan_number?: string | null
  payment_terms?: string | null
  replacement_period?: string | null
  agreement_file_name?: string | null
  agreement_uploaded_at?: string | null
  is_active: boolean
  created_at: string
  contacts: ClientContact[]
}



async function request<T>(
  path: string,
  token?: string,
  options?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  if (options?.body) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...headers,
      ...options?.headers,
    },
  })

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }

    if (response.status === 403) {
      throw new Error(
        'Your account does not have permission to access this data.',
      )
    }

    throw new Error(`API request failed (${response.status}).`)
  }

  return response.json() as Promise<T>
}


export async function login(
  email: string,
  password: string,
): Promise<LoginResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ email, password }),
  })

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Invalid email or password.')
    }

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}))
      throw new Error(typeof data?.detail === 'string' ? data.detail : 'Too many wrong passwords. Try again in 15 minutes.')
    }

    if (response.status === 403) {
      // e.g. "Your company's access has been deactivated…" for a partner/client whose company is paused
      const data = await response.json().catch(() => ({}))
      const detail = typeof data?.detail === 'string' ? data.detail : ''
      throw new Error(detail && detail !== 'User account is inactive' ? detail : 'This account is inactive.')
    }

    throw new Error(`Login failed (${response.status}).`)
  }

  return response.json() as Promise<LoginResponse>
}

export function getJobs(token: string) {
  return request<Job[]>('/jobs', token)
}

export type JobPermissions = {
  can_change_status: boolean
  can_manage_jobs?: boolean
}

export function getJobPermissions(token: string) {
  return request<JobPermissions>('/jobs/permissions', token)
}


export function createJob(token: string, input: CreateJobInput) {
  return request<Job>('/jobs', token, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updateJob(token: string, jobId: number, input: { status: 'draft' | 'open' | 'closed' }) {
  return request<Job>(`/jobs/${jobId}`, token, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function getSubmissions(token: string): Promise<CandidateSubmission[]> {
  return request<CandidateSubmission[]>('/candidates/submissions', token)
}

export function getCandidatePermissions(token: string): Promise<CandidatePermissions> {
  return request<CandidatePermissions>('/candidates/permissions', token)
}

export function getSubmissionHistory(token: string, submissionId: number): Promise<SubmissionHistoryEntry[]> {
  return request<SubmissionHistoryEntry[]>(`/candidates/submissions/${submissionId}/history`, token)
}

// Like request(), but keeps the server's own message (e.g. "already submitted for this
// job") so the form can show exactly what went wrong.
async function sendCandidateRequest<T>(path: string, token: string, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.ok) return (await response.json()) as T
  if (response.status === 401) throw new Error('Your session has expired. Please sign in again.')

  const data = await response.json().catch(() => ({}))
  const detail = data?.detail
  if (typeof detail === 'string') throw new Error(detail)
  if (Array.isArray(detail) && detail.length > 0) {
    // FastAPI validation errors: [{ loc: ['body', 'email'], msg: '...' }]
    throw new Error(
      detail
        .map((item: { loc?: Array<string | number>; msg?: string }) => `${String(item.loc?.[item.loc.length - 1] ?? 'field')}: ${item.msg ?? 'invalid value'}`)
        .join('; '),
    )
  }
  throw new Error(`Request failed (${response.status}).`)
}

export function submitCandidate(token: string, input: SubmitCandidateInput): Promise<CandidateSubmission> {
  return sendCandidateRequest<CandidateSubmission>('/candidates/submissions', token, 'POST', input)
}

export function updateSubmissionStatus(
  token: string,
  submissionId: number,
  status: string,
  note?: string | null,
): Promise<CandidateSubmission> {
  return sendCandidateRequest<CandidateSubmission>(`/candidates/submissions/${submissionId}/status`, token, 'PATCH', {
    status,
    note: note || null,
  })
}

// Attach (or replace) the original JD document on an existing job.
export function uploadJobJDFile(token: string, jobId: number, file: File): Promise<Job> {
  return sendFile(`/jobs/${jobId}/jd-file`, token, file, 'JD file upload failed')
}

// Download the original JD document.
export function fetchJobJDFile(token: string, jobId: number): Promise<Blob> {
  return fetchBlob(`/jobs/${jobId}/jd-file`, token, 'Unable to open the JD file')
}

export function parseJobDescription(token: string, file: File): Promise<ParsedJobDescription> {
  return sendFile('/jobs/parse-jd', token, file, 'JD parsing failed')
}


export function getVendors(token: string) {
  return request<Vendor[]>('/vendors', token)
}

export function createVendor(
  token: string,
  input: CreateVendorInput,
) {
  return sendCandidateRequest<Vendor>('/vendors', token, 'POST', input)
}

export type CreateVendorInput = {
  name: string
  contact_name?: string | null
  contact_email?: string | null
  contact_phone?: string | null
  contract_type?: ContractType | null
  contract_start?: string | null
  contract_end?: string | null
}

export function updateVendor(token: string, vendorId: number, input: Partial<CreateVendorInput>): Promise<Vendor> {
  return sendCandidateRequest<Vendor>(`/vendors/${vendorId}`, token, 'PATCH', input)
}

export type CreateClientInput = {
  company_name: string
  address?: string | null
  notes?: string | null
  fee_percent?: number | null
  contract_type?: ContractType | null
  contract_start?: string | null
  contract_end?: string | null
  gstin?: string | null
  pan_number?: string | null
  payment_terms?: string | null
  replacement_period?: string | null
  contacts?: CreateClientContactInput[]
  is_active?: boolean
}

export type UpdateClientInput = Partial<CreateClientInput>

export type CreateClientContactInput = {
  contact_type: ContactType
  name: string
  designation?: string | null
  email?: string | null
  phone?: string | null
  is_primary?: boolean
}

async function sendRequest<T>(
  path: string,
  token: string,
  method: 'POST' | 'PATCH',
  body: unknown,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.')
    }

    if (response.status === 403) {
      throw new Error('You do not have permission to perform this action.')
    }

    const responseText = await response.text()
    throw new Error(
      responseText || `API request failed (${response.status}).`,
    )
  }

  return response.json() as Promise<T>
}

export function getClients(token: string) {
  return request<Client[]>('/clients', token)
}

export function createClient(
  token: string,
  input: CreateClientInput,
) {
  return sendCandidateRequest<Client>('/clients', token, 'POST', input)
}

export function updateClient(
  token: string,
  clientId: number,
  input: UpdateClientInput,
) {
  return sendCandidateRequest<Client>(`/clients/${clientId}`, token, 'PATCH', input)
}

export function createClientContact(
  token: string,
  clientId: number,
  input: CreateClientContactInput,
) {
  return sendRequest<ClientContact>(
    `/clients/${clientId}/contacts`,
    token,
    'POST',
    input,
  )
}

export function updateClientContact(
  token: string,
  clientId: number,
  contactId: number,
  input: Partial<CreateClientContactInput>,
) {
  return sendRequest<ClientContact>(
    `/clients/${clientId}/contacts/${contactId}`,
    token,
    'PATCH',
    input,
  )
}


// Signed-out POST used by the password-reset screens.
async function postPublic(path: string, body: object): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.detail || `Request failed (${response.status}).`)
  return data as { message: string }
}

export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return postPublic('/auth/forgot-password', { email })
}

export function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  return postPublic('/auth/reset-password', { token, new_password: newPassword })
}

export function getJobAssignments(token: string): Promise<JobAssignment[]> {
  return request<JobAssignment[]>('/jobs/assignments', token)
}

export function assignVendorToJob(token: string, jobId: number, vendorId: number) {
  return sendCandidateRequest<{ message: string }>(`/jobs/${jobId}/assign-vendor/${vendorId}`, token, 'POST')
}

export function unassignVendorFromJob(token: string, jobId: number, vendorId: number) {
  return sendCandidateRequest<{ message: string }>(`/jobs/${jobId}/assign-vendor/${vendorId}`, token, 'DELETE')
}

// ---------------------------------------------------------------------------
// Who is signed in (drives which screens and buttons each role gets)
// ---------------------------------------------------------------------------

export type UserType = 'super_admin' | 'recruiter' | 'partner' | 'client' | 'staff'

export type Me = {
  id: number
  email: string
  full_name?: string | null
  phone?: string | null
  job_title?: string | null
  created_at?: string | null
  last_login_at?: string | null
  is_active: boolean
  organization_id: number
  roles: string[]
  permissions: string[]
  user_type: UserType
  vendor_id: number | null
  vendor_name: string | null
  client_id: number | null
  client_name: string | null
}

export function getMe(token: string): Promise<Me> {
  return request<Me>('/auth/me', token)
}

// ---------------------------------------------------------------------------
// User management (Super Admin)
// ---------------------------------------------------------------------------

export type UserAccount = {
  id: number
  email: string
  full_name?: string | null
  phone?: string | null
  job_title?: string | null
  created_at?: string | null
  last_login_at?: string | null
  organization_id: number
  is_active: boolean
  roles: string[]
  vendor_id: number | null
  vendor_name: string | null
  client_id: number | null
  client_name: string | null
}

export type RoleOption = { id: number; name: string; description: string | null }

export type CreateUserInput = {
  email: string
  password: string
  organization_id: number
  role_ids: number[]
  vendor_id?: number | null
  client_id?: number | null
  full_name?: string | null
  phone?: string | null
  job_title?: string | null
}

export function listUsers(token: string): Promise<UserAccount[]> {
  return request<UserAccount[]>('/users', token)
}

export function listRoles(token: string): Promise<RoleOption[]> {
  return request<RoleOption[]>('/users/roles', token)
}

export function createUser(token: string, input: CreateUserInput): Promise<UserAccount> {
  return sendCandidateRequest<UserAccount>('/users', token, 'POST', input)
}

export function setUserActive(token: string, userId: number, isActive: boolean): Promise<UserAccount> {
  return sendCandidateRequest<UserAccount>(`/users/${userId}/status`, token, 'PATCH', { is_active: isActive })
}

// ---------------------------------------------------------------------------
// Client portal
// ---------------------------------------------------------------------------

export type ClientDecisionValue = 'Interview Scheduled' | 'Selected' | 'Rejected'

export function recordClientDecision(
  token: string,
  submissionId: number,
  decision: ClientDecisionValue,
  note?: string | null,
): Promise<CandidateSubmission> {
  return sendCandidateRequest<CandidateSubmission>(`/candidates/submissions/${submissionId}/client-decision`, token, 'POST', {
    decision,
    note: note || null,
  })
}

// ---------------------------------------------------------------------------
// Deactivate / reactivate (Super Admin). Nothing is deleted.
// ---------------------------------------------------------------------------

export function setJobActive(token: string, jobId: number, isActive: boolean): Promise<Job> {
  return sendCandidateRequest<Job>(`/jobs/${jobId}`, token, 'PATCH', { is_active: isActive })
}

export function setClientActive(token: string, clientId: number, isActive: boolean): Promise<Client> {
  return sendCandidateRequest<Client>(`/clients/${clientId}`, token, 'PATCH', { is_active: isActive })
}

export function setVendorActive(token: string, vendorId: number, isActive: boolean): Promise<Vendor> {
  return sendCandidateRequest<Vendor>(`/vendors/${vendorId}`, token, 'PATCH', { is_active: isActive })
}

// ---------------------------------------------------------------------------
// Resumes
// ---------------------------------------------------------------------------

export type ResumeFields = {
  full_name: string | null
  email: string | null
  phone: string | null
  pan_number?: string | null
  total_experience: number | null
  relevant_experience: number | null
  current_employer: string | null
  current_location: string | null
  highest_qualification: string | null
  primary_skills: string | null
}

async function sendFile<T>(path: string, token: string, files: File | File[], failMessage = 'Upload failed', field = 'file'): Promise<T> {
  const formData = new FormData()
  for (const file of Array.isArray(files) ? files : [files]) formData.append(field, file)
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    body: formData,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has expired. Please sign in again.')
    throw new Error(typeof data.detail === 'string' ? data.detail : `${failMessage} (${response.status}).`)
  }
  return data as T
}

// GET a file. The API needs the Authorization header, so a plain <a href> cannot be
// used; the caller turns the Blob into an object URL.
async function fetchBlob(path: string, token: string, failMessage: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(typeof data.detail === 'string' ? data.detail : `${failMessage} (${response.status}).`)
  }
  return response.blob()
}

// Suggest form values from a resume (nothing is stored).
export function parseResume(token: string, file: File): Promise<{ fields: ResumeFields; filled: string[] }> {
  return sendFile('/candidates/parse-resume', token, file)
}

export function uploadSubmissionResume(token: string, submissionId: number, file: File): Promise<CandidateSubmission> {
  return sendFile(`/candidates/submissions/${submissionId}/resume`, token, file)
}

export function fetchSubmissionResume(token: string, submissionId: number): Promise<Blob> {
  return fetchBlob(`/candidates/submissions/${submissionId}/resume`, token, 'Unable to open the resume')
}

// ---------------------------------------------------------------------------
// Recruiter performance
// ---------------------------------------------------------------------------

export type RecruiterPerformance = {
  id: number
  name: string
  email: string
  totals: {
    positions: number
    open_positions: number
    clients: number
    vendors: number
    submissions: number
    in_process: number
    closures: number
    closures_in_period: number
    joined: number
    yet_to_join?: number
    dropped_out?: number
  }
  positions: Array<{ id: number; title: string; status: string; client_id: number | null; client_name: string | null; openings: number; submissions: number; closures: number }>
  // closures per client; id 0 = positions with no client linked
  clients: Array<{ id: number; name: string; positions: number; closures: number; joined?: number }>
  vendors: Array<{ id: number; name: string; positions: number; submissions: number; closures: number }>
  closures: Array<{ submission_id: number; candidate_name: string; job_id: number; job_title: string; client_name: string | null; vendor_name: string | null; status: string; closed_at: string | null; in_period: boolean }>
}

export function getRecruiterPerformance(
  token: string,
  range?: { start: Date; end: Date },
): Promise<{ recruiters: RecruiterPerformance[]; unassigned_open_positions: number }> {
  const query = range ? `?start=${encodeURIComponent(range.start.toISOString())}&end=${encodeURIComponent(range.end.toISOString())}` : ''
  return request(`/recruiters/performance${query}`, token)
}

export function setJobRecruiter(token: string, jobId: number, recruiterId: number | null): Promise<Job> {
  return sendCandidateRequest<Job>(`/jobs/${jobId}`, token, 'PATCH', { recruiter_id: recruiterId })
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export type ProfileFields = { full_name?: string | null; phone?: string | null; job_title?: string | null }

// Your own profile (any signed-in user). Email and role cannot be changed here.
export function updateMyProfile(token: string, fields: ProfileFields): Promise<Me> {
  return sendCandidateRequest<Me>('/auth/me', token, 'PATCH', fields)
}

export function changeMyPassword(token: string, currentPassword: string, newPassword: string): Promise<{ message: string }> {
  return sendCandidateRequest('/auth/change-password', token, 'POST', { current_password: currentPassword, new_password: newPassword })
}

// Super Admin: edit someone else's profile.
export function setUserProfile(token: string, userId: number, fields: ProfileFields): Promise<UserAccount> {
  return sendCandidateRequest<UserAccount>(`/users/${userId}/profile`, token, 'PATCH', fields)
}

// ---------------------------------------------------------------------------
// Reports (100 rows per page; Excel download contains every matching row)
// ---------------------------------------------------------------------------

export type ReportInfo = { key: string; title: string; description: string }
export type ReportColumn = { key: string; label: string; type: 'text' | 'number' | 'date' | 'money' | 'percent' }
export type ReportPage = ReportInfo & {
  columns: ReportColumn[]
  rows: Array<Record<string, string | number | null>>
  total: number
  page: number
  page_size: number
  pages: number
}
export type ReportFilters = { start?: Date | null; end?: Date | null; clientId?: number | null; q?: string }

function reportQuery(filters: ReportFilters, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(extra)
  if (filters.start) params.set('start', filters.start.toISOString())
  if (filters.end) params.set('end', filters.end.toISOString())
  if (filters.clientId != null) params.set('client_id', String(filters.clientId))
  if (filters.q?.trim()) params.set('q', filters.q.trim())
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function listReports(token: string): Promise<ReportInfo[]> {
  return request<ReportInfo[]>('/reports', token)
}

export function getReport(token: string, key: string, filters: ReportFilters, page: number): Promise<ReportPage> {
  return request<ReportPage>(`/reports/${key}${reportQuery(filters, { page: String(page), page_size: '100' })}`, token)
}

export function downloadReportExcel(token: string, key: string, filters: ReportFilters): Promise<Blob> {
  // dates in the file follow this computer's timezone
  const tzOffset = String(-new Date().getTimezoneOffset())
  return fetchBlob(`/reports/${key}/export${reportQuery(filters, { tz_offset: tzOffset })}`, token, 'The Excel file could not be created')
}

// ---------------------------------------------------------------------------
// Feedback (bugs and feature ideas)
// ---------------------------------------------------------------------------

export type FeedbackKind = 'bug' | 'feature' | 'other'
export type FeedbackStatus = 'new' | 'in_progress' | 'done' | 'wont_fix'
export type FeedbackItem = {
  id: number
  kind: FeedbackKind
  title: string
  details: string
  page: string | null
  browser: string | null
  status: FeedbackStatus
  admin_note: string | null
  created_at: string
  updated_at: string
  user_name: string | null
  user_email: string | null
  user_role: string | null
  user_company: string | null
}

export function sendFeedback(token: string, input: { kind: FeedbackKind; title: string; details: string; page?: string; browser?: string }): Promise<FeedbackItem> {
  return sendCandidateRequest<FeedbackItem>('/feedback', token, 'POST', input)
}

export function getMyFeedback(token: string): Promise<FeedbackItem[]> {
  return request<FeedbackItem[]>('/feedback/mine', token)
}

export function listFeedback(token: string, filters: { status?: string; kind?: string } = {}): Promise<FeedbackItem[]> {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.kind) params.set('kind', filters.kind)
  const query = params.toString()
  return request<FeedbackItem[]>(`/feedback${query ? `?${query}` : ''}`, token)
}

export function updateFeedback(token: string, id: number, changes: { status?: FeedbackStatus; admin_note?: string | null }): Promise<FeedbackItem> {
  return sendCandidateRequest<FeedbackItem>(`/feedback/${id}`, token, 'PATCH', changes)
}

export function downloadFeedbackExcel(token: string, filters: { status?: string; kind?: string } = {}): Promise<Blob> {
  const params = new URLSearchParams({ tz_offset: String(-new Date().getTimezoneOffset()) })
  if (filters.status) params.set('status', filters.status)
  if (filters.kind) params.set('kind', filters.kind)
  return fetchBlob(`/feedback/export?${params}`, token, 'The Excel file could not be created')
}

// Edit a job's details (Super Admin). Only the fields sent are changed.
export function updateJobDetails(token: string, jobId: number, input: Partial<CreateJobInput>): Promise<Job> {
  return sendCandidateRequest<Job>(`/jobs/${jobId}`, token, 'PATCH', input)
}

// ---------------------------------------------------------------------------
// Revenue (Super Admin): fee % x annual CTC for every candidate who joined
// ---------------------------------------------------------------------------

export type RevenueSummary = {
  default_fee_percent: number
  total: number
  joins: number
  missing_ctc: number
  buckets: Array<{ key: string; revenue: number; joins: number }>
  clients: Array<{ client_name: string; revenue: number; joins: number }>
  items: Array<{ submission_id: number; candidate_name: string; job_title: string; client_name: string; joined_at: string; ctc: number; ctc_source: 'candidate' | 'job' | 'missing'; fee_percent: number; revenue: number }>
}

export function getRevenue(token: string, range: { start: Date; end: Date }, bucket: 'day' | 'month'): Promise<RevenueSummary> {
  const params = new URLSearchParams({ start: range.start.toISOString(), end: range.end.toISOString(), bucket, tz_offset: String(-new Date().getTimezoneOffset()) })
  return request<RevenueSummary>(`/revenue?${params}`, token)
}

// Record the annual CTC offered to a candidate (your team only).
export function setOfferedCtc(token: string, submissionId: number, offeredCtc: number | null): Promise<CandidateSubmission> {
  return sendCandidateRequest<CandidateSubmission>(`/candidates/submissions/${submissionId}/offer`, token, 'PATCH', { offered_ctc: offeredCtc })
}

// ---------------------------------------------------------------------------
// TalentVault (resume bank) — DM&I team only
// ---------------------------------------------------------------------------
export type TalentCard = {
  id: number
  full_name: string
  email: string
  phone: string | null
  total_experience: number | null
  relevant_experience: number | null
  current_location: string | null
  current_employer: string | null
  highest_qualification: string | null
  skills: string[]
  source: string | null
  added_by: string | null
  created_at: string
  updated_at: string | null
  submissions: number
  last_job_title: string | null
  last_status: string | null
  last_submitted_at: string | null
  cv_kind: 'profile' | 'submission' | null
  cv_id: number | null
  cv_name: string | null
  resume_match: string | null
}

export type TalentSearch = {
  q?: string
  match?: 'all' | 'any'
  location?: string
  min_exp?: string
  max_exp?: string
  employer?: string
  qualification?: string
  has_cv?: boolean
  active_days?: string
  sort?: 'recent' | 'experience' | 'name'
  page?: number
  page_size?: number
}

export type TalentSearchResult = { total: number; page: number; pages: number; page_size: number; items: TalentCard[] }
export type TalentSummary = { profiles: number; added_last_30_days: number; with_resume_text: number }
export type BulkResult = {
  results: Array<{ file: string; status: 'added' | 'updated' | 'skipped' | 'error'; message: string; candidate_id?: number }>
  added: number
  updated: number
  skipped: number
  error: number
}

export function searchTalent(token: string, search: TalentSearch): Promise<TalentSearchResult> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '' || value === false) continue
    params.set(key, String(value))
  }
  return request(`/talent/search?${params.toString()}`, token)
}

export function getTalentSummary(token: string): Promise<TalentSummary> {
  return request('/talent/summary', token)
}

export function addTalentProfile(token: string, input: Omit<SubmitCandidateInput, 'job_id' | 'notes'>): Promise<TalentCard> {
  return request('/talent/candidates', token, { method: 'POST', body: JSON.stringify(input) })
}

export function uploadTalentResume(token: string, candidateId: number, file: File): Promise<TalentCard> {
  return sendFile(`/talent/candidates/${candidateId}/resume`, token, file)
}

export function bulkUploadTalent(token: string, files: File[]): Promise<BulkResult> {
  return sendFile('/talent/bulk', token, files, 'Upload failed', 'files')
}

export function reindexTalent(token: string): Promise<{ indexed: number; checked: number }> {
  return request('/talent/reindex', token, { method: 'POST' })
}

export function fetchTalentResume(token: string, card: Pick<TalentCard, 'cv_kind' | 'cv_id'>): Promise<Blob> {
  const path = card.cv_kind === 'profile' ? `/talent/candidates/${card.cv_id}/resume` : `/candidates/submissions/${card.cv_id}/resume`
  return fetchBlob(path, token, 'Unable to open the resume')
}

// ---------------------------------------------------------------------------
// Client agreements
// ---------------------------------------------------------------------------

// Details suggested from a signed agreement (all optional: whatever could be found)
export type AgreementDetails = {
  readable: boolean
  company_name?: string | null
  address?: string | null
  contract_type?: ContractType | null
  contract_start?: string | null
  contract_end?: string | null
  fee_percent?: number | null
  payment_terms?: string | null
  replacement_period?: string | null
  gstin?: string | null
  pan_number?: string | null
  contacts?: Array<{ contact_type: ContactType; name: string; designation?: string | null; email: string | null; phone: string | null }>
}

export function readClientAgreement(token: string, file: File): Promise<AgreementDetails> {
  return sendFile<AgreementDetails>('/clients/agreement/read', token, file)
}

export function uploadClientAgreement(token: string, clientId: number, file: File): Promise<Client> {
  return sendFile<Client>(`/clients/${clientId}/agreement`, token, file)
}

export function fetchClientAgreement(token: string, clientId: number): Promise<Blob> {
  return fetchBlob(`/clients/${clientId}/agreement`, token, 'Unable to open the agreement')
}

// ---------------------------------------------------------------------------
// Billing (Super Admin)
// ---------------------------------------------------------------------------

export type InvoiceStatus = 'TO_BILL' | 'INVOICED' | 'PAID'

export type BillingContact = {
  contact_type: ContactType
  name: string
  designation: string | null
  email: string | null
  phone: string | null
  is_primary: boolean
}

export type BillingItem = {
  submission_id: number
  candidate_name: string
  candidate_email: string | null
  job_id: number
  job_title: string
  client_id: number | null
  client_name: string
  payment_terms: string | null
  gstin: string | null
  tas_name: string | null
  partner_name: string | null
  joined_at: string
  ctc: number
  ctc_source: 'candidate' | 'job' | 'missing'
  fee_percent: number
  amount: number
  invoice_status: InvoiceStatus
  invoice_number: string | null
  invoice_date: string | null
  payment_date: string | null
  billing_note: string | null
  contacts: BillingContact[]
  client_address: string | null
  joining_date: string
  expected_joining_date: string | null
  replacement_period: string | null
  replacement_ends: string | null
}

// DM&I's own details printed on invoices (COMPANY_* settings on the server)
export type InvoiceIssuer = {
  name: string
  address: string | null
  gstin: string | null
  pan: string | null
  bank_name: string | null
  bank_account: string | null
  bank_ifsc: string | null
  bank_branch: string | null
}

export type BillingSummary = {
  default_fee_percent: number
  totals: Record<InvoiceStatus, { count: number; amount: number }>
  items: BillingItem[]
  issuer?: InvoiceIssuer
}

export function getBilling(token: string): Promise<BillingSummary> {
  return request<BillingSummary>('/billing', token)
}

export type BillingUpdate = {
  invoice_status?: InvoiceStatus
  invoice_number?: string | null
  invoice_date?: string | null
  payment_date?: string | null
  billing_note?: string | null
}

export function updateBilling(token: string, submissionId: number, input: BillingUpdate): Promise<BillingItem> {
  return sendCandidateRequest<BillingItem>(`/billing/${submissionId}`, token, 'PATCH', input)
}

// ---------------------------------------------------------------------------
// DM&I's own LinkedIn page and website (dashboard card)
// ---------------------------------------------------------------------------

export type CompanyLinks = {
  linkedin_url: string
  website_url: string
  followers: number | null
  followers_updated_at: string | null
  previous_followers: number | null
  previous_updated_at: string | null
  source: 'linkedin' | 'manual' | null
  read_from_linkedin_at: string | null
  checked_at: string | null
  refreshed?: boolean | null
  can_update: boolean
}

export function getCompanyLinks(token: string): Promise<CompanyLinks> {
  return request<CompanyLinks>('/company/linkedin', token)
}

// Read the count from LinkedIn now
export function refreshLinkedInFollowers(token: string): Promise<CompanyLinks> {
  return sendCandidateRequest<CompanyLinks>('/company/linkedin/refresh', token, 'POST')
}

// Type the count in by hand (when LinkedIn will not share it)
export function updateLinkedInFollowers(token: string, followers: number): Promise<CompanyLinks> {
  return sendCandidateRequest<CompanyLinks>('/company/linkedin', token, 'PUT', { followers })
}

// ---------------------------------------------------------------------------
// Admin: temporary password, activity log, backup
// ---------------------------------------------------------------------------

export function adminResetPassword(token: string, userId: number, newPassword: string): Promise<{ message: string }> {
  return sendCandidateRequest(`/users/${userId}/password`, token, 'POST', { new_password: newPassword })
}

export type ActivityEntry = { id: number; action: string; summary: string; user_email: string | null; created_at: string }
export type ActivityPage = { page: number; has_more: boolean; items: ActivityEntry[] }

export function getActivity(token: string, filters: { q?: string; action?: string; page?: number }): Promise<ActivityPage> {
  const params = new URLSearchParams()
  if (filters.q?.trim()) params.set('q', filters.q.trim())
  if (filters.action) params.set('action', filters.action)
  params.set('page', String(filters.page ?? 1))
  return request<ActivityPage>(`/audit-logs?${params}`, token)
}

export function downloadBackup(token: string): Promise<Blob> {
  return fetchBlob('/audit-logs/backup', token, 'Unable to create the backup')
}

// ---------------------------------------------------------------------------
// Candidates: delete on request, joining dates, interviews
// ---------------------------------------------------------------------------

export function deleteCandidateData(token: string, candidateId: number): Promise<{ message: string }> {
  return sendCandidateRequest(`/candidates/${candidateId}`, token, 'DELETE')
}

export function setJoiningDates(
  token: string,
  submissionId: number,
  dates: { expected_joining_date?: string | null; joining_date?: string | null },
): Promise<CandidateSubmission> {
  return sendCandidateRequest(`/candidates/submissions/${submissionId}/joining`, token, 'PATCH', dates)
}

export type InterviewMode = 'ONLINE' | 'IN_PERSON' | 'PHONE'
export type Interview = {
  id: number
  submission_id: number
  candidate_name: string
  job_id: number
  job_title: string
  client_name: string | null
  scheduled_at: string
  round: string
  mode: InterviewMode
  interviewer: string | null
  location: string | null
  notes: string | null
}
export type InterviewInput = Pick<Interview, 'scheduled_at' | 'round' | 'mode' | 'interviewer' | 'location' | 'notes'>

export function getInterviews(token: string, submissionId: number): Promise<Interview[]> {
  return request<Interview[]>(`/candidates/submissions/${submissionId}/interviews`, token)
}

export function scheduleInterview(token: string, submissionId: number, input: InterviewInput): Promise<Interview> {
  return sendCandidateRequest(`/candidates/submissions/${submissionId}/interviews`, token, 'POST', input)
}

export function cancelInterview(token: string, interviewId: number): Promise<{ message: string }> {
  return sendCandidateRequest(`/candidates/interviews/${interviewId}`, token, 'DELETE')
}

export function getUpcomingInterviews(token: string): Promise<Interview[]> {
  return request<Interview[]>('/candidates/interviews/upcoming', token)
}

// ---------------------------------------------------------------------------
// Public job link (no sign-in)
// ---------------------------------------------------------------------------

export type PublicJob = {
  title: string
  location: string
  work_arrangement: string | null
  min_experience: number
  max_experience: number | null
  qualification: string | null
  mandatory_skills: string | null
  preferred_skills: string | null
  description: string
}

export function getShareRef(token: string, jobId: number): Promise<{ ref: string; is_open: boolean }> {
  return request(`/public/share/${jobId}`, token)
}

export async function getPublicJob(ref: string): Promise<PublicJob> {
  const response = await fetch(`${API_BASE_URL}/public/jobs/${encodeURIComponent(ref)}`, { headers: { Accept: 'application/json' } })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Unable to load the job (${response.status}).`)
  return data as PublicJob
}

export async function applyToPublicJob(ref: string, form: FormData): Promise<{ message: string }> {
  const response = await fetch(`${API_BASE_URL}/public/jobs/${encodeURIComponent(ref)}/apply`, {
    method: 'POST', headers: { Accept: 'application/json' }, body: form,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = data?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? 'Please check the highlighted details.' : `Unable to apply (${response.status}).`)
  }
  return data as { message: string }
}
