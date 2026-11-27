
import os
import threading
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db_dependencies import get_db
from app.dependencies import get_current_user, require_permission
from app.models import User
from app.notify import send_email
from app.security import (
    JWT_ALGORITHM, JWT_SECRET_KEY,
    create_access_token, hash_password, password_fingerprint, verify_password,
)


router = APIRouter(prefix="/auth", tags=["Authentication"])


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=12)


class MessageResponse(BaseModel):
    message: str


def _send_reset_email(recipient: str, reset_link: str) -> None:
    """Send a password-reset link using SMTP settings from environment."""
    send_email(
        recipient,
        "Reset your Recruitment VMS password",
        "We received a request to reset your Recruitment VMS password.\n\n"
        f"Open this link within 30 minutes to set a new password: {reset_link}\n\n"
        "If you did not request this, you can ignore this email.",
    )


# Sign-in lockout: after MAX_FAILED_LOGINS wrong passwords for one email, refuse it for LOCKOUT.
# shortcut: kept in memory, so it resets on restart and is per server process; move to the database
# if the API ever runs on more than one instance.
MAX_FAILED_LOGINS = 5
LOCKOUT = timedelta(minutes=15)
_failed_logins: dict[str, tuple[int, datetime]] = {}  # email -> (failures, first failure or lock start)
_failed_lock = threading.Lock()


