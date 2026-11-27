"""Dashboard "DM&I Family" card: LinkedIn follower count (read from the public page) and website."""
import pytest

from app import company
from app.company import parse_followers
from app.models import Organization, Role, User
from app.security import hash_password


def _boss(test_db, test_context):
    role = Role(name="Super Admin")
    user = User(organization_id=test_context["organization"].id, email="boss2@example.com",
                password_hash=hash_password("BossPassword123!"), is_active=True, roles=[role])
    test_db.add(user)
    test_db.commit()
    return user


@pytest.mark.parametrize("page, expected", [
    ('<meta name="description" content="DM&amp;I Technologies | 565 followers on LinkedIn. Built with heart.">', 565),
    ('<h3 class="top-card-layout__first-subline">IT Services · Hyderabad · 1,204 followers</h3>', 1204),
    ('<meta property="og:description" content="Acme | 2.3K followers on LinkedIn">', 2300),
    ("<p>Sign in to see more</p>", None),
])
def test_follower_count_is_read_from_the_page(page, expected):
    assert parse_followers(page) == expected


def test_count_is_read_from_linkedin_and_growth_kept(api_client, test_db, test_context, auth_headers, monkeypatch):
    headers = auth_headers(_boss(test_db, test_context))
    counts = iter([565, 580])
    monkeypatch.setattr(company, "fetch_followers", lambda: next(counts))
    first = api_client.post("/company/linkedin/refresh", headers=headers).json()
    assert first["refreshed"] is True
    assert first["followers"] == 565
    assert first["source"] == "linkedin"
    assert first["linkedin_url"] == "https://www.linkedin.com/company/dmi-teck/?viewAsMember=true"
    assert first["website_url"] == "https://www.dmiteck.com"
    assert "linkedin_insights_url" not in first
    second = api_client.post("/company/linkedin/refresh", headers=headers).json()
    assert (second["followers"], second["previous_followers"]) == (580, 565)


def test_blocked_by_linkedin_keeps_last_count(api_client, test_db, test_context, auth_headers, monkeypatch):
    headers = auth_headers(_boss(test_db, test_context))
    monkeypatch.setattr(company, "fetch_followers", lambda: None)
    assert api_client.put("/company/linkedin", headers=headers, json={"followers": 500}).json()["source"] == "manual"
    result = api_client.post("/company/linkedin/refresh", headers=headers).json()
    assert result["refreshed"] is False
    assert result["followers"] == 500


def test_dashboard_load_checks_linkedin_in_background(api_client, test_db, test_context, auth_headers, monkeypatch):
    monkeypatch.setattr(company, "fetch_followers", lambda: 612)
    headers = auth_headers(test_context["recruiter"])
    first = api_client.get("/company/linkedin", headers=headers).json()
    assert first["can_update"] is False
    test_db.expire_all()
    organization = test_db.get(Organization, test_context["organization"].id)
    assert organization.linkedin_followers == 612        # read by the background check after the response


@pytest.mark.parametrize("who", ["recruiter", "vendor"])
def test_every_login_sees_it_but_only_super_admin_changes_it(api_client, test_context, auth_headers, monkeypatch, who):
    monkeypatch.setattr(company, "fetch_followers", lambda: None)
    headers = auth_headers(test_context[who])
    response = api_client.get("/company/linkedin", headers=headers)
    assert response.status_code == 200
    assert response.json()["can_update"] is False
    assert api_client.put("/company/linkedin", headers=headers, json={"followers": 10}).status_code == 403
    assert api_client.post("/company/linkedin/refresh", headers=headers).status_code == 403
