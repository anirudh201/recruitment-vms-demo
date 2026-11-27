"""Billing (Super Admin only): every candidate who has joined, what to invoice, and whom to contact.

Each joined submission carries its own invoice status: TO_BILL -> INVOICED -> PAID.
The amount follows the same rule as Revenue: annual CTC x the client's fee % (default 8.33%).
The client's SPOC / HR, Finance and Manager contacts are listed with every row so the
right people can be reached when the invoice goes out.
"""
import calendar
import os
import re
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.audit import record
from app.db_dependencies import get_db
from app.models import CandidateStatusHistory, CandidateSubmission, Client, Job, User
from app.revenue import _super_admin, _utc, default_fee_percent

router = APIRouter(prefix="/billing", tags=["Billing"])

InvoiceStatus = Literal["TO_BILL", "INVOICED", "PAID"]
CONTACT_ORDER = {"FINANCE": 0, "SPOC": 1, "HR": 2, "MANAGER": 3, "OTHER": 4}


class BillingUpdate(BaseModel):
    invoice_status: InvoiceStatus | None = None
    invoice_number: str | None = Field(default=None, max_length=60)
    invoice_date: date | None = None
    payment_date: date | None = None
    billing_note: str | None = Field(default=None, max_length=2000)


def _joined_dates(db: Session, ids: list[int]) -> dict[int, datetime]:
    """When each submission first reached Joined."""
    if not ids:
        return {}
    dates: dict[int, datetime] = {}
    for submission_id, changed_at in db.execute(
        select(CandidateStatusHistory.submission_id, CandidateStatusHistory.changed_at).where(
            CandidateStatusHistory.submission_id.in_(ids), CandidateStatusHistory.new_status == "Joined"
        )
    ).all():
        changed_at = _utc(changed_at)
        if submission_id not in dates or changed_at < dates[submission_id]:
            dates[submission_id] = changed_at
    return dates


PERIOD = re.compile(r"(\d+)\s*(day|week|month)", re.IGNORECASE)


def replacement_ends(joined: date | None, period: str | None) -> date | None:
    """'90 days' / '3 months' / '12 weeks free replacement' counted from the joining date."""
    match = PERIOD.search(period or "")
    if joined is None or match is None:
        return None
    count, unit = int(match.group(1)), match.group(2).lower()
    if unit == "day":
        return joined + timedelta(days=count)
    if unit == "week":
        return joined + timedelta(weeks=count)
    month = joined.month - 1 + count
    year, month = joined.year + month // 12, month % 12 + 1
    return date(year, month, min(joined.day, calendar.monthrange(year, month)[1]))


def issuer() -> dict:
    """DM&I's own details printed on invoices (set COMPANY_* on the server)."""
    names = ("name", "address", "gstin", "pan", "bank_name", "bank_account", "bank_ifsc", "bank_branch")
    details = {name: os.getenv(f"COMPANY_{name.upper()}", "").strip() or None for name in names}
    details["name"] = details["name"] or "DM&I Technologies"
    return details


def _contacts(client: Client | None) -> list[dict]:
    if client is None:
        return []
    contacts = sorted(client.contacts, key=lambda c: (CONTACT_ORDER.get(c.contact_type, 9), not c.is_primary, c.name))
    return [
        {"contact_type": c.contact_type, "name": c.name, "designation": c.designation,
         "email": c.email, "phone": c.phone, "is_primary": c.is_primary}
        for c in contacts
    ]


