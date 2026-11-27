
import { useCallback, useEffect, useState } from 'react'
import DashboardOverview from './components/DashboardOverview'
import CandidatesPage, { type CandidateFilters } from './components/CandidatesPage'
import { JobPartnersModal, PartnerRequirementsModal } from './components/PartnerAssignments'
import PartnerRequirementsPage from './components/PartnerRequirementsPage'
import UsersPage from './components/UsersPage'
import ProfilePage from './components/ProfilePage'
import ReportsPage from './components/ReportsPage'
import BillingPage from './components/BillingPage'
import ClientsPage from './components/ClientsPage'
import VendorsPage from './components/VendorsPage'
import JobsPage, { type JobFormRequest } from './components/JobsPage'
import TalentVaultPage from './components/TalentVaultPage'
import FeedbackButton from './components/FeedbackButton'
import FeedbackPage from './components/FeedbackPage'
import ActivityPage from './components/ActivityPage'
import GlobalSearch from './components/GlobalSearch'
import { PublicApplyPage } from './components/PublicJob'
import LoginPage from './components/LoginPage'
import GuidedTour from './components/GuidedTour'
import { tourFor, type TourPage } from './tourSteps'
import sidebarLogo from './assets/dmi-logo-sidebar.webp'
import { initials } from './profileUtils'
import ClientPositionsModal from './components/ClientPositionsModal'
import { ClientCandidatesPage, ClientJobsPage, ClientOverview, type ClientTab } from './components/ClientPortal'
import JobJDModal from './components/JobJDModal'
import {
  getClients,
  getJobs,
  getSubmissions,
  getCandidatePermissions,
  getJobAssignments,
  getMe,
  listFeedback,
  IS_DEMO,
  setClientActive,
  setJobActive,
  getRecruiterPerformance,
  setJobRecruiter,
  setVendorActive,
  getJobPermissions,
  getVendors,
  type CandidatePermissions,
  type JobAssignment,
  type Me,
  type CandidateSubmission,
  type Client,
  type Job,
  type Vendor,
} from './api/client'
import './App.css'

const TOKEN_KEY = 'vms_access_token'

// Signed in for this browser tab only (sessionStorage), or on this computer
// until the token expires when "Remember me" is ticked (localStorage).
function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
function storeToken(token: string, remember: boolean) {
  try {
    forgetStoredToken()
    ;(remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token)
  } catch {
    // storage unavailable: the session still works until the page is reloaded
  }
}
function forgetStoredToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // nothing stored
  }
}


const NO_CANDIDATE_PERMISSIONS: CandidatePermissions = { can_submit: false, can_update_status: false, is_vendor_user: false, can_see_clients: true }

type Page = 'dashboard' | 'jobs' | 'clients' | 'vendors' | 'candidates' | 'talent' | 'users' | 'profile' | 'reports' | 'feedback' | 'billing' | 'activity'
 
