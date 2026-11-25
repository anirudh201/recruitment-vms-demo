import { useState, type Dispatch, type SetStateAction } from 'react'
import { SkeletonTable, Spinner } from './Loading'
import VendorFormPanel from './VendorFormPanel'
import StatusBadge from './StatusBadge'
import { ContractSummary } from './contracts'
import { VENDOR_EMPANELMENT_FORM } from './LoginPage'
import type { CandidateFilters } from './CandidatesPage'
import type { CandidateSubmission, JobAssignment, Vendor } from '../api/client'

// The Vendors page: channel partners, their contracts and assigned requirements.
export default function VendorsPage({
  token, vendors, setVendors, assignments, loading, error, success, setError, setSuccess, reload, canManageVendors,
  candidateCount, openCandidates, onViewRequirements, togglingId, toggleActive,
}: {
  token: string
  vendors: Vendor[]
  setVendors: Dispatch<SetStateAction<Vendor[]>>
  assignments: JobAssignment[]
  loading: boolean
  error: string | null
  success: string | null
  setError: (message: string | null) => void
  setSuccess: (message: string | null) => void
  reload: () => Promise<void>
  canManageVendors: boolean
  candidateCount: (match: (item: CandidateSubmission) => boolean) => number
  openCandidates: (filters: CandidateFilters) => void
  onViewRequirements: (vendorId: number) => void
  togglingId: string | null
  toggleActive: (kind: 'vendor', id: number, name: string, makeActive: boolean) => Promise<void>
}) {
  const [vendorSearch, setVendorSearch] = useState('')
  const [vendorStatusFilter, setVendorStatusFilter] = useState('ACTIVE')
  const [showVendorForm, setShowVendorForm] = useState(false)
  // partner being edited in the vendor form (null = registering a new one)
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null)

  function cancelVendorForm() {
    setShowVendorForm(false)
    setEditingVendor(null)
  }

  const filteredVendors = vendors.filter((vendor) => {
    const searchTerm = vendorSearch.trim().toLowerCase()
    const matchesSearch =
      vendor.name.toLowerCase().includes(searchTerm) ||
      (vendor.contact_name ?? '').toLowerCase().includes(searchTerm) ||
      (vendor.contact_email ?? '').toLowerCase().includes(searchTerm) ||
      (vendor.contact_phone ?? '').toLowerCase().includes(searchTerm)

    const matchesStatus =
      vendorStatusFilter === 'ALL' ||
      (vendorStatusFilter === 'ACTIVE' && vendor.is_active) ||
      (vendorStatusFilter === 'INACTIVE' && !vendor.is_active)

    return matchesSearch && matchesStatus
  })

  return (
    <>
      <header className="page-header" id="vendors">
        <h1>Vendors</h1>
        <p>Register vendors and manage their contact information.</p>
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
            <h2>Vendor Directory</h2>
            <p>
              {loading
                ? <><Spinner />Loading vendor records…</>
                : `${filteredVendors.length} matching vendor record(s)`}
            </p>
          </div>

          <div className="vendor-heading-actions">
            <a className="vd-empanel" href={VENDOR_EMPANELMENT_FORM} target="_blank" rel="noopener noreferrer"
              title="Share this link with partners who want to work with DM&I">
              Empanelment form ↗
            </a>
            {canManageVendors && (
            <button data-tour="add-vendor"
              type="button"
              onClick={() => {
                setShowVendorForm(true)
                setEditingVendor(null)
                setError(null)
                setSuccess(null)
              }}
            >
              + Add Vendor
            </button>
            )}
            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
            >
              {loading ? <><Spinner />Refreshing…</> : 'Refresh vendors'}
            </button>
          </div>
        </div>

        <div className="client-filters">
          <input
            type="text"
            placeholder="Search name, contact, email or phone..."
            value={vendorSearch}
            onChange={(event) => setVendorSearch(event.target.value)}
            aria-label="Search vendors"
          />

          <select
            value={vendorStatusFilter}
            onChange={(event) => setVendorStatusFilter(event.target.value)}
            aria-label="Filter vendors by status"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setVendorSearch('')
              setVendorStatusFilter('ACTIVE')
            }}
          >
            Clear Filters
          </button>
        </div>

                {showVendorForm && token && (
                  <VendorFormPanel
                    key={editingVendor?.id ?? 'new'}
                    token={token}
                    vendor={editingVendor}
                    onCancel={cancelVendorForm}
                    onSaved={(saved, message) => {
                      setVendors((current) =>
                        current.some((item) => item.id === saved.id)
                          ? current.map((item) => (item.id === saved.id ? saved : item))
                          : [...current, saved],
                      )
                      cancelVendorForm()
                      setSuccess(message)
                    }}
                  />
                )}
                                    


        {loading ? (
          <SkeletonTable rows={4} columns={7} label="Loading vendors…" />
        ) : vendors.length === 0 ? (
          <p>No vendor records were returned by the API. Use “Add Vendor” to register the first vendor.</p>
        ) : filteredVendors.length === 0 ? (
          <p>No vendors match the current search and status filters.</p>
        ) : (
          <div className="jobs-table-wrapper">
            <table className="jobs-table">
              <thead>
                <tr>
                  <th className="sno-col">S.No</th>
                  <th>Vendor</th>
                  <th>Contact name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Contract</th>
                  <th>Status</th>
                  <th>Candidates</th>
                  <th>Requirements</th>
                  {canManageVendors && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredVendors.map((vendor, index) => (
                  <tr key={vendor.id}>
                    <td className="sno-col">{index + 1}</td>
                    <td>
                      <strong>{vendor.name}</strong>
                      <span className="job-id">Vendor ID: {vendor.id}</span>
                    </td>
                    <td>{vendor.contact_name || 'Not provided'}</td>
                    <td>{vendor.contact_email || 'Not provided'}</td>
                    <td>{vendor.contact_phone || 'Not provided'}</td>
                    <td><ContractSummary value={vendor} /></td>
                    <td>
                      <StatusBadge status={vendor.is_active ? 'active' : 'inactive'} />
                    </td>
                    <td>
                      {candidateCount((item) => item.vendor_id === vendor.id) === 0 ? (
                        <span className="no-assigned-jd">None yet</span>
                      ) : (
                        <button
                          type="button"
                          className="client-jd-button"
                          aria-label={`View candidates submitted by ${vendor.name}`}
                          onClick={() => openCandidates({ vendorId: vendor.id })}
                        >
                          Candidates ({candidateCount((item) => item.vendor_id === vendor.id)})
                        </button>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="client-jd-button"
                        aria-label={`Assigned requirements for ${vendor.name}`}
                        onClick={() => onViewRequirements(vendor.id)}
                      >
                        {assignments.filter((item) => item.vendor_id === vendor.id).length === 0
                          ? 'Assign'
                          : `${assignments.filter((item) => item.vendor_id === vendor.id).length} assigned`}
                      </button>
                    </td>
                    {canManageVendors && (
                      <td>
                        <div className="client-action-buttons">
                        <button
                          type="button"
                          aria-label={`Edit partner ${vendor.name}`}
                          onClick={() => {
                            setEditingVendor(vendor)
                            setShowVendorForm(true)
                            setError(null)
                            setSuccess(null)
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className={vendor.is_active ? 'da-deactivate' : 'da-activate'}
                          disabled={togglingId !== null}
                          aria-label={`${vendor.is_active ? 'Deactivate' : 'Activate'} partner ${vendor.name}`}
                          onClick={() => void toggleActive('vendor', vendor.id, vendor.name, !vendor.is_active)}
                        >
                          {togglingId === `vendor-${vendor.id}` ? <><Spinner />Saving…</> : vendor.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                        </div>
                      </td>
                    )}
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
