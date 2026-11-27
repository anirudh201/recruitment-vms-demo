import { useEffect, useState } from 'react'
import { getCompanyLinks, refreshLinkedInFollowers, updateLinkedInFollowers, type CompanyLinks } from '../api/client'
import logo from '../assets/dmi-logo.webp'
import { formatDate } from './contractUtils'
import { Skeleton, Spinner } from './Loading'

// Dashboard card "DM&I Family": how many people follow DM&I Technologies on LinkedIn, read
// automatically from the public LinkedIn page (checked every few hours), plus the website.

const short = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

function ago(value: string | null): string {
  if (!value) return ''
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000))
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  return formatDate(value)
}

export default function CompanyCard({ token }: { token: string }) {
  const [data, setData] = useState<CompanyLinks | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let timer = 0
    getCompanyLinks(token)
      .then((result) => {
        if (!active) return
        setData(result)
        // the server checks LinkedIn in the background when the count is a few hours old: pick up the new count
        timer = window.setTimeout(() => {
          getCompanyLinks(token).then((fresh) => { if (active) setData(fresh) }).catch(() => undefined)
        }, 12000)
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false; window.clearTimeout(timer) }
  }, [token])

  async function refresh() {
    setRefreshing(true)
    setNotice(null)
    try {
      const result = await refreshLinkedInFollowers(token)
      setData(result)
      if (!result.refreshed) setNotice('LinkedIn did not share the count just now. The last count is kept; try again later or enter it by hand.')
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'LinkedIn could not be checked.')
    } finally {
      setRefreshing(false)
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const followers = Number(value.replace(/[,\s]/g, ''))
    if (!Number.isInteger(followers) || followers < 0) return setError('Enter the follower count as a whole number.')
    setSaving(true)
    setError(null)
    try {
      setData(await updateLinkedInFollowers(token, followers))
      setEditing(false)
      setNotice(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The count could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  if (failed) return null
  const growth = data && data.followers !== null && data.previous_followers !== null ? data.followers - data.previous_followers : null

  return (
    <section className="vx-card co-card" aria-label="DM&I Family on LinkedIn" data-tour="company-card">
      <div className="co-head">
        <img src={logo} alt="" className="co-logo" width={44} height={48} />
        <div>
          <h2>DM&amp;I Family</h2>
          <span className="co-sub">on LinkedIn</span>
        </div>
      </div>

      {!data ? (
        <div aria-busy="true"><Skeleton width={110} height={34} /><Skeleton width="70%" height={12} /></div>
      ) : editing ? (
        <form className="co-edit" onSubmit={save}>
          <label htmlFor="co-followers">LinkedIn followers now</label>
          <input id="co-followers" inputMode="numeric" autoFocus value={value} onChange={(event) => setValue(event.target.value)} placeholder="e.g. 565" />
          {error && <p className="error-message" role="alert">{error}</p>}
          <span className="co-edit-actions">
            <button type="submit" disabled={saving || !value.trim()}>{saving ? <><Spinner />Saving…</> : 'Save'}</button>
            <button type="button" className="co-secondary" disabled={saving} onClick={() => { setEditing(false); setError(null) }}>Cancel</button>
          </span>
        </form>
      ) : (
        <>
          <a className="co-followers" href={data.linkedin_url} target="_blank" rel="noopener noreferrer" title="Open DM&I Technologies on LinkedIn">
            <strong>{data.followers === null ? '—' : data.followers.toLocaleString('en-IN')}</strong>
            <span>followers</span>
            {growth !== null && growth !== 0 && (
              <em className={growth > 0 ? 'co-up' : 'co-down'}>{growth > 0 ? '↑' : '↓'} {Math.abs(growth).toLocaleString('en-IN')}</em>
            )}
          </a>
          <p className="co-meta">
            {refreshing ? <><Spinner />Checking LinkedIn…</>
              : data.followers === null ? (notice || data.checked_at ? 'No count yet. Use “Enter by hand” below.' : 'Reading the count from LinkedIn…')
              : data.source === 'linkedin' ? <>Read from LinkedIn {ago(data.read_from_linkedin_at)}{growth ? <> · {growth > 0 ? 'up' : 'down'} since {formatDate(data.previous_updated_at)}</> : null}</>
              : <>Entered by hand {formatDate(data.followers_updated_at)}</>}
          </p>
          {notice && <p className="co-notice" role="status">{notice}</p>}
          {data.can_update && (
            <span className="co-admin">
              <button type="button" onClick={() => void refresh()} disabled={refreshing}>Refresh from LinkedIn</button>
              <button type="button" className="co-link" onClick={() => { setValue(data.followers === null ? '' : String(data.followers)); setEditing(true) }}>Enter by hand</button>
            </span>
          )}
        </>
      )}

      {data && (
        <div className="co-links">
          <a className="co-primary" href={data.linkedin_url} target="_blank" rel="noopener noreferrer">View on LinkedIn ↗</a>
          <a href={data.website_url} target="_blank" rel="noopener noreferrer">{short(data.website_url)} ↗</a>
        </div>
      )}
    </section>
  )
}
