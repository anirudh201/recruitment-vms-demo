import type { ContactType, ContractType } from '../api/client'

// Helpers shared by the client and partner contract screens.

export const CONTACT_TYPE_LABELS: Record<ContactType, string> = {
  SPOC: 'SPOC',
  HR: 'HR',
  FINANCE: 'Finance / Accounts',
  MANAGER: 'Manager',
  OTHER: 'Other',
}

export const CONTACT_TYPE_OPTIONS: ContactType[] = ['SPOC', 'FINANCE', 'MANAGER', 'HR', 'OTHER']

export function formatDate(value: string | null | undefined): string {
  if (!value) return ''
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return value
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function daysUntil(value: string): number {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  const end = new Date(year, month - 1, day)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((end.getTime() - today.getTime()) / 86400000)
}

/** Same rules as the server: a type and a start date always, an end date after the start for a fixed term. */
export function contractError(type: ContractType | '', start: string, end: string): string | null {
  if (!type) return 'Choose the contract type (Full time or Fixed term).'
  if (!start) return 'The contract start date is required.'
  if (type === 'FIXED_TERM') {
    if (!end) return 'A fixed-term contract needs an end date.'
    if (end <= start) return 'The contract end date must be after the start date.'
  }
  return null
}

export type ContactForm = {
  contact_type: ContactType
  name: string
  designation: string
  email: string
  phone: string
  is_primary: boolean
}

export const emptyContactForm: ContactForm = {
  contact_type: 'SPOC',
  name: '',
  designation: '',
  email: '',
  phone: '',
  is_primary: true,
}
