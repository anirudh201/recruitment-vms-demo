import type { BillingItem, InvoiceIssuer } from './api/client'

// GST tax invoice for one joined candidate, opened in a new tab for printing / "Save as PDF".
// Same state (first 2 digits of both GSTINs) -> CGST 9% + SGST 9%; otherwise IGST 18%.

export const GST_RATE = 18
const SAC_PLACEMENT = '998512' // SAC: permanent job placement services

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
const money = (value: number) => `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const day = (iso: string | null) => {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function gstSplit(amount: number, issuerGstin: string | null, clientGstin: string | null) {
  const sameState = Boolean(issuerGstin && clientGstin && issuerGstin.slice(0, 2) === clientGstin.slice(0, 2))
  const tax = Math.round(amount * GST_RATE) / 100
  return sameState
    ? { lines: [['CGST @ 9%', tax / 2], ['SGST @ 9%', tax / 2]] as Array<[string, number]>, tax, total: amount + tax }
    : { lines: [['IGST @ 18%', tax]] as Array<[string, number]>, tax, total: amount + tax }
}

export function invoiceHtml(item: BillingItem, issuer: InvoiceIssuer): string {
  const gst = gstSplit(item.amount, issuer.gstin, item.gstin)
  const draft = !item.invoice_number
  const missing = [!issuer.gstin && 'your GSTIN', !issuer.bank_account && 'bank details', !item.gstin && 'the client GSTIN'].filter(Boolean)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(draft ? 'Draft invoice' : `Invoice ${item.invoice_number}`)}</title>
<style>
body{font-family:Arial,sans-serif;color:#111;margin:32px;font-size:13px}h1{font-size:20px;margin:0 0 4px}
table{width:100%;border-collapse:collapse;margin:16px 0}td,th{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f0f0f0}.r{text-align:right}.grid{display:flex;gap:24px}.grid>div{flex:1}.muted{color:#555}
.warn{background:#fff4d6;border:1px solid #e0b000;padding:8px;margin-bottom:12px}@media print{.warn,.noprint{display:none}}
</style></head><body>
${missing.length ? `<p class="warn">Missing on this invoice: ${esc(missing.join(', '))}. Set the COMPANY_* settings on the server and the client's GSTIN on the Clients page.</p>` : ''}
<p class="noprint"><button onclick="print()">Print / Save as PDF</button></p>
<h1>${draft ? 'DRAFT — ' : ''}TAX INVOICE</h1>
<div class="grid">
<div><strong>${esc(issuer.name)}</strong><br>${esc(issuer.address ?? '').replace(/\n/g, '<br>')}<br>
${issuer.gstin ? `GSTIN: ${esc(issuer.gstin)}<br>` : ''}${issuer.pan ? `PAN: ${esc(issuer.pan)}` : ''}</div>
<div class="r">Invoice no: <strong>${esc(item.invoice_number ?? '—')}</strong><br>Invoice date: ${esc(day(item.invoice_date) || day(new Date().toISOString()))}<br>
${item.payment_terms ? `Payment terms: ${esc(item.payment_terms)}<br>` : ''}${item.gstin ? `Place of supply: state code ${esc(item.gstin.slice(0, 2))}` : ''}</div>
</div>
<p><strong>Bill to</strong><br>${esc(item.client_name)}<br>${esc(item.client_address ?? '').replace(/\n/g, '<br>')}
${item.gstin ? `<br>GSTIN: ${esc(item.gstin)}` : ''}</p>
<table><thead><tr><th>#</th><th>Description</th><th>SAC</th><th class="r">Annual CTC</th><th class="r">Fee %</th><th class="r">Amount</th></tr></thead>
<tbody><tr><td>1</td><td>Recruitment fee: ${esc(item.candidate_name)}, ${esc(item.job_title)}<br><span class="muted">Joined ${esc(day(item.joining_date))}</span></td>
<td>${SAC_PLACEMENT}</td><td class="r">${money(item.ctc)}</td><td class="r">${item.fee_percent}%</td><td class="r">${money(item.amount)}</td></tr>
<tr><td colspan="5" class="r">Taxable value</td><td class="r">${money(item.amount)}</td></tr>
${gst.lines.map(([label, value]) => `<tr><td colspan="5" class="r">${label}</td><td class="r">${money(value)}</td></tr>`).join('')}
<tr><th colspan="5" class="r">Total</th><th class="r">${money(gst.total)}</th></tr></tbody></table>
${issuer.bank_account ? `<p><strong>Bank details</strong><br>${esc(issuer.bank_name ?? '')}${issuer.bank_branch ? `, ${esc(issuer.bank_branch)}` : ''}<br>
Account: ${esc(issuer.bank_account)}<br>IFSC: ${esc(issuer.bank_ifsc ?? '')}</p>` : ''}
<p style="margin-top:48px">For ${esc(issuer.name)}<br><br><br>Authorised signatory</p>
</body></html>`
}

export function openInvoice(item: BillingItem, issuer: InvoiceIssuer): boolean {
  const tab = window.open('', '_blank')
  if (!tab) return false
  tab.document.write(invoiceHtml(item, issuer))
  tab.document.close()
  return true
}
