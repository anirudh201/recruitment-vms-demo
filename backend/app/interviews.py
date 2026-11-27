"""Interview rounds for a submission (date, time, round, mode, interviewer) and the upcoming list."""
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.audit import record
from app.candidates import _is_super_admin, _org_submission
from app.db_dependencies import get_db
from app.dependencies import require_permission
from app.models import CandidateSubmission, Interview, Job, User
from app.partner_access import is_client_user, is_partner_user

router = APIRouter(prefix="/candidates", tags=["Interviews"])


class InterviewCreate(BaseModel):
    scheduled_at: datetime
    round: str = Field(min_length=1, max_length=100)
    mode: Literal["ONLINE", "IN_PERSON", "PHONE"]
    interviewer: str | None = Field(default=None, max_length=200)
    location: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)


def _team_only(current_user: User = Depends(require_permission("candidates.status.update"))) -> User:
    if is_partner_user(current_user) or is_client_user(current_user):
        raise HTTPException(status_code=403, detail="You do not have permission to perform this action")
    return current_user


def _check_owner(item: CandidateSubmission, user: User) -> None:
    if not _is_super_admin(user) and item.job.recruiter_id != user.id:
        raise HTTPException(status_code=403, detail="Only the TAS who owns this job (or the Super Admin) can schedule interviews.")


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _row(interview: Interview) -> dict:
    item = interview.submission
    return {
        "id": interview.id,
        "submission_id": item.id,
        "candidate_name": item.candidate.full_name,
        "job_id": item.job_id,
        "job_title": item.job.title,
        "client_name": item.job.client.company_name if item.job.client else None,
        "scheduled_at": _utc(interview.scheduled_at),
        "round": interview.round,
        "mode": interview.mode,
        "interviewer": interview.interviewer,
        "location": interview.location,
        "notes": interview.notes,
    }


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


@router.get("/submissions/{submission_id}/interviews")
def list_interviews(submission_id: int, db: Session = Depends(get_db), current_user: User = Depends(_team_only)):
    item = _org_submission(db, current_user, submission_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Candidate submission not found")
    return [_row(interview) for interview in item.interviews]


@router.post("/submissions/{submission_id}/interviews", status_code=201)
def schedule_interview(
    submission_id: int,
    payload: InterviewCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_team_only),
):
    item = _org_submission(db, current_user, submission_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Candidate submission not found")
    _check_owner(item, current_user)
    interview = Interview(
        submission_id=item.id, scheduled_at=_utc(payload.scheduled_at), round=payload.round.strip(), mode=payload.mode,
        interviewer=_clean(payload.interviewer), location=_clean(payload.location), notes=_clean(payload.notes),
        created_by_user_id=current_user.id,
    )
    db.add(interview)
    record(db, current_user, "interview.schedule",
           f"Scheduled {interview.round} ({payload.mode.replace('_', ' ').lower()}) for {item.candidate.full_name} "
           f"({item.job.title}) at {interview.scheduled_at:%d %b %Y %H:%M} UTC")
    db.commit()
    db.refresh(interview)
    return _row(interview)


@router.delete("/interviews/{interview_id}")
def cancel_interview(interview_id: int, db: Session = Depends(get_db), current_user: User = Depends(_team_only)):
    interview = db.get(Interview, interview_id)
    item = interview and _org_submission(db, current_user, interview.submission_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Interview not found")
    _check_owner(item, current_user)
    record(db, current_user, "interview.cancel", f"Cancelled {interview.round} for {item.candidate.full_name} ({item.job.title})")
    db.delete(interview)
    db.commit()
    return {"message": "Interview removed."}


@router.get("/interviews/upcoming")
def upcoming_interviews(
    days: int = Query(default=14, ge=1, le=90),
    db: Session = Depends(get_db),
    current_user: User = Depends(_team_only),
):
    """Interviews from the start of today (UTC) for the next `days` days. A TAS sees their own jobs."""
    now = datetime.now(timezone.utc)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    query = (
        select(Interview)
        .join(CandidateSubmission, CandidateSubmission.id == Interview.submission_id)
        .join(Job, Job.id == CandidateSubmission.job_id)
        .options(selectinload(Interview.submission).selectinload(CandidateSubmission.candidate),
                 selectinload(Interview.submission).selectinload(CandidateSubmission.job).selectinload(Job.client))
        .where(CandidateSubmission.organization_id == current_user.organization_id,
               Interview.scheduled_at >= start, Interview.scheduled_at < now + timedelta(days=days))
        .order_by(Interview.scheduled_at)
    )
    if not _is_super_admin(current_user):
        query = query.where(Job.recruiter_id == current_user.id)
    return [_row(interview) for interview in db.scalars(query).all()]
