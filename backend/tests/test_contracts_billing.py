"""Client / partner contracts, client agreements, and billing of joined candidates."""
from datetime import datetime, timezone
from io import BytesIO

import pytest
from docx import Document

from app.models import (
    Candidate, CandidateStatusHistory, CandidateSubmission, Client, ClientContact, Job, Permission, Role, User,
)
from app.security import hash_password

FULL_TIME = {"contract_type": "FULL_TIME", "contract_start": "2026-04-01"}


@pytest.fixture
def boss(test_db, test_context):
    """A real 'Super Admin' (billing and partners need that role name and these permissions)."""
    permissions = [Permission(code=code, description=code) for code in ("candidates.view", "vendors.manage")]
    role = Role(name="Super Admin")
    role.permissions.extend(permissions + list(test_context["admin"].roles[0].permissions))
    user = User(organization_id=test_context["organization"].id, email="boss@example.com",
                password_hash=hash_password("BossPassword123!"), is_active=True, roles=[role])
    test_db.add(user)
    test_db.commit()
    return user


# ---------------------------------------------------------------- contracts

def test_client_needs_a_contract_start_date(api_client, test_context, auth_headers):
    headers = auth_headers(test_context["admin"])
    missing = api_client.post("/clients/", headers=headers, json={"company_name": "No Contract Ltd"})
    assert missing.status_code == 422
    no_end = api_client.post("/clients/", headers=headers, json={
        "company_name": "Fixed Ltd", "contract_type": "FIXED_TERM", "contract_start": "2026-04-01"})
    assert no_end.status_code == 422
    assert no_end.json()["detail"] == "A fixed-term contract needs an end date."
    backwards = api_client.post("/clients/", headers=headers, json={
        "company_name": "Fixed Ltd", "contract_type": "FIXED_TERM", "contract_start": "2026-04-01", "contract_end": "2026-03-01"})
    assert backwards.status_code == 422


def test_full_time_contract_ignores_end_date(api_client, test_context, auth_headers):
    response = api_client.post("/clients/", headers=auth_headers(test_context["admin"]), json={
        "company_name": "Ongoing Ltd", "contract_type": "FULL_TIME", "contract_start": "2026-04-01",
        "contract_end": "2027-03-31", "gstin": "29abcde1234f1z5"})
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["contract_end"] is None
    assert data["gstin"] == "29ABCDE1234F1Z5"


def test_switching_to_fixed_term_needs_an_end_date(api_client, test_context, auth_headers):
    headers = auth_headers(test_context["admin"])
    client_id = api_client.post("/clients/", headers=headers, json={"company_name": "Switch Ltd", **FULL_TIME}).json()["id"]
    assert api_client.patch(f"/clients/{client_id}", headers=headers, json={"contract_type": "FIXED_TERM"}).status_code == 422
    ok = api_client.patch(f"/clients/{client_id}", headers=headers,
                          json={"contract_type": "FIXED_TERM", "contract_end": "2027-03-31"})
    assert ok.status_code == 200
    assert ok.json()["contract_end"] == "2027-03-31"


def test_contacts_can_be_spoc_finance_or_manager(api_client, test_context, auth_headers):
    response = api_client.post("/clients/", headers=auth_headers(test_context["admin"]), json={
        "company_name": "Contacts Ltd", **FULL_TIME,
        "contacts": [
            {"contact_type": "SPOC", "name": "Asha", "designation": "TA Lead", "email": "asha@contacts.com", "is_primary": True},
            {"contact_type": "FINANCE", "name": "Ravi", "email": "accounts@contacts.com"},
            {"contact_type": "MANAGER", "name": "Meera", "designation": "Engineering Manager"},
        ]})
    assert response.status_code == 201, response.text
    assert sorted(c["contact_type"] for c in response.json()["contacts"]) == ["FINANCE", "MANAGER", "SPOC"]
    assert {c["name"]: c["designation"] for c in response.json()["contacts"]}["Meera"] == "Engineering Manager"


def test_partner_needs_a_contract(api_client, boss, auth_headers):
    headers = auth_headers(boss)
    assert api_client.post("/vendors", headers=headers, json={"name": "Talent Co"}).status_code == 422
    created = api_client.post("/vendors", headers=headers, json={"name": "Talent Co", **FULL_TIME})
    assert created.status_code == 201, created.text
    vendor_id = created.json()["id"]
    edited = api_client.patch(f"/vendors/{vendor_id}", headers=headers,
                              json={"contract_type": "FIXED_TERM", "contract_end": "2027-03-31"})
    assert edited.status_code == 200
    assert edited.json()["contract_end"] == "2027-03-31"


# ---------------------------------------------------------------- agreement