def _row(item: CandidateSubmission, joined_at: datetime | None, fallback_fee: float) -> dict:
    job = item.job
    client = job.client
    ctc, source = item.offered_ctc, "candidate"
    if not ctc:
        ctc, source = job.budget_max or job.budget_min, "job"
    if not ctc:
        ctc, source = 0, "missing"
    fee = float(client.fee_percent) if client is not None and client.fee_percent is not None else fallback_fee
    joined_on = item.joining_date or (joined_at or _utc(item.updated_at)).date()
    period = client.replacement_period if client is not None else None
    return {
        "submission_id": item.id,
        "candidate_name": item.candidate.full_name,
        "candidate_email": item.candidate.email,
        "job_id": job.id,
        "job_title": job.title,
        "client_id": client.id if client is not None else None,
        "client_name": client.company_name if client is not None else "No client linked",
        "payment_terms": client.payment_terms if client is not None else None,
        "gstin": client.gstin if client is not None else None,
        "client_address": client.address if client is not None else None,
        "joining_date": joined_on,
        "expected_joining_date": item.expected_joining_date,
        "replacement_period": period,
        "replacement_ends": replacement_ends(joined_on, period),
        "tas_name": job.recruiter.full_name if job.recruiter is not None else None,
        "partner_name": item.vendor.name if item.vendor is not None else None,
        "joined_at": joined_at or _utc(item.updated_at),
        "ctc": ctc,
        "ctc_source": source,
        "fee_percent": round(fee, 2),
        "amount": round(ctc * fee / 100),
        "invoice_status": item.invoice_status,
        "invoice_number": item.invoice_number,
        "invoice_date": item.invoice_date,
        "payment_date": item.payment_date,
        "billing_note": item.billing_note,
        "contacts": _contacts(client),
    }


def _query(organization_id: int):
    return (
        select(CandidateSubmission)
        .options(
            selectinload(CandidateSubmission.candidate),
            selectinload(CandidateSubmission.vendor),
            selectinload(CandidateSubmission.job).selectinload(Job.client).selectinload(Client.contacts),
            selectinload(CandidateSubmission.job).selectinload(Job.recruiter),
        )
        .where(CandidateSubmission.organization_id == organization_id, CandidateSubmission.status == "Joined")
    )


@router.get("")
def list_billing(db: Session = Depends(get_db), current_user: User = Depends(_super_admin)):
    joined = db.scalars(_query(current_user.organization_id)).all()
    dates = _joined_dates(db, [item.id for item in joined])
    fallback_fee = default_fee_percent()
    rows = [_row(item, dates.get(item.id), fallback_fee) for item in joined]
    rows.sort(key=lambda row: (row["invoice_status"] == "PAID", -row["joined_at"].timestamp()))
    totals = {status: {"count": 0, "amount": 0} for status in ("TO_BILL", "INVOICED", "PAID")}
    for row in rows:
        totals[row["invoice_status"]]["count"] += 1
        totals[row["invoice_status"]]["amount"] += row["amount"]
    return {"default_fee_percent": fallback_fee, "totals": totals, "items": rows, "issuer": issuer()}


@router.patch("/{submission_id}")
def update_billing(
    submission_id: int,
    payload: BillingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_super_admin),
):
    item = db.scalar(_query(current_user.organization_id).where(CandidateSubmission.id == submission_id))
    if item is None:
        raise HTTPException(status_code=404, detail="Joined candidate not found")
    changes = payload.model_dump(exclude_unset=True)
    if "invoice_number" in changes:
        changes["invoice_number"] = (changes["invoice_number"] or "").strip() or None
    if "billing_note" in changes:
        changes["billing_note"] = (changes["billing_note"] or "").strip() or None
    for field, value in changes.items():
        if field == "invoice_status" and value is None:
            continue
        setattr(item, field, value)

    today = datetime.now(timezone.utc).date()
    if item.invoice_status in ("INVOICED", "PAID"):
        if not item.invoice_number:
            raise HTTPException(status_code=422, detail="Enter the invoice number first.")
        item.invoice_date = item.invoice_date or today
    if item.invoice_status == "PAID":
        item.payment_date = item.payment_date or today
    if item.invoice_status == "TO_BILL":
        item.payment_date = None
    if item.payment_date and item.invoice_date and item.payment_date < item.invoice_date:
        raise HTTPException(status_code=422, detail="The payment date cannot be before the invoice date.")
    record(db, current_user, "billing.update",
           f"Billing for {item.candidate.full_name} ({item.job.title}): {item.invoice_status}"
           + (f", invoice {item.invoice_number}" if item.invoice_number else "")
           + (f", paid {item.payment_date}" if item.payment_date else ""))
    db.commit()
    db.refresh(item)
    return _row(item, _joined_dates(db, [item.id]).get(item.id), default_fee_percent())
