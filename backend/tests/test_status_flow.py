"""TAS workflow after sending a candidate to the client: In process / On hold / Duplicate, then closure."""
import pytest

from app.closures import closure_dates, is_closure
from app.models import Candidate, CandidateSubmission, Client, Job, Permission, Role, User
from app.security import hash_password


@pytest.fixture
def team(test_db, test_context):
    org = test_context["organization"].id
    update = Permission(code="candidates.status.update", description="update")
    view = Permission(code="candidates.view", description="view")
    tas_role = Role(name="Recruiter", permissions=[update, view])
    boss_role = Role(name="Super Admin", permissions=[update, view])
    owner = User(organization_id=org, email="owner.tas@example.com", password_hash=hash_password("OwnerPass12345!"),
                 is_active=True, roles=[tas_role])
    other = User(organization_id=org, email="other.tas@example.com", password_hash=hash_password("OtherPass12345!"),
                 is_active=True, roles=[tas_role])
    boss = User(organization_id=org, email="boss3@example.com", password_hash=hash_password("BossPass12345!!"),
                is_active=True, roles=[boss_role])
    test_db.add_all([owner, other, boss])
    test_db.flush()
    client = Client(organization_id=org, company_name="Feedback Co")
    test_db.add(client)
    test_db.flush()
    job = Job(organization_id=org, created_by_user_id=boss.id, title="SAP FICO", description="x", location="Pune",
              client_id=client.id, recruiter_id=owner.id)
    candidate = Candidate(organization_id=org, full_name="Ravi", email="ravi@x.com")
    test_db.add_all([job, candidate])
    test_db.flush()
    item = CandidateSubmission(organization_id=org, candidate_id=candidate.id, job_id=job.id, submitted_by_user_id=boss.id)
    test_db.add(item)
    test_db.commit()
    return {"owner": owner, "other": other, "boss": boss, "item": item}


def _move(api_client, auth_headers, user, item, status):
    return api_client.patch(f"/candidates/submissions/{item.id}/status", headers=auth_headers(user),
                            json={"status": status, "note": f"to {status}"})


def test_only_the_jobs_tas_or_super_admin_can_update(api_client, auth_headers, team):
    denied = _move(api_client, auth_headers, team["other"], team["item"], "Sent to Client")
    assert denied.status_code == 403
    assert "Only the TAS who owns this job" in denied.json()["detail"]
    assert _move(api_client, auth_headers, team["owner"], team["item"], "Sent to Client").status_code == 200
    assert _move(api_client, auth_headers, team["boss"], team["item"], "On Hold").status_code == 200


def test_on_hold_then_closure_counts(api_client, test_db, auth_headers, team):
    item = team["item"]
    for status in ("Sent to Client", "On Hold", "Selected"):
        response = _move(api_client, auth_headers, team["owner"], item, status)
        assert response.status_code == 200, response.text
    test_db.refresh(item)
    assert is_closure(item, closure_dates(test_db, [item.id]))


def test_duplicate_is_a_status(api_client, auth_headers, team):
    _move(api_client, auth_headers, team["owner"], team["item"], "Sent to Client")
    response = _move(api_client, auth_headers, team["owner"], team["item"], "Duplicate")
    assert response.status_code == 200
    assert response.json()["status"] == "Duplicate"
    assert response.json()["job_recruiter_id"] == team["owner"].id
