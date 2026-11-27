import { useState } from 'react'
import { createVendor, updateVendor, type ContractType, type Vendor } from '../api/client'
import { ContractFields } from './contracts'
import { contractError } from './contractUtils'
import { Spinner } from './Loading'

// Register or edit a channel partner, including the empanelment contract dates.

type Props = {
  token: string
  vendor: Vendor | null        // null = register a new partner
  onSaved: (vendor: Vendor, message: string) => void | Promise<void>
  onCancel: () => void
}

export default function VendorFormPanel({ token, vendor, onSaved, onCancel }: Props) {
  const editing = vendor !== null
  const [form, setForm] = useState({
    name: vendor?.name ?? '',
    contact_name: vendor?.contact_name ?? '',
    contact_email: vendor?.contact_email ?? '',
    contact_phone: vendor?.contact_phone ?? '',
  })
  const [contract, setContract] = useState<{ type: ContractType | ''; start: string; end: string }>({
    type: vendor?.contract_type ?? '',
    start: vendor?.contract_start ?? '',
    end: vendor?.contract_end ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: event.target.value }))

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const name = form.name.trim()
    if (!name) return setError('Vendor name is required.')
    const problem = contractError(contract.type, contract.start, contract.end)
    if (problem) return setError(problem)
    const input = {
      name,
      contact_name: form.contact_name.trim() || null,
      contact_email: form.contact_email.trim() || null,
      contact_phone: form.contact_phone.trim() || null,
      contract_type: contract.type || null,
      contract_start: contract.start || null,
      contract_end: contract.type === 'FIXED_TERM' ? contract.end || null : null,
    }
    setSaving(true)
    try {
      const saved = editing && vendor ? await updateVendor(token, vendor.id, input) : await createVendor(token, input)
      await onSaved(saved, editing ? 'Partner updated successfully.' : 'Vendor registered successfully.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the partner.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="client-form" onSubmit={save} noValidate>
      <h3>{editing ? `Edit ${vendor?.name}` : 'Register Vendor'}</h3>

      <label htmlFor="vendor-name">Vendor / Organization name *</label>
      <input id="vendor-name" type="text" maxLength={200} required value={form.name} onChange={set('name')} />

      <label htmlFor="vendor-contact-name">Contact name</label>
      <input id="vendor-contact-name" type="text" maxLength={200} value={form.contact_name} onChange={set('contact_name')} />

      <label htmlFor="vendor-contact-email">Contact email</label>
      <input id="vendor-contact-email" type="email" value={form.contact_email} onChange={set('contact_email')} />

      <label htmlFor="vendor-contact-phone">Contact phone</label>
      <input id="vendor-contact-phone" type="tel" maxLength={30} value={form.contact_phone} onChange={set('contact_phone')} />

      <ContractFields idPrefix="vendor" type={contract.type} start={contract.start} end={contract.end} onChange={setContract} />

      {error && <p className="error-message" role="alert">{error}</p>}

      <div className="form-actions">
        <button type="submit" disabled={saving}>
          {saving ? <><Spinner />{editing ? 'Saving…' : 'Registering…'}</> : editing ? 'Save Changes' : 'Register Vendor'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  )
}
