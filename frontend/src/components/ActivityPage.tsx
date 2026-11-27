import { useEffect, useState } from 'react'
import { SkeletonTable, Spinner } from './Loading'
import { downloadBackup, getActivity, type ActivityPage as ActivityData } from '../api/client'
import { formatDateTime } from '../dashboardStats'
import { showBlob } from '../showBlob'

const ACTIONS: Record<string, string> = {
  'candidate.status': 'Status change',
  'candidate.client_decision': 'Client decision',
  'candidate.submit': 'Candidate submitted',
  'candidate.apply': 'Applied via public link',
  'candidate.offer': 'Offered CTC',
  'candidate.joining': 'Joining dates',
  'candidate.delete': 'Candidate data deleted',
  'interview.schedule': 'Interview scheduled',
  'interview.cancel': 'Interview cancelled',
  'job.create': 'Job created',
  'job.update': 'Job edited',
  'client.update': 'Client edited',
  'partner.update': 'Partner edited',
  'billing.update': 'Billing',
  'user.create': 'User created',
  'user.status': 'User activated / deactivated',
  'user.profile': 'User profile edited',
  'user.password_reset': 'Password reset by admin',
  'login.locked': 'Sign-in locked',
  'backup.download': 'Backup downloaded',
}

// Super Admin: who changed what, and when. Also the full database backup.
export default function ActivityPage({ token }: { token: string }) {
  const [draft, setDraft] = useState('')
  const [q, setQ] = useState('')
  const [action, setAction] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ActivityData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [backingUp, setBackingUp] = useState(false)

  useEffect(() => {
    let active = true
    getActivity(token, { q, action, page })
      .then((result) => { if (active) { setData(result); setError(null) } })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load the activity log.') })
    return () => { active = false }
  }, [token, q, action, page])

  async function backup() {
    setBackingUp(true)
    setError(null)
    try {
      showBlob(await downloadBackup(token), `vms-backup-${new Date().toISOString().slice(0, 10)}.xlsx`, null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create the backup.')
    } finally {
      setBackingUp(false)
    }
  }

  return (
    <>
      <header className="page-header" id="activity">
        <h1>Activity log</h1>
        <p>Who changed what, and when: status moves, job edits, user changes, invoices and more.</p>
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      <section className="welcome-card jobs-card cd-card">
        <div className="jobs-heading">
          <div>
            <h2>Recent activity</h2>
            <p>Newest first. Entries are kept permanently.</p>
          </div>
          <div className="jobs-actions">
            <button type="button" onClick={() => void backup()} disabled={backingUp} title="Every table as an Excel file (uploaded CVs and documents are not included)">
              {backingUp ? <><Spinner />Preparing backup…</> : 'Download backup (Excel)'}
            </button>
          </div>
        </div>
        <form className="cd-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setQ(draft) }}>
          <input type="search" className="jobs-search-input" placeholder="Search a name, job, email or invoice…" aria-label="Search activity"
            value={draft} onChange={(event) => setDraft(event.target.value)} />
          <select aria-label="Type of change" value={action} onChange={(event) => { setPage(1); setAction(event.target.value) }}>
            <option value="">All changes</option>
            {Object.entries(ACTIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button type="submit">Search</button>
        </form>
        {data === null ? (
          <SkeletonTable rows={8} columns={4} label="Loading activity…" />
        ) : data.items.length === 0 ? (
          <div className="cd-empty"><strong>No activity found.</strong></div>
        ) : (
          <div className="jobs-table-wrapper">
            <table className="jobs-table">
              <thead><tr><th>When</th><th>Who</th><th>Change</th><th>Details</th></tr></thead>
              <tbody>
                {data.items.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDateTime(entry.created_at)}</td>
                    <td>{entry.user_email ?? '—'}</td>
                    <td>{ACTIONS[entry.action] ?? entry.action}</td>
                    <td>{entry.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (page > 1 || data.has_more) && (
          <nav className="cd-pager" aria-label="Activity pages">
            <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
            <span>Page {page}</span>
            <button type="button" disabled={!data.has_more} onClick={() => setPage(page + 1)}>Older ›</button>
          </nav>
        )}
      </section>
    </>
  )
}