def _agreement_docx() -> bytes:
    document = Document()
    for text in [
        "RECRUITMENT SERVICES AGREEMENT",
        "This Agreement is entered into on 1st April 2026 between DM&I Technologies Private Limited and "
        "Acme Software Private Limited, having its registered office at 12 MG Road, Bengaluru 560001 "
        "(hereinafter the Client).",
        "GSTIN of the Client: 29AABCA1234B1Z5",
        "Term: This agreement shall remain valid for a period of 12 months from the effective date.",
        "Fees: The Client shall pay a professional fee of 8.33% of the annual CTC of each candidate who joins.",
        "Payment: Invoices shall be paid within 30 days of receipt of invoice.",
        "Replacement: If a candidate leaves within 90 days of joining, a free replacement will be provided.",
        "Client SPOC: Name: Asha Rao, TA Lead, asha.rao@acmesoft.com, +91 98765 43210",
        "Finance / Accounts payable: Name: Ravi Kumar, accounts@acmesoft.com",
        "DM&I contact: hiring@dmiteck.com",
    ]:
        document.add_paragraph(text)
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def test_agreement_details_are_read(api_client, test_context, auth_headers):
    response = api_client.post(
        "/clients/agreement/read", headers=auth_headers(test_context["admin"]),
        files={"file": ("Acme agreement.docx", _agreement_docx(),
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["readable"] is True
    assert data["company_name"] == "Acme Software Private Limited"
    assert data["address"].startswith("12 MG Road, Bengaluru")
    assert data["contract_start"] == "2026-04-01"
    assert data["contract_end"] == "2027-04-01"
    assert data["contract_type"] == "FIXED_TERM"
    assert data["fee_percent"] == 8.33
    assert data["payment_terms"] == "Within 30 days of receipt of invoice"
    assert data["replacement_period"] == "90 days"
    assert data["gstin"] == "29AABCA1234B1Z5"
    assert data["pan_number"] == "AABCA1234B"
    emails = {c["email"]: c for c in data["contacts"]}
    assert "hiring@dmiteck.com" not in emails          # our own address is never offered
    assert emails["asha.rao@acmesoft.com"]["contact_type"] == "SPOC"
    assert emails["accounts@acmesoft.com"]["contact_type"] == "FINANCE"


def test_agreement_upload_and_download(api_client, test_context, auth_headers, tmp_path, monkeypatch):
    monkeypatch.setattr("app.clients.AGREEMENT_UPLOAD_DIR", tmp_path)
    headers = auth_headers(test_context["admin"])
    client_id = api_client.post("/clients/", headers=headers, json={"company_name": "Upload Ltd", **FULL_TIME}).json()["id"]
    content = _agreement_docx()
    uploaded = api_client.post(f"/clients/{client_id}/agreement", headers=headers,
                               files={"file": ("signed.docx", content, "application/octet-stream")})
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json()["agreement_file_name"] == "signed.docx"
    downloaded = api_client.get(f"/clients/{client_id}/agreement", headers=headers)
    assert downloaded.status_code == 200
    assert downloaded.content == content
    fake = api_client.post(f"/clients/{client_id}/agreement", headers=headers,
                           files={"file": ("fake.pdf", b"not a pdf", "application/pdf")})
    assert fake.status_code == 422
    assert api_client.get(f"/clients/{client_id}/agreement", headers=auth_headers(test_context["recruiter"])).status_code == 403


# ---------------------------------------------------------------- billing

def _joined(test_db, organization_id, admin_id):
    client = Client(organization_id=organization_id, company_name="Bill Co", fee_percent=10,
                    contract_type="FULL_TIME", payment_terms="Within 30 days")
    client.contacts = [
        ClientContact(contact_type="SPOC", name="Asha", email="asha@bill.co", is_primary=True),
        ClientContact(contact_type="FINANCE", name="Ravi", email="accounts@bill.co"),
        ClientContact(contact_type="MANAGER", name="Meera"),
    ]
    test_db.add(client)
    test_db.flush()
    job = Job(organization_id=organization_id, created_by_user_id=admin_id, title="Data Engineer",
              description="x", location="Pune", client_id=client.id)
    candidate = Candidate(organization_id=organization_id, full_name="Kiran", email="kiran@x.com")
    test_db.add_all([job, candidate])
    test_db.flush()
    item = CandidateSubmission(organization_id=organization_id, candidate_id=candidate.id, job_id=job.id,
                               submitted_by_user_id=admin_id, status="Joined", offered_ctc=1200000)
    test_db.add(item)
    test_db.flush()
    test_db.add(CandidateStatusHistory(submission_id=item.id, old_status="Offer Accepted", new_status="Joined",
                                       changed_by_user_id=admin_id, changed_at=datetime(2026, 11, 2, tzinfo=timezone.utc)))
    test_db.commit()
    return item


def test_billing_lists_joined_candidates_with_contacts(api_client, test_db, test_context, boss, auth_headers):
    item = _joined(test_db, test_context["organization"].id, test_context["admin"].id)
    response = api_client.get("/billing", headers=auth_headers(boss))
    assert response.status_code == 200, response.text
    data = response.json()
    row = data["items"][0]
    assert row["submission_id"] == item.id
    assert row["amount"] == 120000                       # 10% of 12 lakh
    assert row["invoice_status"] == "TO_BILL"
    assert row["joined_at"].startswith("2026-11-02")
    assert [c["contact_type"] for c in row["contacts"]] == ["FINANCE", "SPOC", "MANAGER"]
    assert data["totals"]["TO_BILL"] == {"count": 1, "amount": 120000}


def test_invoice_status_flow(api_client, test_db, test_context, boss, auth_headers):
    item = _joined(test_db, test_context["organization"].id, test_context["admin"].id)
    headers = auth_headers(boss)
    assert api_client.patch(f"/billing/{item.id}", headers=headers, json={"invoice_status": "INVOICED"}).status_code == 422
    invoiced = api_client.patch(f"/billing/{item.id}", headers=headers,
                                json={"invoice_status": "INVOICED", "invoice_number": "DMI/26/014", "invoice_date": "2026-11-05"})
    assert invoiced.status_code == 200, invoiced.text
    assert invoiced.json()["invoice_status"] == "INVOICED"
    paid = api_client.patch(f"/billing/{item.id}", headers=headers, json={"invoice_status": "PAID", "payment_date": "2026-12-01"})
    assert paid.json()["invoice_status"] == "PAID"
    assert paid.json()["payment_date"] == "2026-12-01"
    early = api_client.patch(f"/billing/{item.id}", headers=headers, json={"payment_date": "2026-11-01"})
    assert early.status_code == 422


def test_only_super_admin_sees_billing(api_client, test_context, auth_headers):
    assert api_client.get("/billing", headers=auth_headers(test_context["recruiter"])).status_code == 403
