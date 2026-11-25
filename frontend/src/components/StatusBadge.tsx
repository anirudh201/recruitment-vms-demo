export default function StatusBadge({ status }: { status: string | null | undefined }) {
  const normalized = (status || 'unknown').trim().toLowerCase()
  const statusClass = ['open', 'draft', 'closed', 'active', 'inactive'].includes(normalized)
    ? normalized
    : 'unknown'
  const label = normalized === 'unknown'
    ? 'Unknown'
    : normalized.charAt(0).toUpperCase() + normalized.slice(1)

  return (
    <span className={`job-status job-status-${statusClass}`}>
      <span className="job-status-dot" aria-hidden="true" />
      {label}
    </span>
  )
}
