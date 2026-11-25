import type { ContractType } from '../api/client'
import { daysUntil, formatDate } from './contractUtils'

// Shared pieces for client and partner contracts.

type ContractInfo = { contract_type?: ContractType | null; contract_start?: string | null; contract_end?: string | null }

/** Short summary of a contract with a warning when it is missing, ending soon or expired. */
export function ContractSummary({ value }: { value: ContractInfo }) {
  if (!value.contract_start || !value.contract_type) {
    return <span className="ct-badge ct-missing">Contract dates missing</span>
  }
  if (value.contract_type === 'FULL_TIME') {
    return (
      <span className="ct-summary">
        <span className="ct-badge ct-ok">Full time</span>
        <span>From {formatDate(value.contract_start)}</span>
      </span>
    )
  }
  const left = value.contract_end ? daysUntil(value.contract_end) : null
  const state = left === null ? 'ct-missing' : left < 0 ? 'ct-expired' : left <= 30 ? 'ct-ending' : 'ct-ok'
  const label = left === null ? 'End date missing' : left < 0 ? 'Expired' : left <= 30 ? `Ends in ${left} day${left === 1 ? '' : 's'}` : 'Fixed term'
  return (
    <span className="ct-summary">
      <span className={`ct-badge ${state}`}>{label}</span>
      <span>{formatDate(value.contract_start)} – {formatDate(value.contract_end) || '?'}</span>
    </span>
  )
}

type FieldsProps = {
  idPrefix: string
  type: ContractType | ''
  start: string
  end: string
  onChange: (next: { type: ContractType | ''; start: string; end: string }) => void
  highlight?: Set<string>
}

/** Contract type + start date (always required) + end date (only for a fixed term). */
export function ContractFields({ idPrefix, type, start, end, onChange, highlight }: FieldsProps) {
  const mark = (field: string) => (highlight?.has(field) ? 'from-agreement' : undefined)
  return (
    <fieldset className="contact-fieldset ct-fieldset">
      <legend>Contract *</legend>
      <div className="ct-grid">
        <label htmlFor={`${idPrefix}-contract-type`}>
          <span>Contract type *</span>
          <select
            id={`${idPrefix}-contract-type`}
            required
            className={mark('contract_type')}
            value={type}
            onChange={(event) => onChange({ type: event.target.value as ContractType | '', start, end })}
          >
            <option value="">Choose…</option>
            <option value="FULL_TIME">Full time (ongoing, no end date)</option>
            <option value="FIXED_TERM">Fixed term (has an end date)</option>
          </select>
        </label>
        <label htmlFor={`${idPrefix}-contract-start`}>
          <span>Start date *</span>
          <input
            id={`${idPrefix}-contract-start`}
            type="date"
            required
            className={mark('contract_start')}
            value={start}
            onChange={(event) => onChange({ type, start: event.target.value, end })}
          />
        </label>
        {type === 'FIXED_TERM' && (
          <label htmlFor={`${idPrefix}-contract-end`}>
            <span>End date *</span>
            <input
              id={`${idPrefix}-contract-end`}
              type="date"
              required
              min={start || undefined}
              className={mark('contract_end')}
              value={end}
              onChange={(event) => onChange({ type, start, end: event.target.value })}
            />
          </label>
        )}
      </div>
      {type === 'FULL_TIME' && <small className="vf-hint">Full-time contracts have no end date.</small>}
    </fieldset>
  )
}