function App() {
  const [token, setToken] = useState<string | null>(
    () => readStoredToken(),
  )

  const [page, setPage] = useState<Page>('dashboard')
  const [jobFilter, setJobFilter] = useState<'all' | 'open'>('all')
  const [feedbackNew, setFeedbackNew] = useState<number | null>(null)
  const [tourOpen, setTourOpen] = useState(false)
  const tourNavigate = useCallback((target: TourPage) => setPage(target), [])
  const closeTour = useCallback(() => setTourOpen(false), [])
  const tourSteps = tourFor(page)
  // Active recruiters (for assigning positions); empty for partner/client logins.
  const [recruiterOptions, setRecruiterOptions] = useState<Array<{ id: number; name: string }>>([])
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const [jobs, setJobs] = useState<Job[]>([])
  const [vendors, setVendors] = useState<Vendor[]>([])
  
  const [viewingJobJD, setViewingJobJD] = useState<Job | null>(null)
  const [viewingClientJDsId, setViewingClientJDsId] = useState<number | null>(null)

  const [canChangeJobStatus, setCanChangeJobStatus] = useState(false)
  const [canManageJobs, setCanManageJobs] = useState(false)
  const [submissions, setSubmissions] = useState<CandidateSubmission[]>([])
  const [candidatePermissions, setCandidatePermissions] = useState<CandidatePermissions>(NO_CANDIDATE_PERMISSIONS)
  // Filters pre-set by "Candidates (n)" links on other pages; the key re-applies them on each click.
  const [candidateFilters, setCandidateFilters] = useState<CandidateFilters>({})
  const [candidatesNavKey, setCandidatesNavKey] = useState(0)
  // Channel-partner assignments (job <-> vendor); only Super Admin can load them.
  const [assignments, setAssignments] = useState<JobAssignment[]>([])
  const [managingPartnersJobId, setManagingPartnersJobId] = useState<number | null>(null)
  const [viewingPartnerId, setViewingPartnerId] = useState<number | null>(null)
  // Who is signed in: roles + permissions decide which pages and buttons are shown.
  const [me, setMe] = useState<Me | null>(null)
  const [clientTab, setClientTab] = useState<ClientTab>('review')
  const [clientJobFilter, setClientJobFilter] = useState<number | null>(null)
  const [clientNavKey, setClientNavKey] = useState(0)

  // Set by other pages to open the Jobs page's form (blank for a client, or to edit a job).
  const [jobFormRequest, setJobFormRequest] = useState<JobFormRequest | null>(null)

  const [clients, setClients] = useState<Client[]>([])
 

  const [loading, setLoading] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const logout = useCallback(() => {
    forgetStoredToken()
    setToken(null)
    setJobs([])
    setCanChangeJobStatus(false)
    setCanManageJobs(false)
    setSubmissions([])
    setCandidatePermissions(NO_CANDIDATE_PERMISSIONS)
    setAssignments([])
    setMe(null)
    setVendors([])
    setClients([])
    setPage('dashboard')
    setError(null)
    setSuccess(null)
  }, [])

  const loadDashboard = useCallback(
    async (accessToken: string) => {
      setLoading(true)
      setError(null)

      try {
        const [jobData, vendorData, clientData, jobPermissions, submissionData, candidatePerms, assignmentData, meData, recruiterData] = await Promise.all([
          getJobs(accessToken),
          // Only Super Admin may list vendors/clients (403 for Recruiter and Vendor roles);
          // those roles still get names for candidates from the submissions themselves.
          getVendors(accessToken).catch((): Vendor[] => []),
          getClients(accessToken).catch((): Client[] => []),
          getJobPermissions(accessToken),
          // Roles without candidate access (or an older backend) just see zero submissions.
          getSubmissions(accessToken).catch((): CandidateSubmission[] => []),
          getCandidatePermissions(accessToken).catch(() => NO_CANDIDATE_PERMISSIONS),
          getJobAssignments(accessToken).catch((): JobAssignment[] => []),
          getMe(accessToken).catch((): Me | null => null),
          getRecruiterPerformance(accessToken).catch(() => null),
        ])

        setRecruiterOptions(Array.isArray(recruiterData?.recruiters) ? recruiterData.recruiters.map((recruiter) => ({ id: recruiter.id, name: recruiter.name })) : [])

        // An older backend's /auth/me has no roles/permissions; then keep the previous behaviour.
        setMe(meData && Array.isArray(meData.permissions) && typeof meData.user_type === 'string' ? meData : null)
        if (meData && Array.isArray(meData.permissions) && meData.permissions.includes('users.manage')) {
          listFeedback(accessToken, { status: 'new' })
            .then((items) => setFeedbackNew(Array.isArray(items) ? items.length : null))
            .catch(() => setFeedbackNew(null))
        }

        setAssignments(Array.isArray(assignmentData) ? assignmentData : [])

        setCandidatePermissions(candidatePerms)

        setSubmissions(Array.isArray(submissionData) ? submissionData : [])
        setJobs(jobData)
        setVendors(vendorData)
        setClients(clientData)
        setCanChangeJobStatus(jobPermissions.can_change_status)
        setCanManageJobs(jobPermissions.can_manage_jobs ?? jobPermissions.can_change_status)
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load dashboard data.'

        if (message.includes('session has expired')) {
          logout()
        }

        setError(message)
      } finally {
        setLoading(false)
      }
    },
    [logout],
  )

  useEffect(() => {
    if (token) {
      void loadDashboard(token)
    }
  }, [token, loadDashboard])


  // Public job link (/?apply=<ref>): no sign-in needed
  const applyRef = new URLSearchParams(window.location.search).get('apply')
  if (applyRef) return <PublicApplyPage jobRef={applyRef} />

  if (!token) {
    return <LoginPage error={error} setError={setError} onSignedIn={(accessToken, remember) => { storeToken(accessToken, remember); setToken(accessToken) }} />
  }

  const openJobForm = (request: Omit<JobFormRequest, 'key'>) => {
    setJobFormRequest({ key: Date.now(), ...request })
    setError(null)
    setSuccess(null)
    setViewingJobJD(null)
    setPage('jobs')
  }

  const openCandidates = (filters: CandidateFilters = {}) => {
    setCandidateFilters(filters)
    setCandidatesNavKey((key) => key + 1)
    setError(null)
    setSuccess(null)
    setPage('candidates')
  }

  const refreshSubmissions = async () => {
    if (!token) return
    try {
      const data = await getSubmissions(token)
      setSubmissions(Array.isArray(data) ? data : [])
    } catch (err) {
      if (err instanceof Error && err.message.includes('session has expired')) logout()
      throw err
    }
  }

  const candidateCount = (match: (item: CandidateSubmission) => boolean) => submissions.filter(match).length

  // Deactivated jobs are only listed on the Jobs page (when "Show deactivated" is on).
  const visibleJobs = jobs.filter((job) => job.is_active !== false)

  async function assignRecruiter(job: Job, recruiterId: number | null) {
    if (!token) return
    setTogglingId(`rec-${job.id}`)
    setError(null)
    setSuccess(null)
    try {
      const updated = await setJobRecruiter(token, job.id, recruiterId)
      setJobs((current) => current.map((item) => (item.id === job.id ? { ...item, ...updated } : item)))
      setSuccess(recruiterId === null ? `${job.title} no longer has a recruiter.` : `${job.title} is now owned by ${updated.recruiter_name ?? 'the selected recruiter'}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The TAS could not be assigned.')
    } finally {
      setTogglingId(null)
    }
  }

  // Deactivate / activate. Nothing is deleted; the record keeps its history.
  async function toggleActive(kind: 'job' | 'client' | 'vendor', id: number, name: string, makeActive: boolean) {
    if (!token) return
    setTogglingId(`${kind}-${id}`)
    setError(null)
    setSuccess(null)
    try {
      if (kind === 'job') {
        const updated = await setJobActive(token, id, makeActive)
        setJobs((current) => current.map((job) => (job.id === id ? { ...job, ...updated } : job)))
      } else if (kind === 'client') {
        const updated = await setClientActive(token, id, makeActive)
        setClients((current) => current.map((client) => (client.id === id ? { ...client, ...updated } : client)))
      } else {
        const updated = await setVendorActive(token, id, makeActive)
        setVendors((current) => current.map((vendor) => (vendor.id === id ? { ...vendor, ...updated } : vendor)))
      }
      setSuccess(`${name} ${makeActive ? 'activated' : 'deactivated'}.${makeActive ? '' : ' You can activate it again at any time.'}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The change could not be saved.')
    } finally {
      setTogglingId(null)
    }
  }

  const refreshAssignments = async () => {
    if (!token) return
    const data = await getJobAssignments(token)
    setAssignments(Array.isArray(data) ? data : [])
  }

  // Role-based access. Without /auth/me (older backend) fall back to the previous behaviour.
  const can = (code: string) => (me ? me.permissions.includes(code) : true)
  const isClient = me?.user_type === 'client' || candidatePermissions.is_client_user === true
  const canManageClients = can('clients.manage')
  const canViewClients = canManageClients || can('clients.view')
  const canManageVendors = can('vendors.manage')
  const canViewVendors = canManageVendors || can('vendors.view')
  const canManageUsers = me ? me.permissions.includes('users.manage') : false
  const roleLabel = !me ? '' : me.user_type === 'super_admin' ? 'Super Admin' : me.user_type === 'recruiter' ? 'TAS'
    : me.user_type === 'partner' ? `Channel partner${me.vendor_name ? ` · ${me.vendor_name}` : ''}`
      : me.user_type === 'client' ? `Client${me.client_name ? ` · ${me.client_name}` : ''}` : me.roles.join(', ')
  const openClientCandidates = (tab: ClientTab, jobId: number | null = null) => {
    setClientTab(tab)
    setClientJobFilter(jobId)
    setClientNavKey((key) => key + 1)
    setPage('candidates')
  }

  // Channel-partner (vendor) logins get their own views, and may not be allowed to see clients.
  const partnerView = candidatePermissions.is_vendor_user
  const hideClientsInUI = partnerView && candidatePermissions.can_see_clients === false
  const clientNameFor = (job: Job) =>
    job.client_name ?? (job.client_id == null ? 'No client linked' : clients.find((client) => client.id === job.client_id)?.company_name ?? `Client #${job.client_id}`)

  const activeVendors = vendors.filter((vendor) => vendor.is_active).length
  const activeClients = clients.filter((client) => client.is_active).length




  return (
    <div className="vms-app">
      <aside className="sidebar">
        <h2 className="sidebar-brand">
          <img src={sidebarLogo} alt="DM&I Technologies" width={167} height={156} />
          <span className="sr-only">Recruitment VMS</span>
        </h2>

        <nav aria-label="Main navigation">
          <a
            href="#dashboard"
            className={page === 'dashboard' ? 'active' : ''}
            onClick={() => setPage('dashboard')}
          >
            {isClient ? 'Overview' : 'Dashboard'}
          </a>

          <a
            href="#jobs"
            className={page === 'jobs' ? 'active' : ''}
            onClick={() => setPage('jobs')}
          >
            {isClient ? 'Our Jobs' : partnerView ? 'Requirements' : 'Jobs'}
          </a>

          <a
            href="#candidates"
            className={page === 'candidates' ? 'active' : ''}
            onClick={() => (isClient ? openClientCandidates('review') : openCandidates())}
          >
            Candidates
          </a>

          {!partnerView && !isClient && (
            <a
              href="#talent"
              className={page === 'talent' ? 'active' : ''}
              onClick={() => setPage('talent')}
              data-tour="talent-nav"
            >
              TalentVault
            </a>
          )}

          {!partnerView && !isClient && canViewVendors && (
            <a
              href="#vendors"
              className={page === 'vendors' ? 'active' : ''}
              onClick={() => setPage('vendors')}
            >
              Vendors
            </a>
          )}

          {!partnerView && !isClient && canViewClients && (
            <a
              href="#clients"
              className={page === 'clients' ? 'active' : ''}
              onClick={() => setPage('clients')}
            >
              Clients
            </a>
          )}

          {canManageUsers && (
            <a
              href="#users"
              className={page === 'users' ? 'active' : ''}
              onClick={() => setPage('users')}
            >
              Users
            </a>
          )}

          {canManageUsers && (
            <a
              href="#feedback"
              className={page === 'feedback' ? 'active' : ''}
              onClick={(event) => {
                event.preventDefault()
                setPage('feedback')
              }}
            >
              Feedback{feedbackNew ? <span className="nav-badge" aria-label={`${feedbackNew} new`}>{feedbackNew}</span> : null}
            </a>
          )}

          {!partnerView && !isClient && (
            <a
              href="#reports"
              className={page === 'reports' ? 'active' : ''}
              onClick={(event) => {
                event.preventDefault()
                setPage('reports')
              }}
            >
              Reports
            </a>
          )}

          {me?.user_type === 'super_admin' && (
            <a
              href="#billing"
              className={page === 'billing' ? 'active' : ''}
              onClick={(event) => {
                event.preventDefault()
                setPage('billing')
              }}
            >
              Billing
            </a>
          )}

          {me?.user_type === 'super_admin' && (
            <a
              href="#activity"
              className={page === 'activity' ? 'active' : ''}
              onClick={(event) => {
                event.preventDefault()
                setPage('activity')
              }}
            >
              Activity log
            </a>
          )}
        </nav>

        {me && (
          <button
            type="button"
            className={`sidebar-identity${page === 'profile' ? ' active' : ''}`}
            aria-label="Signed in user"
            title="Open my profile"
            onClick={() => setPage('profile')}
          >
            <span className="pf-avatar" aria-hidden="true">{initials(me.full_name, me.email)}</span>
            <span className="sidebar-identity-text">
              <strong title={me.email}>{me.full_name || me.email}</strong>
              {me.full_name && <small className="sidebar-email">{me.email}</small>}
              <small>{roleLabel}</small>
              <small className="sidebar-profile-link">My profile</small>
            </span>
          </button>
        )}

        <button className="logout-button" onClick={logout}>
          Sign out
        </button>
      </aside>

      <main className="main-content">
        {IS_DEMO && (
          <p className="demo-banner" role="note">
            <strong>DEMO</strong> Test environment with sample data, not real clients or candidates. Found a bug or have an idea? Use <strong>Feedback</strong> at the bottom right.
          </p>
        )}
        {!partnerView && !isClient && me && (
          <GlobalSearch
            jobs={jobs}
            clients={clients}
            submissions={submissions}
            onJob={setViewingJobJD}
            onClient={(client) => setViewingClientJDsId(client.id)}
            onCandidate={(name) => openCandidates({ search: name })}
          />
        )}
        {page === 'profile' && me ? (
          <ProfilePage key={me.id} token={token} me={me} onUpdated={setMe} />
        ) : isClient && me && page === 'dashboard' ? (
          <ClientOverview token={token} me={me} jobs={visibleJobs} submissions={submissions} loading={loading} onOpenCandidates={(tab) => openClientCandidates(tab)} />
        ) : isClient && page === 'jobs' ? (
          <ClientJobsPage
            jobs={visibleJobs}
            submissions={submissions}
            loading={loading}
            onViewJD={setViewingJobJD}
            onOpenCandidates={(tab, jobId) => openClientCandidates(tab, jobId ?? null)}
          />
        ) : isClient && page === 'candidates' ? (
          <ClientCandidatesPage
            key={clientNavKey}
            token={token}
            jobs={visibleJobs}
            submissions={submissions}
            loading={loading}
            initialTab={clientTab}
            initialJobId={clientJobFilter}
            onReload={refreshSubmissions}
            onViewJD={(jobId) => {
              const job = jobs.find((item) => item.id === jobId)
              if (job) setViewingJobJD(job)
            }}
          />
        ) : page === 'feedback' && canManageUsers && token ? (
          <FeedbackPage token={token} onCountChange={setFeedbackNew} />
        ) : page === 'talent' && !partnerView && !isClient && token ? (
          <TalentVaultPage token={token} canAdd={candidatePermissions.can_submit} canDelete={me?.user_type === 'super_admin'} />
        ) : page === 'activity' && me?.user_type === 'super_admin' && token ? (
          <ActivityPage token={token} />
        ) : page === 'billing' && me?.user_type === 'super_admin' && token ? (
          <>
            <header className="page-header" id="billing">
              <h1>Billing</h1>
              <p>Invoice joined candidates and keep track of payments, with the client’s finance, SPOC and manager contacts at hand.</p>
            </header>
            <BillingPage token={token} />
          </>
        ) : page === 'reports' && !partnerView && !isClient ? (
          <ReportsPage token={token} clients={clients} />
        ) : page === 'users' && canManageUsers && me ? (
          <UsersPage token={token} me={me} vendors={vendors} clients={clients} />
        ) : page === 'dashboard' ? (
          <>
            <header className="page-header" id="dashboard">
              <h1>Dashboard</h1>
              <p>Recruitment operations overview</p>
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

            <DashboardOverview
              jobs={visibleJobs}
              submissions={submissions}
              clients={clients}
              activeVendors={activeVendors}
              activeClients={activeClients}
              loading={loading}
              onRefresh={() => token && void loadDashboard(token)}
              onOpenJobs={(filter) => {
                setJobFilter(filter)
                setPage('jobs')
              }}
              onOpenVendors={() => setPage('vendors')}
              onOpenCandidates={() => openCandidates()}
              hideClients={hideClientsInUI}
              token={token}
              showRecruiters={!partnerView && !isClient}
              showRevenue={me?.user_type === 'super_admin'}
              onOpenClients={() => setPage('clients')}
              onSelectJob={setViewingJobJD}
            />
          </>
        ) : page === 'jobs' && partnerView ? (
          <PartnerRequirementsPage
            jobs={visibleJobs}
            submissions={submissions}
            loading={loading}
            canSeeClients={!hideClientsInUI}
            canSubmit={candidatePermissions.can_submit}
            loadError={error}
            onViewJD={setViewingJobJD}
            onSubmitFor={(jobId) => openCandidates({ jobId, openSubmit: true })}
            onViewSubmissions={(jobId) => openCandidates({ jobId })}
          />
        ) : page === 'jobs' ? (
          <JobsPage
            token={token}
            jobs={jobs}
            setJobs={setJobs}
            clients={clients}
            assignments={assignments}
            recruiterOptions={recruiterOptions}
            loading={loading}
            error={error}
            success={success}
            setError={setError}
            setSuccess={setSuccess}
            reload={() => loadDashboard(token)}
            canManageJobs={canManageJobs}
            canChangeJobStatus={canChangeJobStatus}
            jobFilter={jobFilter}
            candidateCount={candidateCount}
            openCandidates={openCandidates}
            togglingId={togglingId}
            toggleActive={toggleActive}
            assignRecruiter={assignRecruiter}
            onManagePartners={setManagingPartnersJobId}
            onViewJD={setViewingJobJD}
            onEditJob={(job) => openJobForm({ job })}
            formRequest={jobFormRequest}
            onFormRequestDone={() => setJobFormRequest(null)}
          />
        ) : page === 'vendors' ? (
          <VendorsPage
            token={token}
            vendors={vendors}
            setVendors={setVendors}
            assignments={assignments}
            loading={loading}
            error={error}
            success={success}
            setError={setError}
            setSuccess={setSuccess}
            reload={() => loadDashboard(token)}
            canManageVendors={canManageVendors}
            candidateCount={candidateCount}
            openCandidates={openCandidates}
            onViewRequirements={setViewingPartnerId}
            togglingId={togglingId}
            toggleActive={toggleActive}
          />
        ) : page === 'candidates' ? (
          <CandidatesPage
            key={candidatesNavKey}
            token={token}
            submissions={submissions}
            jobs={visibleJobs}
            clients={clients}
            loading={loading}
            permissions={candidatePermissions}
            currentUserId={me?.id ?? null}
            isSuperAdmin={me?.user_type === 'super_admin'}
            initialFilters={candidateFilters}
            loadError={error}
            onReload={refreshSubmissions}
            onOpenJob={(jobId) => {
              const job = jobs.find((item) => item.id === jobId)
              if (job) setViewingJobJD(job)
            }}
          />
        ) : (
          <ClientsPage
            token={token}
            clients={clients}
            jobs={visibleJobs}
            loading={loading}
            error={error}
            success={success}
            setError={setError}
            setSuccess={setSuccess}
            reload={() => loadDashboard(token)}
            canManageClients={canManageClients}
            canManageJobs={canManageJobs}
            candidateCount={candidateCount}
            openCandidates={openCandidates}
            onAddJob={(clientId) => openJobForm({ clientId })}
            onViewJDs={setViewingClientJDsId}
            togglingId={togglingId}
            toggleActive={toggleActive}
          />
        )}
      {viewingClientJDsId !== null && clients.some((client) => client.id === viewingClientJDsId) && (
        <ClientPositionsModal
          client={clients.find((client) => client.id === viewingClientJDsId) as Client}
          jobs={visibleJobs}
          canManageJobs={canManageJobs}
          onClose={() => setViewingClientJDsId(null)}
          onViewJD={(job) => {
            setViewingClientJDsId(null)
            setViewingJobJD(job)
          }}
          onAddJob={(clientId) => {
            openJobForm({ clientId })
            setViewingClientJDsId(null)
          }}
        />
      )}

      {managingPartnersJobId != null && jobs.some((job) => job.id === managingPartnersJobId) && (
        <JobPartnersModal
          token={token}
          job={jobs.find((job) => job.id === managingPartnersJobId) as Job}
          vendors={vendors}
          assignments={assignments}
          submissions={submissions}
          clientName={clientNameFor(jobs.find((job) => job.id === managingPartnersJobId) as Job)}
          onClose={() => setManagingPartnersJobId(null)}
          onSaved={async (message) => {
            await refreshAssignments().catch(() => undefined)
            if (message) {
              setManagingPartnersJobId(null)
              setError(null)
              setSuccess(message)
            }
          }}
        />
      )}

      {viewingPartnerId != null && vendors.some((vendor) => vendor.id === viewingPartnerId) && (
        <PartnerRequirementsModal
          token={token}
          vendor={vendors.find((vendor) => vendor.id === viewingPartnerId) as Vendor}
          jobs={visibleJobs}
          clients={clients}
          assignments={assignments}
          submissions={submissions}
          onClose={() => setViewingPartnerId(null)}
          onChanged={refreshAssignments}
        />
      )}

      {viewingJobJD && (
        <JobJDModal
          job={viewingJobJD}
          clientName={viewingJobJD.client_name ?? clients.find((client) => client.id === viewingJobJD.client_id)?.company_name}
          hideClient={hideClientsInUI}
          token={token}
          canManageJobs={canManageJobs}
          onEdit={canManageJobs ? () => openJobForm({ job: viewingJobJD }) : undefined}
          onClose={() => setViewingJobJD(null)}
          onJobUpdated={(updated) => {
            setJobs((current) => current.map((job) => (job.id === updated.id ? { ...job, ...updated } : job)))
            setViewingJobJD((current) => (current && current.id === updated.id ? { ...current, ...updated } : current))
          }}
        />
      )}
        {me?.user_type === 'super_admin' && (
          <button
            type="button"
            data-tour="help"
            className="help-button"
            aria-label="Help: a guided tour of this page"
            title="Help for this page"
            onClick={() => setTourOpen(true)}
          >
            <span aria-hidden="true">?</span> Help
          </button>
        )}
        {tourOpen && tourSteps.length > 0 && <GuidedTour key={page} steps={tourSteps} currentPage={page} onNavigate={tourNavigate} onClose={closeTour} />}
        {token && me && (
          <FeedbackButton
            token={token}
            pageLabel={
              ({
                dashboard: isClient ? 'Overview' : 'Dashboard',
                jobs: isClient ? 'Our Jobs' : partnerView ? 'Requirements' : 'Jobs',
                candidates: 'Candidates',
                vendors: 'Vendors',
                clients: 'Clients',
                users: 'Users',
                profile: 'My profile',
                reports: 'Reports',
                feedback: 'Feedback',
                billing: 'Billing',
                activity: 'Activity log',
              } as Record<Page, string>)[page]
            }
          />
        )}
      </main>
    </div>
  )
}

export default App
