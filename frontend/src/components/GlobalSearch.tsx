import { useMemo, useState } from 'react'
import type { CandidateSubmission, Client, Job } from '../api/client'

type Hit =
  | { kind: 'job'; id: string; label: string; sub: string; job: Job }
  | { kind: 'client'; id: string; label: string; sub: string; client: Client }
  | { kind: 'candidate'; id: string; label: string; sub: string; name: string }

const KIND_LABEL = { job: 'Job', client: 'Client', candidate: 'Candidate' }

// Top-bar search over what the app has already loaded: jobs, clients and candidates in the pipeline.
export default function GlobalSearch({ jobs, clients, submissions, onJob, onClient, onCandidate }: {
  jobs: Job[]
  clients: Client[]
  submissions: CandidateSubmission[]
  onJob: (job: Job) => void
  onClient: (client: Client) => void
  onCandidate: (name: string) => void
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const hits = useMemo<Hit[]>(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return []
    const has = (...values: Array<string | null | undefined>) => values.some((value) => (value ?? '').toLowerCase().includes(q))
    const people = new Map<number, CandidateSubmission[]>()
    for (const item of submissions) {
      if (has(item.candidate_name, item.candidate_email, item.phone)) people.set(item.candidate_id, [...(people.get(item.candidate_id) ?? []), item])
    }
    return [
      ...[...people.values()].slice(0, 6).map((items): Hit => ({
        kind: 'candidate', id: `c${items[0].candidate_id}`, label: items[0].candidate_name, name: items[0].candidate_name,
        sub: items.map((item) => item.job_title).join(', '),
      })),
      ...jobs.filter((job) => has(job.title, job.client_name, job.location, String(job.id))).slice(0, 6).map((job): Hit => ({
        kind: 'job', id: `j${job.id}`, label: job.title, sub: [job.client_name, job.location, job.status].filter(Boolean).join(' · '), job,
      })),
      ...clients.filter((client) => has(client.company_name)).slice(0, 4).map((client): Hit => ({
        kind: 'client', id: `k${client.id}`, label: client.company_name, sub: client.is_active ? 'Client' : 'Client (deactivated)', client,
      })),
    ]
  }, [query, jobs, clients, submissions])

  function choose(hit: Hit) {
    setOpen(false)
    setQuery('')
    if (hit.kind === 'job') onJob(hit.job)
    else if (hit.kind === 'client') onClient(hit.client)
    else onCandidate(hit.name)
  }

  return (
    <div className="global-search" role="search">
      <input
        type="search"
        placeholder="Search candidates, jobs, clients…"
        aria-label="Search everything"
        aria-expanded={open && hits.length > 0}
        aria-controls="global-search-results"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)) }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
          if (event.key === 'Enter' && hits[active]) choose(hits[active])
          if (event.key === 'Escape') setOpen(false)
        }}
      />
      {open && query.trim().length >= 2 && (
        <ul id="global-search-results" className="global-search-results" role="listbox">
          {hits.length === 0 ? <li className="global-search-empty">No matches.</li> : hits.map((hit, index) => (
            <li key={hit.id} role="option" aria-selected={index === active}>
              <button type="button" className={index === active ? 'active' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(hit)}>
                <span className="global-search-kind">{KIND_LABEL[hit.kind]}</span>
                <strong>{hit.label}</strong>
                {hit.sub && <small>{hit.sub}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
