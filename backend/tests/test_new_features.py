"""Sign-in lockout, admin password reset, consent, activity log, backup, interviews, joining,
replacement window, public job link, daily alerts and candidate deletion."""
from datetime import date, datetime, timedelta, timezone
from io import BytesIO

import pytest
from openpyxl import load_workbook

from app import auth
from app.billing import replacement_ends
from app.models import (
    AuditLog, Candidate, CandidateSubmission, Client, Interview, Job, Permission, Role, User,
)
from app.notify import daily_digest
from app.public_jobs import job_ref
from app.security import hash_password

CODES = ("candidates.view", "candidates.submit", "candidates.status.update", "users.manage",
         "audit_logs.view", "jobs.manage", "jobs.view")


@pytest.fixture(autouse=True)
def _clear_lockouts():
    auth._failed_logins.clear()
    yield
    auth._failed_logins.clear()


@pytest.fixture
def boss(test_db, test_context):
    role = Role(name="Super Admin")
    existing = {p.code: p for p in test_db.query(Permission).all()}
    role.permissions.extend(existing.get(code) or Permission(code=code, description=code) for code in CODES)
    user = User(organization_id=test_context["organization"].id, email="boss@example.com",
                password_hash=hash_password("BossPassword123!"), is_active=True, roles=[role])
    test_db.add(user)
    test_db.commit()
    return user


@pytest.fixture
def open_job(test_db, test_context, boss):
    client = Client(organization_id=boss.organization_id, company_name="Acme", replacement_period="90 days",
                    contract_type="FIXED_TERM", contract_end=date.today() + timedelta(days=10))
    test_db.add(client)
    test_db.flush()
    job = Job(organization_id=boss.organization_id, created_by_user_id=boss.id, title="QA Lead", description="Test things",
              location="Pune", status="open", client_id=client.id, recruiter_id=boss.id)
    test_db.add(job)
    test_db.commit()
    return job


SUBMISSION = {"full_name": "Kiran", "email": "kiran@x.com", "phone": "9999999999"}


def test_login_locks_after_five_wrong_passwords(api_client, boss):
    for _ in range(5):
        assert api_client.post("/auth/login", json={"email": boss.email, "password": "wrong"}).status_code == 401
    locked = api_client.post("/auth/login", json={"email": boss.email, "password": "BossPassword123!"})
    assert locked.status_code == 429
    # 15 minutes later the right password works again
    failures, since = auth._failed_logins[boss.email]
    auth._failed_logins[boss.email] = (failures, since - timedelta(minutes=16))
    assert api_client.post("/auth/login", json={"email": boss.email, "password": "BossPassword123!"}).status_code == 200


def test_admin_resets_password_and_it_is_logged(api_client, test_db, test_context, boss, auth_headers):
    user = test_context["recruiter"]
    short = api_client.post(f"/users/{user.id}/password", headers=auth_headers(boss), json={"new_password": "short"})
    assert short.status_code == 422
    ok = api_client.post(f"/users/{user.id}/password", headers=auth_headers(boss), json={"new_password": "Temporary-Pass-1"})
    assert ok.status_code == 200, ok.text
    assert api_client.post("/auth/login", json={"email": user.email, "password": "Temporary-Pass-1"}).status_code == 200
    log = api_client.get("/audit-logs", headers=auth_headers(boss)).json()["items"]
    assert log[0]["action"] == "user.password_reset" and user.email in log[0]["summary"]
    # a recruiter without users.manage cannot
    assert api_client.post(f"/users/{boss.id}/password", headers=auth_headers(user),
                           json={"new_password": "Temporary-Pass-1"}).status_code == 403


def test_submission_needs_consent_once(api_client, test_db, boss, open_job, auth_headers):
    headers = auth_headers(boss)
    missing = api_client.post("/candidates/submissions", headers=headers, json={**SUBMISSION, "job_id": open_job.id})
    assert missing.status_code == 422
    ok = api_client.post("/candidates/submissions", headers=headers, json={**SUBMISSION, "job_id": open_job.id, "consent": True})
    assert ok.status_code == 201, ok.text
    assert test_db.get(Candidate, ok.json()["candidate_id"]).consent_at is not None


def test_status_change_is_logged_and_joining_sets_the_replacement_window(api_client, test_db, boss, open_job, auth_headers):
    headers = auth_headers(boss)
    sid = api_client.post("/candidates/submissions", headers=headers,
                          json={**SUBMISSION, "job_id": open_job.id, "consent": True}).json()["id"]
    assert api_client.patch(f"/candidates/submissions/{sid}/status", headers=headers, json={"status": "Joined"}).status_code == 200
    assert test_db.get(CandidateSubmission, sid).joining_date == date.today()
    assert api_client.patch(f"/candidates/submissions/{sid}/joining", headers=headers,
                            json={"joining_date": "2026-11-01"}).status_code == 200
    actions = [row.action for row in test_db.query(AuditLog).all()]
    assert {"candidate.submit", "candidate.status", "candidate.joining"} <= set(actions)
    row = api_client.get("/billing", headers=headers).json()["items"][0]
    assert row["replacement_ends"] == "2027-01-30"