def _locked_minutes(email: str, now: datetime) -> int:
    with _failed_lock:
        failures, since = _failed_logins.get(email, (0, now))
        if now - since >= LOCKOUT:
            _failed_logins.pop(email, None)
            return 0
        if failures < MAX_FAILED_LOGINS:
            return 0
        return max(1, int((since + LOCKOUT - now).total_seconds() // 60) + 1)


def clear_failed_logins(email: str) -> None:
    with _failed_lock:
        _failed_logins.pop(email, None)


def _note_failed_login(email: str, now: datetime) -> bool:
    """Count a wrong password; True when this one locks the account."""
    with _failed_lock:
        failures, since = _failed_logins.get(email, (0, now))
        if now - since >= LOCKOUT:
            failures, since = 0, now
        failures += 1
        # the lock lasts LOCKOUT from the attempt that triggered it
        _failed_logins[email] = (failures, now if failures == MAX_FAILED_LOGINS else since)
        return failures == MAX_FAILED_LOGINS


@router.post("/forgot-password", response_model=MessageResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    """Email a time-limited reset link without disclosing whether an account exists."""
    generic_message = "If an account exists for that email, a password-reset link has been sent."
    normalized_email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_active:
        return MessageResponse(message=generic_message)

    now = datetime.now(timezone.utc)
    reset_token = jwt.encode(
        {"sub": str(user.id), "purpose": "password_reset", "pwd": password_fingerprint(user.password_hash),
         "iat": now, "exp": now + timedelta(minutes=30)},
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM,
    )
    frontend_reset_url = os.getenv("FRONTEND_RESET_URL", "http://localhost:5173/").strip()
    separator = "&" if "?" in frontend_reset_url else "?"
    reset_link = f"{frontend_reset_url}{separator}reset_token={reset_token}"
    try:
        _send_reset_email(normalized_email, reset_link)
    except Exception as exc:
        # Keep account-existence details out of the API response/log message.
        print(f"Password reset email delivery failed: {type(exc).__name__}: {exc}")
        raise HTTPException(status_code=503, detail="Password reset email is temporarily unavailable. Contact your administrator.") from exc
    return MessageResponse(message=generic_message)


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    if len(payload.new_password) < 12 or not payload.new_password.strip():
        raise HTTPException(status_code=422, detail="Password must contain at least 12 characters.")
    try:
        claims = jwt.decode(payload.token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        if claims.get("purpose") != "password_reset" or not claims.get("sub"):
            raise jwt.InvalidTokenError("Invalid reset token purpose")
        user_id = int(claims["sub"])
    except (jwt.PyJWTError, ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="This password-reset link is invalid or expired. Request a new link.") from exc

    user = db.get(User, user_id)
    # The link is tied to the password it was issued for, so it works once only.
    if user is None or not user.is_active or claims.get("pwd") != password_fingerprint(user.password_hash):
        raise HTTPException(status_code=400, detail="This password-reset link is invalid or expired. Request a new link.")
    user.password_hash = hash_password(payload.new_password)
    db.add(user)
    db.commit()
    return MessageResponse(message="Password reset successfully. You can now sign in with your new password.")

@router.post("/login", response_model=TokenResponse)
def login(
    credentials: LoginRequest,
    db: Session = Depends(get_db),
):

    normalized_email = str(credentials.email).strip().lower()
    now = datetime.now(timezone.utc)
    minutes = _locked_minutes(normalized_email, now)
    if minutes:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many wrong passwords. Try again in {minutes} minute{'s' if minutes != 1 else ''}, or use Forgot password.",
        )

    user = db.scalar(
        select(User).where(User.email == normalized_email)
    )

    if user is None or not verify_password(
        credentials.password,
        user.password_hash,
    ):
        if _note_failed_login(normalized_email, now) and user is not None:
            from app.audit import record
            record(db, user, "login.locked", f"Sign-in locked for 15 minutes after {MAX_FAILED_LOGINS} wrong passwords: {user.email}")
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )

    from app.partner_access import company_access_blocked

    blocked = company_access_blocked(user)
    if blocked:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=blocked)

    clear_failed_logins(normalized_email)
    user.last_login_at = now
    db.commit()

    access_token = create_access_token(user.id)

    return TokenResponse(access_token=access_token)


@router.get("/me")
def read_current_user(
    current_user: User = Depends(get_current_user),
):
    from app.partner_access import is_client_user, is_partner_user, permission_codes

    roles = sorted(role.name for role in current_user.roles)
    if "Super Admin" in roles:
        user_type = "super_admin"
    elif is_client_user(current_user):
        user_type = "client"
    elif is_partner_user(current_user):
        user_type = "partner"
    elif "Recruiter" in roles:
        user_type = "recruiter"
    else:
        user_type = "staff"
    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "phone": current_user.phone,
        "job_title": current_user.job_title,
        "created_at": current_user.created_at,
        "last_login_at": current_user.last_login_at,
        "is_active": current_user.is_active,
        "organization_id": current_user.organization_id,
        "roles": roles,
        "permissions": sorted(permission_codes(current_user)),
        "user_type": user_type,
        "vendor_id": current_user.vendor_id,
        "vendor_name": current_user.vendor.name if current_user.vendor is not None else None,
        "client_id": current_user.client_id,
        "client_name": current_user.client.company_name if current_user.client is not None else None,
    }


@router.get("/test-admin-permission")
def test_admin_permission(
    current_user: User = Depends(require_permission("users.manage")),
):
    return {
        "message": "Permission granted",
        "user_id": current_user.id,
        "email": current_user.email,
    }


class ProfileSelfUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    job_title: str | None = None


@router.patch("/me")
def update_my_profile(
    payload: ProfileSelfUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Anyone signed in can edit their own name, phone and designation (not email or role)."""
    from app.partner_access import clean_profile_text

    limits = {"full_name": ("Full name", 200), "phone": ("Phone", 30), "job_title": ("Designation", 120)}
    try:
        for field, value in payload.model_dump(exclude_unset=True).items():
            label, limit = limits[field]
            setattr(current_user, field, clean_profile_text(value, label, limit))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.commit()
    db.refresh(current_user)
    return read_current_user(current_user)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=12)


@router.post("/change-password", response_model=MessageResponse)
def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Your current password is incorrect.")
    if not payload.new_password.strip():
        raise HTTPException(status_code=422, detail="The new password cannot be only spaces.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=422, detail="Choose a new password that is different from the current one.")
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return MessageResponse(message="Your password has been changed.")
