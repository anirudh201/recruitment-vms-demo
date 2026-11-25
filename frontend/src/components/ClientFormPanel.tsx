import { useState } from 'react'
import {
  createClient,
  readClientAgreement,
  updateClient,
  uploadClientAgreement,
  type AgreementDetails,
  type Client,
  type ContactType,
  type ContractType,
  type CreateClientContactInput,
} from '../api/client'
import { ContractFields } from './contracts'
import { CONTACT_TYPE_LABELS, CONTACT_TYPE_OPTIONS, contractError } from './contractUtils'
import { Spinner } from './Loading'

// Add / edit a client: the signed agreement (required), contract dates, billing details and
// the people to reach (SPOC, Finance, Managers). Choosing the agreement fills in whatever
// details can be read from it; those fields are marked "from agreement" so they get checked.

type Row = { contact_type: ContactType; name: string; designation: string; email: string; phone: string; is_primary: boolean }
const emptyRow = (contact_type: ContactType, is_primary = false): Row =>
  ({ contact_type, name: '', designation: '', email: '', phone: '', is_primary })

type Props = {
  token: string
  client: Client | null          // null = add a new client
  onSaved: (message: string) => void | Promise<void>
  onCancel: () => void
}

export default function ClientFormPanel({ token, client, onSaved, onCancel }: Props) {
  const editing = client !== null
  const [form, setForm] = useState({
    company_name: client?.company_name ?? '',
    address: client?.address ?? '',
    notes: client?.notes ?? '',
    fee_percent: client?.fee_percent != null ? String(client.fee_percent) : '',
    gstin: client?.gstin ?? '',
    pan_number: client?.pan_number ?? '',
    payment_terms: client?.payment_terms ?? '',
    replacement_period: client?.replacement_period ?? '',
    is_active: client?.is_active ?? true,
  })
  const [contract, setContract] = useState<{ type: ContractType | ''; start: string; end: string }>({
    type: client?.contract_type ?? '',
    start: client?.contract_start ?? '',
    end: client?.contract_end ?? '',
  })
  const [contacts, setContacts] = useState<Row[]>([emptyRow('SPOC', true), emptyRow('FINANCE'), emptyRow('MANAGER')])
  const [agreement, setAgreement] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState<string | null>(null)
  const [filled, setFilled] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const mark = (field: string) => (filled.has(field) ? 'from-agreement' : undefined)
  const set = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [field]: value }))
    setFilled((current) => { const next = new Set(current); next.delete(field); return next })
  }

  function applyDetails(details: AgreementDetails) {
    const found = new Set<string>()
    const nextForm = { ...form }
    const take = (field: keyof typeof form, value: string | number | null | undefined) => {
      if (value === null || value === undefined || value === '') return
      if (String(nextForm[field] ?? '').trim()) return            // never overwrite what was typed
      ;(nextForm as Record<string, unknown>)[field] = String(value)
      found.add(field)
    }
    take('company_name', details.company_name)
    take('address', details.address)
    take('fee_percent', details.fee_percent)
    take('gstin', details.gstin)
    take('pan_number', details.pan_number)
    take('payment_terms', details.payment_terms)
    take('replacement_period', details.replacement_period)

    const nextContract = { ...contract }
    if (!nextContract.start && details.contract_start) { nextContract.start = details.contract_start; found.add('contract_start') }
    if (!nextContract.type && details.contract_type) { nextContract.type = details.contract_type; found.add('contract_type') }
    if (!nextContract.end && details.contract_end) { nextContract.end = details.contract_end; found.add('contract_end') }

    const nextContacts = [...contacts]
    if (!editing) {
      const known = new Set(contacts.map((row) => row.email.trim().toLowerCase()).filter(Boolean))
      for (const contact of details.contacts ?? []) {
        if (contact.email && known.has(contact.email.toLowerCase())) continue
        // fill the first empty row of the same kind, else add a row
        const slot = nextContacts.findIndex((row) => row.contact_type === contact.contact_type && !row.name && !row.email && !row.phone)
        const row = { ...emptyRow(contact.contact_type), name: contact.name || '', designation: contact.designation || '', email: contact.email || '', phone: contact.phone || '' }
        if (slot >= 0) nextContacts[slot] = { ...row, is_primary: nextContacts[slot].is_primary }
        else nextContacts.push(row)
        found.add('contacts')
      }
    }

    setForm(nextForm)
    setContract(nextContract)
    setContacts(nextContacts)
    setFilled(found)
    const count = found.size
    setReadNote(count > 0
      ? `Filled ${count} detail${count === 1 ? '' : 's'} from the agreement (marked in blue). Please check them before saving.`
      : 'The agreement was attached, but no details could be read from it automatically. Please fill in the form.')
  }

  async function chooseAgreement(file: File | null) {
    setAgreement(file)
    setReadNote(null)
    setError(null)
    if (!file) return
    setReading(true)
    try {
      const details = await readClientAgreement(token, file)
      if (details.readable) applyDetails(details)
      else setReadNote('This file has no readable text (for example a scanned copy). It will still be attached; please fill in the details by hand.')
    } catch (err) {
      setReadNote(err instanceof Error ? err.message : 'The agreement could not be read.')
      setAgreement(null)
    } finally {
      setReading(false)
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const companyName = form.company_name.trim()
    if (!companyName) return setError('Company name is required.')
    const contractProblem = contractError(contract.type, contract.start, contract.end)
    if (contractProblem) return setError(contractProblem)
    if (!agreement && !client?.agreement_file_name) return setError('Upload the signed client agreement (PDF or Word).')
    const filledRows = contacts.filter((row) => row.name.trim() || row.email.trim() || row.phone.trim() || row.designation.trim())
    if (filledRows.some((row) => !row.name.trim())) return setError('Every contact needs a name (or clear the row).')
    if (filledRows.filter((row) => row.is_primary).length > 1) return setError('Only one contact can be the primary contact.')

    const details = {
      company_name: companyName,
      address: form.address.trim() || null,
      notes: form.notes.trim() || null,
      fee_percent: form.fee_percent.trim() ? Number(form.fee_percent) : null,
      contract_type: contract.type || null,
      contract_start: contract.start || null,
      contract_end: contract.type === 'FIXED_TERM' ? contract.end || null : null,
      gstin: form.gstin.trim() || null,
      pan_number: form.pan_number.trim() || null,
      payment_terms: form.payment_terms.trim() || null,
      replacement_period: form.replacement_period.trim() || null,
    }
    setSaving(true)
    try {
      let saved: Client
      if (editing && client) {
        saved = await updateClient(token, client.id, { ...details, is_active: form.is_active })
      } else {
        const contactInputs: CreateClientContactInput[] = filledRows.map((row) => ({
          contact_type: row.contact_type,
          name: row.name.trim(),
          designation: row.designation.trim() || null,
          email: row.email.trim() || null,
          phone: row.phone.trim() || null,
          is_primary: row.is_primary,
        }))
        saved = await createClient(token, { ...details, contacts: contactInputs })
      }
      if (agreement) {
        try {
          await uploadClientAgreement(token, saved.id, agreement)
        } catch (err) {
          await onSaved(`${companyName} was saved, but the agreement could not be uploaded (${err instanceof Error ? err.message : 'upload failed'}). Use Edit Client to upload it again.`)
          return
        }
      }
      await onSaved(editing ? 'Client updated successfully.' : 'Client created with its agreement and contacts.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the client.')
    } finally {
      setSaving(false)
    }
  }

  const updateRow = (index: number, patch: Partial<Row>) =>
    setContacts((current) => current.map((row, i) => {
      if (i === index) return { ...row, ...patch }
      return patch.is_primary ? { ...row, is_primary: false } : row
    }))

  return (
    <form className="client-form cf-form" onSubmit={save} noValidate>
      <h3>{editing ? 'Edit Client' : 'Add Client'}</h3>

      <fieldset className="contact-fieldset cf-agreement">
        <legend>Client agreement {client?.agreement_file_name ? '' : '*'}</legend>
        {client?.agreement_file_name && !agreement && (
          <p className="cf-current">On file: <strong>{client.agreement_file_name}</strong>. Choose a file below only to replace it.</p>
        )}
        <label htmlFor="client-agreement" className="cf-file">
          <span>{editing ? 'Upload a new agreement (PDF or Word)' : 'Upload the signed agreement (PDF or Word) *'}</span>
          <input
            id="client-agreement"
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={reading || saving}
            onChange={(event) => void chooseAgreement(event.target.files?.[0] ?? null)}
          />
        </label>
        {reading && <p className="ld-note" role="status"><Spinner />Reading the agreement…</p>}
        {readNote && !reading && <p className="cf-note" role="status">{readNote}</p>}
        <small className="vf-hint">The details found in the agreement are filled in for you. Nothing you have already typed is replaced.</small>
      </fieldset>

      <ContractFields
        idPrefix="client"
        type={contract.type}
        start={contract.start}
        end={contract.end}
        highlight={filled}
        onChange={(next) => {
          setContract(next)
          setFilled((current) => { const copy = new Set(current); ['contract_type', 'contract_start', 'contract_end'].forEach((f) => copy.delete(f)); return copy })
        }}
      />

      <div className="cf-grid">
        <label htmlFor="company-name" className="cf-wide">
          <span>Company name *</span>
          <input id="company-name" type="text" maxLength={200} required className={mark('company_name')} value={form.company_name} onChange={set('company_name')} />
        </label>
        <label htmlFor="client-address" className="cf-wide">
          <span>Address</span>
          <textarea id="client-address" rows={2} className={mark('address')} value={form.address} onChange={set('address')} />
        </label>
        <label htmlFor="client-gstin">
          <span>GSTIN</span>
          <input id="client-gstin" maxLength={20} className={`cf-upper ${mark('gstin') ?? ''}`} value={form.gstin} onChange={set('gstin')} placeholder="e.g. 29ABCDE1234F1Z5" />
        </label>
        <label htmlFor="client-pan">
          <span>PAN</span>
          <input id="client-pan" maxLength={10} className={`cf-upper ${mark('pan_number') ?? ''}`} value={form.pan_number} onChange={set('pan_number')} placeholder="e.g. ABCDE1234F" />
        </label>
        <label htmlFor="client-fee">
          <span>Fee % of annual CTC</span>
          <input id="client-fee" type="number" min="0.01" max="100" step="0.01" placeholder="8.33" className={mark('fee_percent')} value={form.fee_percent} onChange={set('fee_percent')} />
        </label>
        <label htmlFor="client-payment-terms">
          <span>Payment terms</span>
          <input id="client-payment-terms" maxLength={300} placeholder="e.g. Within 30 days of invoice" className={mark('payment_terms')} value={form.payment_terms} onChange={set('payment_terms')} />
        </label>
        <label htmlFor="client-replacement">
          <span>Replacement period</span>
          <input id="client-replacement" maxLength={200} placeholder="e.g. 90 days" className={mark('replacement_period')} value={form.replacement_period} onChange={set('replacement_period')} />
        </label>
        <label htmlFor="client-notes" className="cf-wide">
          <span>Notes</span>
          <textarea id="client-notes" rows={2} value={form.notes} onChange={set('notes')} />
        </label>
      </div>
      <small className="vf-hint">Fee: what DM&amp;I charges per hire. Leave empty for the default 8.33% (one month’s salary).</small>

      {editing && (
        <label className="checkbox-label">
          <input type="checkbox" checked={form.is_active} onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))} />
          Active client
        </label>
      )}

      {!editing && (
        <fieldset className="contact-fieldset cf-contacts">
          <legend>People to reach (for submissions and billing)</legend>
          <small className="vf-hint">Add the client’s SPOC, the finance / accounts team who process invoices, and the managers. You can add more later from the client list.</small>
          {contacts.map((row, index) => (
            <div className={`cf-contact ${filled.has('contacts') && row.email ? 'from-agreement-row' : ''}`} key={index}>
              <select aria-label={`Contact ${index + 1} type`} value={row.contact_type} onChange={(event) => updateRow(index, { contact_type: event.target.value as ContactType })}>
                {CONTACT_TYPE_OPTIONS.map((type) => <option key={type} value={type}>{CONTACT_TYPE_LABELS[type]}</option>)}
              </select>
              <input aria-label={`Contact ${index + 1} name`} placeholder="Name" maxLength={200} value={row.name} onChange={(event) => updateRow(index, { name: event.target.value })} />
              <input aria-label={`Contact ${index + 1} designation`} placeholder="Designation" maxLength={200} value={row.designation} onChange={(event) => updateRow(index, { designation: event.target.value })} />
              <input aria-label={`Contact ${index + 1} email`} type="email" placeholder="Email" value={row.email} onChange={(event) => updateRow(index, { email: event.target.value })} />
              <input aria-label={`Contact ${index + 1} phone`} type="tel" placeholder="Phone" maxLength={30} value={row.phone} onChange={(event) => updateRow(index, { phone: event.target.value })} />
              <label className="checkbox-label cf-primary">
                <input type="checkbox" checked={row.is_primary} onChange={(event) => updateRow(index, { is_primary: event.target.checked })} />
                Primary
              </label>
              <button type="button" className="cf-remove" aria-label={`Remove contact ${index + 1}`}
                onClick={() => setContacts((current) => current.filter((_, i) => i !== index))}>✕</button>
            </div>
          ))}
          <button type="button" className="cf-add" onClick={() => setContacts((current) => [...current, emptyRow('OTHER')])}>+ Add another contact</button>
        </fieldset>
      )}

      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="form-actions">
        <button type="submit" disabled={saving || reading}>
          {saving ? <><Spinner />Saving…</> : editing ? 'Save Changes' : 'Create Client'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  )
}