def test_replacement_period_parsing():
    assert replacement_ends(date(2026, 1, 31), "3 months free replacement") == date(2026, 4, 30)
    assert replacement_ends(date(2026, 1, 1), "12 Weeks") == date(2026, 3, 26)
    assert replacement_ends(date(2026, 1, 1), "as agreed") is None


def test_interviews_schedule_list_and_cancel(api_client, test_db, boss, open_job, auth_headers):
    headers = auth_headers(boss)
    sid = api_client.post("/candidates/submissions", headers=headers,
                          json={**SUBMISSION, "job_id": open_job.id, "consent": True}).json()["id"]
    when = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    created = api_client.post(f"/candidates/submissions/{sid}/interviews", headers=headers,
                              json={"scheduled_at": when, "round": "Technical 1", "mode": "ONLINE", "interviewer": "Asha"})
    assert created.status_code == 201, created.text
    upcoming = api_client.get("/candidates/interviews/upcoming", headers=headers).json()
    assert [row["round"] for row in upcoming] == ["Technical 1"] and upcoming[0]["client_name"] == "Acme"
    assert api_client.delete(f"/candidates/interviews/{created.json()['id']}", headers=headers).status_code == 200
    assert test_db.query(Interview).count() == 0


def test_backup_has_every_table_but_no_passwords(api_client, boss, open_job, auth_headers):
    response = api_client.get("/audit-logs/backup", headers=auth_headers(boss))
    assert response.status_code == 200
    workbook = load_workbook(BytesIO(response.content))
    assert {"users", "jobs", "clients", "candidate_submissions"} <= set(workbook.sheetnames)
    assert "stored_files" not in workbook.sheetnames
    assert "password_hash" not in [cell.value for cell in workbook["users"][1]]


def test_public_link_apply(api_client, test_db, open_job, monkeypatch):
    monkeypatch.setattr("app.file_storage.use_database", lambda: True)
    ref = job_ref(open_job.id)
    assert api_client.get(f"/public/jobs/{open_job.id}-0000000000000000").status_code == 404
    job = api_client.get(f"/public/jobs/{ref}").json()
    assert job["title"] == "QA Lead" and "client_name" not in job and "budget_max" not in job
    form = {"full_name": "Neha", "email": "neha@x.com", "phone": "9876543210", "consent": "true"}
    files = {"file": ("cv.pdf", b"%PDF-1.4 resume", "application/pdf")}
    ok = api_client.post(f"/public/jobs/{ref}/apply", data=form, files=files)
    assert ok.status_code == 201, ok.text
    item = test_db.query(CandidateSubmission).one()
    assert item.resume_file_name == "cv.pdf" and item.candidate.source == "Public job link"
    again = api_client.post(f"/public/jobs/{ref}/apply", data=form, files=files)
    assert again.status_code == 409


def test_daily_digest_lists_expiring_contracts_and_overdue_invoices(test_db, boss, open_job):
    candidate = Candidate(organization_id=boss.organization_id, full_name="Ravi", email="ravi@x.com")
    test_db.add(candidate)
    test_db.flush()
    test_db.add(CandidateSubmission(organization_id=boss.organization_id, candidate_id=candidate.id, job_id=open_job.id,
                                    submitted_by_user_id=boss.id, status="Joined", invoice_status="INVOICED",
                                    invoice_number="INV-7", invoice_date=date.today() - timedelta(days=45)))
    test_db.commit()
    lines = daily_digest(test_db, date.today())[boss.organization_id]
    assert any("Acme" in line and "contract" in line for line in lines)
    assert any("INV-7" in line for line in lines)


def test_daily_alerts_need_the_secret(api_client, monkeypatch):
    monkeypatch.setenv("ALERTS_SECRET", "s3cret")
    assert api_client.post("/alerts/daily").status_code == 403
    assert api_client.post("/alerts/daily", headers={"X-Alerts-Secret": "s3cret"}).status_code == 200


def test_super_admin_deletes_candidate_data(api_client, test_db, test_context, boss, open_job, auth_headers):
    headers = auth_headers(boss)
    cid = api_client.post("/candidates/submissions", headers=headers,
                          json={**SUBMISSION, "job_id": open_job.id, "consent": True}).json()["candidate_id"]
    assert api_client.delete(f"/candidates/{cid}", headers=auth_headers(test_context["recruiter"])).status_code == 403
    assert api_client.delete(f"/candidates/{cid}", headers=headers).status_code == 200
    assert test_db.get(Candidate, cid) is None and test_db.query(CandidateSubmission).count() == 0
    assert "Kiran" not in test_db.query(AuditLog).order_by(AuditLog.id.desc()).first().summary


def test_linkedin_push_needs_the_secret(api_client, test_db, test_context, monkeypatch):
    monkeypatch.setenv("LINKEDIN_PUSH_SECRET", "push-secret")
    assert api_client.post("/company/linkedin/push", json={"followers": 566}).status_code == 403
    ok = api_client.post("/company/linkedin/push", json={"followers": 566}, headers={"X-Linkedin-Secret": "push-secret"})
    assert ok.status_code == 200
    test_db.refresh(test_context["organization"])
    assert test_context["organization"].linkedin_followers == 566
    assert test_context["organization"].linkedin_source == "linkedin"
