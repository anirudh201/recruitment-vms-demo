import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { Spinner } from './Loading'
import { CONTACT_TYPE_LABELS, CONTACT_TYPE_OPTIONS, type ContactForm } from './contractUtils'
import type { ContactType } from '../api/client'

// Add / edit one client contact. `idPrefix` keeps the field ids unique per form.
export default function ContactFormPanel({ title, idPrefix, value, onChange, saving, onSubmit, onCancel }: {
  title: string
  idPrefix: string
  value: ContactForm
  onChange: Dispatch<SetStateAction<ContactForm>>
  saving: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  const set = <K extends keyof ContactForm>(field: K, fieldValue: ContactForm[K]) =>
    onChange((current) => ({ ...current, [field]: fieldValue }))

  return (
    <form className="client-form" onSubmit={onSubmit}>
      <h3>{title}</h3>

      <label htmlFor={`${idPrefix}-type`}>Contact type *</label>
      <select id={`${idPrefix}-type`} required value={value.contact_type}
        onChange={(event) => set('contact_type', event.target.value as ContactType)}>
        {CONTACT_TYPE_OPTIONS.map((type) => <option key={type} value={type}>{CONTACT_TYPE_LABELS[type]}</option>)}
      </select>

      <label htmlFor={`${idPrefix}-name`}>Name *</label>
      <input id={`${idPrefix}-name`} type="text" maxLength={200} required value={value.name}
        onChange={(event) => set('name', event.target.value)} />

      <label htmlFor={`${idPrefix}-designation`}>Designation</label>
      <input id={`${idPrefix}-designation`} maxLength={200} value={value.designation}
        onChange={(event) => set('designation', event.target.value)} />

      <label htmlFor={`${idPrefix}-email`}>Email address</label>
      <input id={`${idPrefix}-email`} type="email" value={value.email}
        onChange={(event) => set('email', event.target.value)} />

      <label htmlFor={`${idPrefix}-phone`}>Phone number</label>
      <input id={`${idPrefix}-phone`} type="tel" maxLength={30} value={value.phone}
        onChange={(event) => set('phone', event.target.value)} />

      <label className="checkbox-label">
        <input type="checkbox" checked={value.is_primary} onChange={(event) => set('is_primary', event.target.checked)} />
        Primary contact
      </label>

      <div className="form-actions">
        <button type="submit" disabled={saving}>
          {saving ? <><Spinner />Saving…</> : 'Save Contact'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  )
}
