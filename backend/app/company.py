"""DM&I's own company links for the dashboard ("DM&I Family" card): LinkedIn followers and website.

The follower count is read from DM&I's public LinkedIn company page (the "N followers" line that
LinkedIn shows to everyone). It is checked at most every few hours and saved, so the dashboard
always opens instantly. LinkedIn sometimes refuses requests from servers; then the last saved
count stays on the card, and the Super Admin can still type the number in by hand.
The previous count is kept so the card can show the growth.
"""
import hmac
import html
import os
import re
import threading
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, sessionmaker

from app.db_dependencies import get_db
from app.dependencies import get_current_user
from app.models import Organization, User

router = APIRouter(prefix="/company", tags=["Company"])

LINKEDIN_URL = os.getenv("COMPANY_LINKEDIN_URL", "https://www.linkedin.com/company/dmi-teck/?viewAsMember=true")
# the public (signed-out) version of the same page, which shows the follower count
LINKEDIN_PUBLIC_URL = os.getenv("COMPANY_LINKEDIN_PUBLIC_URL", "https://www.linkedin.com/company/dmi-teck/")
WEBSITE_URL = os.getenv("COMPANY_WEBSITE_URL", "https://www.dmiteck.com")
CHECK_EVERY = timedelta(hours=float(os.getenv("LINKEDIN_CHECK_HOURS", "6")))
BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                  "Chrome/130.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}
FOLLOWERS = re.compile(r"(\d[\d,.]*)\s*([KkMm])?\+?\s+followers", re.IGNORECASE)
_refreshing = threading.Lock()


class FollowersUpdate(BaseModel):
    followers: int = Field(ge=0, le=100_000_000)


def parse_followers(page: str) -> int | None:
    """The follower count written on a LinkedIn company page ("565 followers", "1,204 followers", "2.3K followers")."""
    text = html.unescape(page)
    # prefer the page description ("DM&I Technologies | 565 followers on LinkedIn ..."), then the visible text
    meta = re.search(r'<meta[^>]+(?:name|property)="(?:description|og:description)"[^>]+content="([^"]*)"', text, re.I)
    for source in ([meta.group(1)] if meta else []) + [text]:
        match = FOLLOWERS.search(source)
        if not match:
            continue
        number, unit = match.group(1).replace(",", ""), (match.group(2) or "").lower()
        try:
            value = float(number)
        except ValueError:
            continue
        value *= 1000 if unit == "k" else 1_000_000 if unit == "m" else 1
        return int(round(value))
    return None


def fetch_followers() -> int | None:
    """Read the count from LinkedIn now (None if LinkedIn did not share it)."""
    try:
        response = httpx.get(LINKEDIN_PUBLIC_URL, headers=BROWSER_HEADERS, timeout=10, follow_redirects=True)
    except httpx.HTTPError:
        return None
    if response.status_code != 200 or "authwall" in str(response.url):
        return None
    return parse_followers(response.text)


def _save(organization: Organization, followers: int, source: str) -> None:
    if organization.linkedin_followers is not None and organization.linkedin_followers != followers:
        organization.linkedin_previous = organization.linkedin_followers
        organization.linkedin_previous_at = organization.linkedin_followers_at
    if organization.linkedin_followers != followers or organization.linkedin_followers_at is None:
        organization.linkedin_followers_at = datetime.now(timezone.utc)
    organization.linkedin_followers = followers
    organization.linkedin_source = source


def refresh_from_linkedin(db: Session, organization: Organization) -> bool:
    """Try LinkedIn now; save the count if it was read. True when it worked."""
    organization.linkedin_checked_at = datetime.now(timezone.utc)
    followers = fetch_followers()
    if followers is not None:
        _save(organization, followers, "linkedin")
        organization.linkedin_read_at = organization.linkedin_checked_at
    db.commit()
    db.refresh(organization)
    return followers is not None


def _refresh_in_background(organization_id: int, bind) -> None:
    if not _refreshing.acquire(blocking=False):
        return                                   # another refresh is already running
    try:
        with sessionmaker(bind=bind)() as db:
            organization = db.get(Organization, organization_id)
            if organization is not None:
                refresh_from_linkedin(db, organization)
    finally:
        _refreshing.release()


def _utc(value: datetime | None) -> datetime | None:
    return value if value is None or value.tzinfo else value.replace(tzinfo=timezone.utc)


def _is_super_admin(user: User) -> bool:
    return any(role.name == "Super Admin" for role in user.roles)


def _super_admin(current_user: User = Depends(get_current_user)) -> User:
    if not _is_super_admin(current_user):
        raise HTTPException(status_code=403, detail="Only the Super Admin can change the follower count.")
    return current_user


def _payload(organization: Organization, user: User, refreshed: bool | None = None) -> dict:
    return {
        "linkedin_url": LINKEDIN_URL,
        "website_url": WEBSITE_URL,
        "followers": organization.linkedin_followers,
        "followers_updated_at": organization.linkedin_followers_at,
        "previous_followers": organization.linkedin_previous,
        "previous_updated_at": organization.linkedin_previous_at,
        "source": organization.linkedin_source,              # "linkedin" (read automatically) or "manual"
        "read_from_linkedin_at": organization.linkedin_read_at,
        "checked_at": organization.linkedin_checked_at,
        "refreshed": refreshed,
        "can_update": _is_super_admin(user),
    }


@router.get("/linkedin")
def get_linkedin(
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The saved count (instant), for every login: team, partners and clients all see DM&I's progress. If it was last checked a while ago, LinkedIn is checked again in the background."""
    organization = db.get(Organization, current_user.organization_id)
    checked = _utc(organization.linkedin_checked_at)
    if checked is None or datetime.now(timezone.utc) - checked > CHECK_EVERY:
        background.add_task(_refresh_in_background, organization.id, db.get_bind())
    return _payload(organization, current_user)


@router.post("/linkedin/refresh")
def refresh_linkedin(db: Session = Depends(get_db), current_user: User = Depends(_super_admin)):
    """Read the count from LinkedIn right now."""
    organization = db.get(Organization, current_user.organization_id)
    refreshed = refresh_from_linkedin(db, organization)
    return _payload(organization, current_user, refreshed=refreshed)


@router.put("/linkedin")
def update_linkedin(payload: FollowersUpdate, db: Session = Depends(get_db), current_user: User = Depends(_super_admin)):
    """Type the count in by hand (only if LinkedIn will not share it)."""
    organization = db.get(Organization, current_user.organization_id)
    _save(organization, payload.followers, "manual")
    db.commit()
    db.refresh(organization)
    return _payload(organization, current_user)


@router.post("/linkedin/push")
def push_linkedin(payload: FollowersUpdate, x_linkedin_secret: str = Header(default=""), db: Session = Depends(get_db)):
    """A count read from LinkedIn somewhere LinkedIn does answer (e.g. a PC; see app/push_linkedin.py).
    LinkedIn blocks hosting servers such as Render's, so the server cannot always read it itself."""
    secret = os.getenv("LINKEDIN_PUSH_SECRET", "")
    if not secret or not hmac.compare_digest(x_linkedin_secret, secret):
        raise HTTPException(status_code=403, detail="Wrong or missing LinkedIn push secret")
    now = datetime.now(timezone.utc)
    # shortcut: updates every organization (the demo has one); key it by organization if there are ever several.
    for organization in db.query(Organization).all():
        _save(organization, payload.followers, "linkedin")
        organization.linkedin_read_at = organization.linkedin_checked_at = now
    db.commit()
    return {"followers": payload.followers}
