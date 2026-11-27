"""Email: the SMTP sender, event alerts, and the daily Super Admin digest.

Alerts are off until SMTP_HOST and SMTP_FROM_EMAIL are set (Gmail app password, or Brevo SMTP on Render).
They are sent after the response, so a slow or failing mail server never blocks or breaks a request.
The daily digest is POST /alerts/daily with header X-Alerts-Secret = ALERTS_SECRET, called once a day
by an external scheduler such as cron-job.org (see DEMO_DEPLOYMENT.md).
"""
import hmac
import os
import smtplib
from datetime import date, timedelta
from email.message import EmailMessage

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db_dependencies import get_db
from app.models import CandidateSubmission, Client, Role, User, Vendor

router = APIRouter(prefix="/alerts", tags=["Alerts"])

EXPIRY_WARNING_DAYS = 30
OVERDUE_AFTER_DAYS = 30


def _sender() -> str:
    return os.getenv("SMTP_FROM_EMAIL", os.getenv("SMTP_USERNAME", "")).strip()


def email_enabled() -> bool:
    return bool(os.getenv("SMTP_HOST", "").strip() and _sender())


def send_email(recipient: str, subject: str, body: str) -> None:
    """Send one plain-text email using the SMTP settings from the environment (raises on failure)."""
    host = os.getenv("SMTP_HOST", "").strip()
    port = int(os.getenv("SMTP_PORT", "587"))
    username = os.getenv("SMTP_USERNAME", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    use_tls = os.getenv("SMTP_USE_TLS", "true").strip().lower() in {"1", "true", "yes", "on"}
    if not email_enabled():
        raise RuntimeError("SMTP_HOST and SMTP_FROM_EMAIL must be configured")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = _sender()
    message["To"] = recipient
    message.set_content(body)
    with smtplib.SMTP(host, port, timeout=15) as smtp:
        if use_tls:
            smtp.starttls()
        if username:
            smtp.login(username, password)
        smtp.send_message(message)


def _send_quietly(recipients: list[str], subject: str, body: str) -> None:
    for recipient in recipients:
        try:
            send_email(recipient, subject, body)
        except Exception as exc:  # an alert must never break the action that caused it
            print(f"Alert email to one recipient failed: {type(exc).__name__}: {exc}")


def app_link() -> str:
    return os.getenv("FRONTEND_URL", os.getenv("FRONTEND_RESET_URL", "")).strip()


def queue(background: BackgroundTasks, recipients, subject: str, body: str) -> None:
    """Send after the response. Takes plain strings only (the database session is closed by then)."""
    emails = sorted({str(email).strip().lower() for email in recipients if email})
    if not emails or not email_enabled():
        return
    link = app_link()
    background.add_task(_send_quietly, emails, subject, body + (f"\n\nOpen the VMS: {link}" if link else ""))


def client_logins(db: Session, client_id: int | None) -> list[str]:
    if client_id is None:
        return []
    return list(db.scalars(select(User.email).where(User.client_id == client_id, User.is_active.is_(True))).all())


def super_admin_emails(db: Session, organization_id: int) -> list[str]:
    return list(db.scalars(
        select(User.email).join(User.roles).where(
            Role.name == "Super Admin", User.is_active.is_(True), User.organization_id == organization_id)
    ).all())


def daily_digest(db: Session, today: date) -> dict[int, list[str]]:
    """Lines to send each organization's Super Admins: contracts ending soon and overdue invoices."""
    soon = today + timedelta(days=EXPIRY_WARNING_DAYS)
    lines: dict[int, list[str]] = {}
    for kind, model, name in (("Client", Client, Client.company_name), ("Partner", Vendor, Vendor.name)):
        for org_id, label, end in db.execute(
            select(model.organization_id, name, model.contract_end).where(
                model.is_active.is_(True), model.contract_end.is_not(None), model.contract_end <= soon)
        ).all():
            when = "ended" if end < today else "ends"
            lines.setdefault(org_id, []).append(f"{kind} contract {when} {end:%d %b %Y}: {label}")
    overdue_before = today - timedelta(days=OVERDUE_AFTER_DAYS)
    for item in db.scalars(select(CandidateSubmission).where(
        CandidateSubmission.invoice_status == "INVOICED", CandidateSubmission.invoice_date <= overdue_before)
    ).all():
        client = item.job.client.company_name if item.job.client else "no client"
        lines.setdefault(item.organization_id, []).append(
            f"Invoice {item.invoice_number} unpaid since {item.invoice_date:%d %b %Y}: {item.candidate.full_name} ({client})")
    return lines


@router.post("/daily")
def send_daily_digest(
    background: BackgroundTasks,
    x_alerts_secret: str = Header(default=""),
    db: Session = Depends(get_db),
):
    secret = os.getenv("ALERTS_SECRET", "")
    if not secret or not hmac.compare_digest(x_alerts_secret, secret):
        raise HTTPException(status_code=403, detail="Wrong or missing alerts secret")
    digest = daily_digest(db, date.today())
    for org_id, lines in digest.items():
        queue(background, super_admin_emails(db, org_id), f"VMS: {len(lines)} item(s) need attention",
              "Contracts and invoices that need attention:\n\n" + "\n".join(f"- {line}" for line in lines))
    return {"organizations": len(digest), "items": sum(len(lines) for lines in digest.values()),
            "email_enabled": email_enabled()}
