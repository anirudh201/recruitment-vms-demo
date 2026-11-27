// The Super Admin's help tours. Each page has its own tour; Help shows the one for the page you are on.
// Each step highlights one part of a page.
// Edit the wording here; "target" is a CSS selector for the part to highlight.

export type TourPage = 'dashboard' | 'jobs' | 'candidates' | 'talent' | 'vendors' | 'clients' | 'users' | 'feedback' | 'reports' | 'profile' | 'billing'

export type TourStep = { page: TourPage; section: string; target: string; title: string; body: string }

export const TOUR_STEPS: TourStep[] = [
  { page: 'dashboard', section: 'Dashboard', target: 'nav[aria-label="Main navigation"]', title: 'Main menu',
    body: 'Every part of the VMS is one click away here. Each page has its own help: open a page and click Help to learn that page. You can leave at any time with End tour or the Esc key.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Job statistics"]', title: 'Job statistics',
    body: 'Your jobs, how many are active or closed, and how many candidates were submitted, with the change for the selected period. Click "Candidate Submitted" to jump to the candidates.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Candidate pipeline"]', title: 'Candidate pipeline',
    body: 'How many candidates are still in process, placed (Selected, Offer Accepted or Joined) or dropped.' },
  { page: 'dashboard', section: 'Dashboard', target: '[data-tour="company-card"]', title: 'DM&I Family',
    body: 'How many people follow DM&I Technologies on LinkedIn, read automatically from the LinkedIn page every few hours, with the growth since the last change. Click the number or “View on LinkedIn” to open the page, or the website link.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Period for submissions"]', title: 'Choose the period',
    body: 'Switch between This Year, This Month and This Week. The statistics, TAS ranking and revenue all follow this choice.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Top active jobs"]', title: 'Top 5 active jobs',
    body: 'The open positions with the most submissions. Click a job to read its JD, or View All to open the Jobs page.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="TAS performance"]', title: 'TAS performance',
    body: 'Talent Acquisition Specialists (TAS) ranked by closures for the selected period. Click a TAS to see their closures, candidates yet to join, drop-outs, and closures for each client.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Revenue"]', title: 'Revenue',
    body: 'Fees earned from candidates who joined in the selected period: 8.33% of annual CTC, or the client’s own Fee % if set. Shows the top clients and warns when a joined candidate has no CTC entered.' },
  { page: 'dashboard', section: 'Dashboard', target: '[aria-label="Submissions by stage"]', title: 'Submissions by stage',
    body: 'How many candidates sit at each stage of the hiring process for the selected period.' },

  { page: 'jobs', section: 'Jobs', target: '[data-tour="add-job"]', title: 'Add a job requirement',
    body: 'Create a new position. Upload the client’s JD (PDF, Word, or a flyer image) and the form fills itself in. Then choose the client, the TAS who owns it, experience and budget.' },
  { page: 'jobs', section: 'Jobs', target: '.jobs-search-row', title: 'Find a job',
    body: 'Search by title, job ID, client, location or description. Tick "Show deactivated" to bring back jobs you have hidden.' },
  { page: 'jobs', section: 'Jobs', target: 'main .jobs-table', title: 'Manage each job',
    body: 'Edit a job’s details, change its status, pick its TAS, use Manage to choose which partners may submit candidates, open the JD, and Deactivate or Activate it.' },

  { page: 'candidates', section: 'Candidates', target: '[data-tour="submit-candidate"]', title: 'Submit a candidate',
    body: 'Add a candidate to a job. Upload their resume and the details are filled in for you (marked "from resume" so you can check them).' },
  { page: 'candidates', section: 'Candidates', target: '.cd-tiles', title: 'Pipeline at a glance',
    body: 'Counts for each stage. Click a tile to show only those candidates.' },
  { page: 'candidates', section: 'Candidates', target: '.cd-filters', title: 'Filter candidates',
    body: 'Narrow the list by job, client, partner or status, or search by name.' },
  { page: 'candidates', section: 'Candidates', target: 'main .cd-table', title: 'Work on a candidate',
    body: 'Click View to open a candidate. After sending a profile to the client, use Client feedback: In process while you wait, On hold if the client pauses it, Duplicate if the client already had the profile, and Mark as closure when the client says yes. Only the TAS who owns the job (or the Super Admin) can change a candidate. You can also download the resume, enter the annual CTC offered and see the full history.' },

  { page: 'talent', section: 'TalentVault', target: '.tv-search', title: 'Search the resume bank',
    body: 'TalentVault is DM&I’s own resume database. Search by skills, company or any word inside a resume (separate keywords with commas), and narrow by location, experience, employer and qualification.' },
  { page: 'talent', section: 'TalentVault', target: '.tv-head-actions', title: 'Add resumes',
    body: 'Add resume saves one candidate without submitting them to a job; the form fills itself from the resume. Bulk upload adds up to 25 resumes at once.' },
  { page: 'talent', section: 'TalentVault', target: '.tv-pager-row', title: 'Results',
    body: 'Show 20, 40 or 80 profiles a page. Each card shows experience, location, education and key skills, with matches highlighted. View phone number reveals the number; CV opens the resume.' },

  { page: 'vendors', section: 'Vendors', target: '[data-tour="add-vendor"]', title: 'Channel partners',
    body: 'Register the staffing partners who send you candidates, with their contract type and start date (and end date for a fixed term). New partners apply through the Empanelment form link next to this button, which is also on the Partner sign-in tab. Give them a login on the Users page so they can submit.' },
  { page: 'vendors', section: 'Vendors', target: 'main .jobs-table', title: 'Partner list',
    body: 'The Contract column warns when a partner’s contract is ending or has expired. Edit updates the partner and its contract, Requirements assigns jobs, Candidates shows what they submitted, and Deactivate pauses a partner (their login stops working).' },

  { page: 'clients', section: 'Clients', target: '[data-tour="add-client"]', title: 'Add a client',
    body: 'Upload the signed client agreement first: the company name, address, GSTIN, contract dates, fee %, payment terms and contacts are read from it and filled in for you (marked in blue, so check them). The contract start date is required; a fixed-term contract also needs an end date. Add the SPOC, Finance and Manager contacts so billing knows whom to reach.' },
  { page: 'clients', section: 'Clients', target: 'main .jobs-table', title: 'Clients',
    body: 'Each client with its contract (warning when it is ending within 30 days or has expired), the signed agreement, contacts (SPOC, Finance, Managers) and positions. View JDs shows their positions, Edit Client updates the contract, fee % and billing details or replaces the agreement.' },

  { page: 'users', section: 'Users', target: '[data-tour="add-user"]', title: 'Add logins',
    body: 'Create logins for Talent Acquisition Specialists (TAS), partners and clients. Choose the role (and company for partners and clients); the temporary password is shown once, so copy it.' },
  { page: 'users', section: 'Users', target: 'main .us-table', title: 'Manage users',
    body: 'View profile shows a person’s details and last sign-in, lets you edit their name and designation, and deactivate their login.' },

  { page: 'feedback', section: 'Feedback', target: '.fbp-card', title: 'Feedback from everyone',
    body: 'Bug reports and ideas sent with the Feedback button. Set each one to In progress, Done or Won’t fix, reply to the sender, and download the list to Excel.' },

  { page: 'reports', section: 'Reports', target: '.rp-tabs', title: 'Reports',
    body: 'Six reports: submissions, closures, positions, and partner, TAS and client performance.' },
  { page: 'reports', section: 'Reports', target: '.rp-filters', title: 'Filter a report',
    body: 'Pick a period, a client or search. Up to 100 rows show per page, with page controls below the table.' },
  { page: 'reports', section: 'Reports', target: '.rp-download', title: 'Download Excel',
    body: 'Downloads every row that matches your filters (all pages), ready to sort, filter and share.' },

  { page: 'billing', section: 'Billing', target: '[data-tour="billing-tiles"]', title: 'What is left to bill',
    body: 'Every candidate who has joined, split into To bill, Invoiced (awaiting payment) and Paid, with the amounts. Click a box to show only those candidates.' },
  { page: 'billing', section: 'Billing', target: '[data-tour="billing-filters"]', title: 'Find a candidate or client',
    body: 'Search by candidate, client, job, invoice number or TAS, or pick one client.' },
  { page: 'billing', section: 'Billing', target: '[data-tour="billing-list"]', title: 'Bill and get paid',
    body: 'Each card shows the joining date, CTC, fee % and amount. Mark invoiced (with the invoice number), then Mark paid when the money arrives; overdue invoices are flagged using the client’s payment terms. The client’s Finance, SPOC and Manager contacts are on the right, with one-click e-mail and call.' },

  { page: 'profile', section: 'Your profile', target: '.pf-hero', title: 'Your profile',
    body: 'Your name, role and company as others see them.' },
  { page: 'profile', section: 'Your profile', target: 'form[aria-label="Your details"]', title: 'Your details',
    body: 'Update your name, designation and phone, then click Save. Your email and role can only be changed by an administrator.' },
  { page: 'profile', section: 'Your profile', target: '[aria-label="Account"]', title: 'Account',
    body: 'When your login was created and when you last signed in.' },
  { page: 'profile', section: 'Your profile', target: 'form[aria-label="Change password"]', title: 'Change password',
    body: 'Enter your current password and a new one of at least 12 characters.' },
]

/** The help tour for one page, ending with a pointer to the Help button. */
export function tourFor(page: string): TourStep[] {
  const steps = TOUR_STEPS.filter((step) => step.page === page)
  if (steps.length === 0) return []
  const section = steps[0].section
  const extra: TourStep[] =
    page === 'dashboard'
      ? [{ page, section, target: 'button.sidebar-identity', title: 'Your profile',
           body: 'Your name, designation and phone, and where you change your password.' }]
      : []
  return [
    ...steps,
    ...extra,
    { page: page as TourPage, section, target: '[data-tour="help"]', title: 'Help on every page',
      body: `That’s the ${section} page. Every page has its own help: open any page and click Help to learn it.` },
  ]
}
