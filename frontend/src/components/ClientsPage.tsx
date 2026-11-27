import { useState } from 'react'
import { SkeletonTable, Spinner } from './Loading'
import ClientFormPanel from './ClientFormPanel'
import ContactFormPanel from './ContactFormPanel'
import StatusBadge from './StatusBadge'
import { ContractSummary } from './contracts'
import { CONTACT_TYPE_LABELS, CONTACT_TYPE_OPTIONS, emptyContactForm, type ContactForm } from './contractUtils'
import type { CandidateFilters } from './CandidatesPage'
import { showBlob } from '../showBlob'
import {
  createClientContact,
  fetchClientAgreement,
  updateClientContact,
  type CandidateSubmission,
  type Client,
  type ClientContact,
  type Job,
} from '../api/client'

// The Clients page: client companies, their contacts, agreements and positions.
export default function ClientsPage({
  token, clients, jobs, loading, error, success, setError, setSuccess, reload, canManageClients, canManageJobs,
  candidateCount, openCandidates, onAddJob, onViewJDs, togglingId, toggleActive,
}: {
  token: string
  clients: Client[]
  // active jobs only
  jobs: Job[]
  loading: boolean
  error: string | null
  success: string | null
  setError: (message: string | null) => void
  setSuccess: (message: string | null) => void
  reload: () => Promise<void>
  canManageClients: boolean
  canManageJobs: boolean
  candidateCount: (match: (item: CandidateSubmission) => boolean) => number
  openCandidates: (filters: CandidateFilters) => void
  onAddJob: (clientId: number) => void
  onViewJDs: (clientId: number) => void
  togglingId: string | null
  toggleActive: (kind: 'client', id: number, name: string, makeActive: boolean) => Promise<void>
}) {
  const [expandedClientContacts, setExpandedClientContacts] = useState<number[]>([])
  const [clientSearch, setClientSearch] = useState('')
  const [clientStatusFilter, setClientStatusFilter] = useState('ACTIVE')
  const [clientContactFilter, setClientContactFilter] = useState('ALL')
  const [saving, setSaving] = useState(false)
  const [showClientForm, setShowClientForm] = useState(false)
  const [editingClientId, setEditingClientId] = useState<number | null>(null)

  const [editingContact, setEditingContact] = useState<{
    clientId: number
    contact: ClientContact
  } | null>(null)
  const [addingContactForClient, setAddingContactForClient] = useState<number | null>(null)
  const [contactForm, setContactForm] = useState<ContactForm>(emptyContactForm)

  function startAddClient() {
    setEditingClientId(null)
    setShowClientForm(true)
    setEditingContact(null)
    setError(null)
    setSuccess(null)
  }

  function startEditClient(client: Client) {
    setEditingClientId(client.id)
    setShowClientForm(true)
    setEditingContact(null)
    setError(null)
    setSuccess(null)
  }

  function cancelClientForm() {
    setShowClientForm(false)
    setEditingClientId(null)
  }

  // Open the client's signed agreement: PDFs in a new tab, Word files download (browsers cannot show them).
  async function openClientAgreement(client: Client) {
    if (!token) return
    const isPdf = (client.agreement_file_name ?? '').toLowerCase().endsWith('.pdf')
    // the tab must be opened inside the click, or popup blockers stop it
    const tab = isPdf ? window.open('', '_blank') : null
    try {
      showBlob(await fetchClientAgreement(token, client.id), client.agreement_file_name || 'agreement', tab)
    } catch (err) {
      tab?.close()
      setError(err instanceof Error ? err.message : 'The agreement could not be opened.')
    }
  }

  function startEditContact(clientId: number, contact: ClientContact) {
    setEditingContact({ clientId, contact })
    setContactForm({
      contact_type: contact.contact_type,
      name: contact.name,
      designation: contact.designation ?? '',
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      is_primary: contact.is_primary,
    })
    setError(null)
    setSuccess(null)
  }

  function startAddContact(clientId: number) {
  setAddingContactForClient(clientId)
  setEditingContact(null)
  setContactForm(emptyContactForm)
  setError(null)
  setSuccess(null)
}

  function cancelContactForm() {
    setEditingContact(null)
    setContactForm(emptyContactForm)
  }

  // Save the edit form (`editingContact`) or the add form (`addingContactForClient`).
  async function saveContact(event: React.FormEvent<HTMLFormElement>, mode: 'edit' | 'add') {
    event.preventDefault()
    if (mode === 'edit' ? !editingContact : addingContactForClient === null) return
    if (!contactForm.name.trim()) {
      setError('Contact name is required.')
      return
    }
    setSaving(true)
    setError(null)
    setSuccess(null)
    const input = {
      contact_type: contactForm.contact_type,
      name: contactForm.name.trim(),
      designation: contactForm.designation.trim() || null,
      email: contactForm.email.trim() || null,
      phone: contactForm.phone.trim() || null,
      is_primary: contactForm.is_primary,
    }
    try {
      if (mode === 'edit' && editingContact) {
        await updateClientContact(token, editingContact.clientId, editingContact.contact.id, input)
        cancelContactForm()
        await reload()
        setSuccess('Contact updated successfully.')
      } else if (addingContactForClient !== null) {
        await createClientContact(token, addingContactForClient, input)
        setAddingContactForClient(null)
        setContactForm(emptyContactForm)
        setSuccess('Contact added successfully.')
        await reload()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : mode === 'edit' ? 'Unable to update the contact.' : 'Unable to add contact.')
    } finally {
      setSaving(false)
    }
  }

 const filteredClients = clients.filter((client) => {
  const searchTerm = clientSearch.trim().toLowerCase()
  const companyName = (client.company_name || '').trim().toLowerCase()
  const matchesSearch = companyName.includes(searchTerm)

  const matchesStatus =
    clientStatusFilter === 'ALL' ||
    (clientStatusFilter === 'ACTIVE' && client.is_active) ||
    (clientStatusFilter === 'INACTIVE' && !client.is_active)

  const matchesContact =
    clientContactFilter === 'ALL' ||
    client.contacts.some(
      (contact) => contact.contact_type === clientContactFilter,
    )

  return matchesSearch && matchesStatus && matchesContact
})

  return (
    <>
      <header className="page-header" id="clients">
        <h1>Clients</h1>
        <p>Manage your client companies and contact information.</p>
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

      <section className="welcome-card jobs-card">
        <div className="jobs-heading">
          <div>
            <h2>Client Companies</h2>
            <p>
              {loading
                ? <><Spinner />Loading client records…</>
                : `${filteredClients.length} matching client record(s)`}
            </p>
          </div>

          {canManageClients && (
          <button data-tour="add-client"
            type="button"
            onClick={startAddClient}
            disabled={saving}
          >
            + Add Client
          </button>
          )}
        </div>

                      <div className="client-filters">
          <input
            type="text"
            placeholder="Search by company name..."
            value={clientSearch}
            onChange={(event) => setClientSearch(event.target.value)}
            aria-label="Search clients by company name"
          />

          <select
            value={clientStatusFilter}
            onChange={(event) => setClientStatusFilter(event.target.value)}
            aria-label="Filter clients by status"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>

          <select
            value={clientContactFilter}
            onChange={(event) => setClientContactFilter(event.target.value)}
            aria-label="Filter clients by contact type"
          >
            <option value="ALL">All Contact Types</option>
            {CONTACT_TYPE_OPTIONS.map((type) => <option key={type} value={type}>{CONTACT_TYPE_LABELS[type]}</option>)}
          </select>

          <button
            type="button"
            onClick={() => {
              setClientSearch('')
              setClientStatusFilter('ACTIVE')
              setClientContactFilter('ALL')
            }}
          >
            Clear Filters
          </button>
        </div>
        {showClientForm && token && (
          <ClientFormPanel
            key={editingClientId ?? 'new'}
            token={token}
            client={clients.find((item) => item.id === editingClientId) ?? null}
            onCancel={cancelClientForm}
            onSaved={async (message) => {
              cancelClientForm()
              await reload()
              setSuccess(message)
            }}
          />
        )}

        {editingContact && (
          <ContactFormPanel title="Edit Contact" idPrefix="edit-contact" value={contactForm} onChange={setContactForm}
            saving={saving} onSubmit={(event) => void saveContact(event, 'edit')} onCancel={cancelContactForm} />
        )}
        {addingContactForClient !== null && (
          <ContactFormPanel title="Add Contact" idPrefix="new-contact" value={contactForm} onChange={setContactForm}
            saving={saving} onSubmit={(event) => void saveContact(event, 'add')}
            onCancel={() => { setAddingContactForClient(null); setContactForm(emptyContactForm); setError(null) }} />
        )}

        {loading ? (
          <SkeletonTable rows={4} columns={7} label="Loading clients…" />
        ) : clients.length === 0 ? (
          <p>No client records were returned by the API.</p>
        ) : (
          <div className="jobs-table-wrapper">
            <table className="jobs-table">
              <thead>
                <tr>
                  <th className="sno-col">S.No</th>
                  <th>Company</th>
                  <th>Status</th>
                  <th>Contract</th>
                  <th>Address</th>
                  <th>Contacts</th>
                  <th>JD</th>
                  <th>Candidates</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                 {filteredClients.map((client, index) => (
                  <tr key={client.id}>
                    <td className="sno-col">{index + 1}</td>
                    <td>
                      <strong>{client.company_name}</strong>
                      <span className="job-id">
                        Client ID: {client.id}
                      </span>
                      {client.notes && (
                        <span className="client-notes">
                          Notes: {client.notes}
                        </span>
                      )}
                    </td>

                    <td>
                      <StatusBadge status={client.is_active ? 'active' : 'inactive'} />
                    </td>

                    <td>
                      <div className="ct-cell">
                        <ContractSummary value={client} />
                        {client.agreement_file_name ? (
                          canManageClients ? (
                            <button type="button" className="ct-agreement" onClick={() => void openClientAgreement(client)}
                              aria-label={`Open the agreement with ${client.company_name}`}>
                              Agreement
                            </button>
                          ) : <span className="ct-has">Agreement on file</span>
                        ) : (
                          <span className="ct-badge ct-missing">No agreement</span>
                        )}
                      </div>
                    </td>

                    <td>{client.address || 'Not provided'}</td>

                                              <td>
                      <div className="assigned-contact-cell">
                        <button
                          type="button"
                          className="assigned-contact-toggle"
                          aria-expanded={expandedClientContacts.includes(client.id)}
                          onClick={() => setExpandedClientContacts((current) =>
                            current.includes(client.id)
                              ? current.filter((id) => id !== client.id)
                              : [...current, client.id],
                          )}
                        >
                          Contacts ({client.contacts.length})
                        </button>
                        {expandedClientContacts.includes(client.id) && (
                          <div className="assigned-contact-panel">
                            {canManageClients && (<button type="button" className="add-contact-button"
                              onClick={() => startAddContact(client.id)} disabled={saving}>
                              + Add Contact
                            </button>)}
                            {client.contacts.length === 0 ? (
                              <p className="no-client-contacts">No contacts added yet.</p>
                            ) : (
                              <ul className="client-contact-list">
                                {client.contacts.filter((contact) =>
                                  clientContactFilter === 'ALL' || contact.contact_type === clientContactFilter,
                                ).map((contact) => (
                                  <li className="client-contact-item" key={contact.id}>
                                    <div className="client-contact-details">
                                      <strong>{contact.name}{contact.is_primary && ' (Primary)'}</strong>
                                      <span>Type: {CONTACT_TYPE_LABELS[contact.contact_type] ?? contact.contact_type}</span>
                                      {contact.designation && <span>Designation: {contact.designation}</span>}
                                      <span>Email: {contact.email || 'Not provided'}</span>
                                      <span>Phone: {contact.phone || 'Not provided'}</span>
                                    </div>
                                    {canManageClients && <button type="button" onClick={() => startEditContact(client.id, contact)} disabled={saving}>Edit</button>}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    </td>

                    <td>
                      <div className="client-assigned-jd-cell">
                        {jobs.filter((job) => job.client_id === client.id).length === 0 ? (
                          <span className="no-assigned-jd">No assigned JD</span>
                        ) : (
                          <button
                            type="button"
                            className="client-jd-button"
                            onClick={() => onViewJDs(client.id)}
                            aria-label={`View ${jobs.filter((job) => job.client_id === client.id).length} JDs assigned to ${client.company_name}`}
                          >
                            View JDs ({jobs.filter((job) => job.client_id === client.id).length})
                          </button>
                        )}
                      </div>
                    </td>

                    <td>
                      {candidateCount((item) => item.client_id === client.id) === 0 ? (
                        <span className="no-assigned-jd">None yet</span>
                      ) : (
                        <button
                          type="button"
                          className="client-jd-button"
                          aria-label={`View candidates for ${client.company_name}`}
                          onClick={() => openCandidates({ clientId: client.id })}
                        >
                          Candidates ({candidateCount((item) => item.client_id === client.id)})
                        </button>
                      )}
                    </td>

                    <td>
                      <div className="client-action-buttons">
                        {canManageJobs && (
                        <button
                          type="button"
                          onClick={() => onAddJob(client.id)}
                          disabled={saving}
                        >
                          + Add Job Requirement
                        </button>
                        )}
                        {canManageClients && (
                        <button
                          type="button"
                          onClick={() => startEditClient(client)}
                          disabled={saving}
                        >
                          Edit Client
                        </button>
                        )}
                        {canManageClients && (
                          <button
                            type="button"
                            className={client.is_active ? 'da-deactivate' : 'da-activate'}
                            disabled={togglingId !== null}
                            aria-label={`${client.is_active ? 'Deactivate' : 'Activate'} client ${client.company_name}`}
                            onClick={() => void toggleActive('client', client.id, client.company_name, !client.is_active)}
                          >
                            {togglingId === `client-${client.id}` ? <><Spinner />Saving…</> : client.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                        {!canManageJobs && !canManageClients && <span className="cd-muted">View only</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
