import { useCallback, useEffect, useMemo, useState } from 'react'
import { getBilling, updateBilling, type BillingItem, type BillingSummary, type InvoiceStatus } from '../api/client'
import { CONTACT_TYPE_LABELS, formatDate } from './contractUtils'
import { SkeletonCards, Skeleton, Spinner } from './Loading'
import { openInvoice } from '../invoice'

// Billing (Super Admin): every candidate who has joined, the amount to invoice, the invoice
// status (To bill -> Invoiced -> Paid) and the client's people to contact for it.

const STATUS_LABEL: Record<InvoiceStatus, string> = { TO_BILL: 'To bill', INVOICED: 'Invoiced', PAID: 'Paid' }
const rupees = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`
const today = () => new Date().toISOString().slice(0, 10)

/** "Within 30 days of invoice" -> due date after the invoice date. */
function dueInfo(item: BillingItem): { label: string; overdue: boolean } | null {
  if (item.invoice_status !== 'INVOICED' || !item.invoice_date) return null
  const days = Number(/(\d{1,3})\s*days?/i.exec(item.payment_terms || '')?.[1] ?? 0)
  if (!days) return null
  const [y, m, d] = item.invoice_date.split('-').map(Number)
  const due = new Date(y, m - 1, d + days)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const left = Math.round((due.getTime() - now.getTime()) / 86400000)
  const date = due.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  if (left < 0) return { label: `Overdue by ${-left} day${left === -1 ? '' : 's'} (due ${date})`, overdue: true }
  return { label: `Payment due ${date}`, overdue: false }
}

function InvoiceEditor({ token, item, issuer, onSaved }: { token: string; item: BillingItem; issuer?: BillingSummary['issuer']; onSaved: (item: BillingItem) => void }) {
  const [open, setOpen] = useState<null | 'invoice' | 'paid' | 'note'>(null)
  const [number, setNumber] = useState(item.invoice_number ?? '')
  const [invoiceDate, setInvoiceDate] = useState(item.invoice_date ?? today())
  const [paymentDate, setPaymentDate] = useState(item.payment_date ?? today())
  const [note, setNote] = useState(item.billing_note ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(input: Parameters<typeof updateBilling>[2]) {
    setSaving(true)
    setError(null)
    try {
      const saved = await updateBilling(token, item.submission_id, input)
      onSaved(saved)
      setOpen(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The change could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bl-actions">
      {open === null && (
        <div className="bl-buttons">
          {item.invoice_status === 'TO_BILL' && <button type="button" onClick={() => setOpen('invoice')}>Mark invoiced</button>}
          {item.invoice_status === 'INVOICED' && <button type="button" onClick={() => setOpen('paid')}>Mark paid</button>}
          {item.invoice_status !== 'TO_BILL' && <button type="button" className="bl-secondary" onClick={() => setOpen('invoice')}>Edit invoice</button>}
          <button type="button" className="bl-secondary" onClick={() => setOpen('note')}>{item.billing_note ? 'Edit note' : 'Add note'}</button>
          {issuer && (
            <button type="button" className="bl-secondary" title={item.invoice_number ? 'Open the GST invoice to print or save as PDF' : 'A draft: mark it invoiced to add the invoice number'}
              onClick={() => { if (!openInvoice(item, issuer)) setError('Allow pop-ups for this site to open the invoice.') }}>
              {item.invoice_number ? 'Download invoice' : 'Preview invoice'}
            </button>
          )}
          {item.invoice_status === 'PAID' && (
            <button type="button" className="bl-secondary" disabled={saving} onClick={() => void send({ invoice_status: 'INVOICED', payment_date: null })}>
              {saving ? <><Spinner />Saving…</> : 'Undo paid'}
            </button>
          )}
        </div>
      )}
      {open === 'invoice' && (
        <form className="bl-inline" onSubmit={(event) => { event.preventDefault(); void send({ invoice_status: item.invoice_status === 'PAID' ? 'PAID' : 'INVOICED', invoice_number: number, invoice_date: invoiceDate }) }}>
          <label><span>Invoice number *</span><input required maxLength={60} value={number} onChange={(event) => setNumber(event.target.value)} placeholder="e.g. DMI/26-27/014" /></label>
          <label><span>Invoice date *</span><input required type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} /></label>
          <span className="bl-buttons">
            <button type="submit" disabled={saving || !number.trim()}>{saving ? <><Spinner />Saving…</> : 'Save'}</button>
            <button type="button" className="bl-secondary" onClick={() => setOpen(null)} disabled={saving}>Cancel</button>
          </span>
        </form>
      )}
      {open === 'paid' && (
        <form className="bl-inline" onSubmit={(event) => { event.preventDefault(); void send({ invoice_status: 'PAID', payment_date: paymentDate }) }}>
          <label><span>Payment received on *</span><input required type="date" min={item.invoice_date ?? undefined} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></label>
          <span className="bl-buttons">
            <button type="submit" disabled={saving}>{saving ? <><Spinner />Saving…</> : 'Mark paid'}</button>
            <button type="button" className="bl-secondary" onClick={() => setOpen(null)} disabled={saving}>Cancel</button>
          </span>
        </form>
      )}
      {open === 'note' && (
        <form className="bl-inline" onSubmit={(event) => { event.preventDefault(); void send({ billing_note: note }) }}>
          <label className="bl-note-field"><span>Note</span><textarea rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. PO number, who confirmed, follow-up date" /></label>
          <span className="bl-buttons">
            <button type="submit" disabled={saving}>{saving ? <><Spinner />Saving…</> : 'Save note'}</button>
            <button type="button" className="bl-secondary" onClick={() => setOpen(null)} disabled={saving}>Cancel</button>
          </span>
        </form>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
    </div>
  )
}

export default function BillingPage({ token }: { token: string }) {
  const [data, setData] = useState<BillingSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string | null>(null)
  const [status, setStatus] = useState<InvoiceStatus | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [client, setClient] = useState('ALL')

  const load = useCallback(async () => {
    setLoading(true)
    setFailed(null)
    try {
      setData(await getBilling(token))
    } catch (err) {
      setFailed(err instanceof Error ? err.message : 'Billing could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    let active = true
    getBilling(token)
      .then((result) => { if (active) setData(result) })
      .catch((err) => { if (active) setFailed(err instanceof Error ? err.message : 'Billing could not be loaded.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token])

  const replace = (saved: BillingItem) =>
    setData((current) => {
      if (!current) return current
      const items = current.items.map((item) => (item.submission_id === saved.submission_id ? saved : item))
      const totals = { TO_BILL: { count: 0, amount: 0 }, INVOICED: { count: 0, amount: 0 }, PAID: { count: 0, amount: 0 } }
      items.forEach((item) => { totals[item.invoice_status].count += 1; totals[item.invoice_status].amount += item.amount })
      return { ...current, items, totals }
    })

  const clients = useMemo(() => [...new Set((data?.items ?? []).map((item) => item.client_name))].sort(), [data])
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase()
    return (data?.items ?? []).filter((item) =>
      (status === 'ALL' || item.invoice_status === status) &&
      (client === 'ALL' || item.client_name === client) &&
      (!words || [item.candidate_name, item.client_name, item.job_title, item.invoice_number ?? '', item.tas_name ?? '']
        .join(' ').toLowerCase().includes(words)))
  }, [data, status, client, search])

  const tiles: Array<{ key: InvoiceStatus | 'ALL'; label: string; count: number; amount: number }> = data
    ? [
        { key: 'ALL', label: 'All joined', count: data.items.length, amount: data.items.reduce((sum, item) => sum + item.amount, 0) },
        { key: 'TO_BILL', label: 'To bill', ...data.totals.TO_BILL },
        { key: 'INVOICED', label: 'Invoiced, awaiting payment', ...data.totals.INVOICED },
        { key: 'PAID', label: 'Paid', ...data.totals.PAID },
      ]
    : []

  return (
    <section className="welcome-card cd-card bl-card" aria-label="Billing">
      <div className="jobs-heading">
        <div>
          <h2>Joined candidates</h2>
          <p>What to invoice for each joined candidate, and whom to contact at the client.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}>{loading ? <><Spinner />Refreshing…</> : 'Refresh'}</button>
      </div>

      {failed && <p className="error-message" role="alert">{failed}</p>}

      <div className="cd-tiles bl-tiles" data-tour="billing-tiles">
        {data
          ? tiles.map((tile) => (
              <button type="button" key={tile.key} className={`cd-tile bl-tile-${tile.key.toLowerCase()} ${status === tile.key ? 'active' : ''}`}
                aria-pressed={status === tile.key} onClick={() => setStatus(tile.key)}>
                <span>{tile.label}</span>
                <strong>{tile.count}</strong>
                <small>{rupees(tile.amount)}</small>
              </button>
            ))
          : Array.from({ length: 4 }, (_, i) => <div className="cd-tile" key={i}><Skeleton width="60%" height={12} /><Skeleton width={40} height={22} /></div>)}
      </div>

      <div className="bl-filters" data-tour="billing-filters">
        <input type="search" aria-label="Search billing" placeholder="Search candidate, client, job, invoice number or TAS…" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select aria-label="Client" value={client} onChange={(event) => setClient(event.target.value)}>
          <option value="ALL">All clients</option>
          {clients.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>

      {loading && !data ? (
        <SkeletonCards count={3} label="Loading billing…" />
      ) : shown.length === 0 ? (
        <p className="cd-muted">{data?.items.length ? 'No candidates match these filters.' : 'No candidate has joined yet. When a candidate is moved to Joined, they appear here to be billed.'}</p>
      ) : (
        <ul className="bl-list" data-tour="billing-list">
          {shown.map((item) => {
            const due = dueInfo(item)
            const finance = item.contacts.filter((contact) => contact.contact_type === 'FINANCE')
            return (
              <li key={item.submission_id} className={`bl-item bl-${item.invoice_status.toLowerCase()}`}>
                <div className="bl-main">
                  <div className="bl-head">
                    <div>
                      <strong className="bl-name">{item.candidate_name}</strong>
                      <span className="bl-sub">{item.job_title} · {item.client_name}</span>
                    </div>
                    <span className={`bl-status bl-status-${item.invoice_status.toLowerCase()}`}>{STATUS_LABEL[item.invoice_status]}</span>
                  </div>
                  <dl className="bl-facts">
                    <div><dt>Joined</dt><dd>{formatDate(item.joining_date ?? item.joined_at)}</dd></div>
                    {item.replacement_ends && (
                      <div><dt>Replacement window</dt><dd className={item.replacement_ends >= today() ? 'bl-warn' : undefined}>
                        {item.replacement_ends >= today() ? 'Ends' : 'Ended'} {formatDate(item.replacement_ends)}
                      </dd></div>
                    )}
                    <div><dt>Annual CTC</dt><dd>{item.ctc ? rupees(item.ctc) : <span className="bl-warn">Not entered</span>}{item.ctc_source === 'job' && <small> (job budget)</small>}</dd></div>
                    <div><dt>Fee</dt><dd>{item.fee_percent}%</dd></div>
                    <div><dt>Amount to bill</dt><dd className="bl-amount">{rupees(item.amount)}</dd></div>
                    <div><dt>TAS</dt><dd>{item.tas_name || '—'}</dd></div>
                    <div><dt>Submitted via</dt><dd>{item.partner_name || 'DM&I team'}</dd></div>
                    {item.payment_terms && <div><dt>Payment terms</dt><dd>{item.payment_terms}</dd></div>}
                    {item.gstin && <div><dt>Client GSTIN</dt><dd>{item.gstin}</dd></div>}
                    {item.invoice_number && <div><dt>Invoice</dt><dd>{item.invoice_number}{item.invoice_date ? ` · ${formatDate(item.invoice_date)}` : ''}</dd></div>}
                    {item.payment_date && <div><dt>Paid on</dt><dd>{formatDate(item.payment_date)}</dd></div>}
                  </dl>
                  {due && <p className={`bl-due ${due.overdue ? 'bl-overdue' : ''}`}>{due.label}</p>}
                  {item.billing_note && <p className="bl-note">Note: {item.billing_note}</p>}
                  <InvoiceEditor key={`${item.submission_id}-${item.invoice_status}-${item.invoice_number}`} token={token} item={item} issuer={data?.issuer} onSaved={replace} />
                </div>
                <aside className="bl-contacts" aria-label={`Contacts at ${item.client_name}`}>
                  <h4>Contacts at {item.client_name}</h4>
                  {finance.length === 0 && item.client_id !== null && <p className="bl-warn">No finance contact yet: add one on the Clients page.</p>}
                  {item.contacts.length === 0 ? (
                    <p className="cd-muted">No contacts saved for this client.</p>
                  ) : (
                    <ul>
                      {item.contacts.map((contact, index) => (
                        <li key={index}>
                          <span className={`bl-role bl-role-${contact.contact_type.toLowerCase()}`}>{CONTACT_TYPE_LABELS[contact.contact_type]}</span>
                          <strong>{contact.name}{contact.is_primary ? ' (primary)' : ''}</strong>
                          {contact.designation && <small>{contact.designation}</small>}
                          {contact.email && <a href={`mailto:${contact.email}?subject=${encodeURIComponent(`Invoice: ${item.candidate_name} (${item.job_title})`)}`}>{contact.email}</a>}
                          {contact.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
