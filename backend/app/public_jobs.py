"""Public job link: anyone with the link can read an open job and apply with their resume (no sign-in).

The link carries a signature (HMAC with the server secret), so job ids cannot be walked to list every job.
The client's name and the budget are never shown. Applications land on the job as an ordinary
submission from the job's TAS, marked "Applied through the public job link".
"""
import hashlib
import hmac
import threading
import time
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import file_storage, notify
from app.audit import record
from app.candidates import RESUME_TYPES, RESUME_UPLOAD_DIR, _read_resume_upload
from app.db_dependencies import get_db
from app.dependencies import require_permission
from app.models import Candidate, CandidateStatusHistory, CandidateSubmission, Job, User
from app.security import JWT_SECRET_KEY

router = APIRouter(prefix="/public", tags=["Public job link"])
SOURCE_PUBLIC = "Public job link"
APPLY_LIMIT = 5            # applications per address per hour
_recent: dict[str, list[float]] = {}
_recent_lock = threading.Lock()


def job_ref(job_id: int) -> str:
    signature = hmac.new(JWT_SECRET_KEY.encode(), f"public-job:{job_id}".encode(), hashlib.sha256).hexdigest()[:16]
    return f"{job_id}-{signature}"


def _open_job(db: Session, ref: str) -> Job:
    job_id, _, _signature = ref.partition("-")
    job = db.get(Job, int(job_id)) if job_id.isdigit() else None
    if job is None or not hmac.compare_digest(ref, job_ref(job.id)) or job.status != "open" or not job.is_active:
        raise HTTPException(status_code=404, detail="This job is no longer open.")
    return job


def _allow(request: Request) -> bool:
    # shortcut: in memory and keyed on the forwarded address (spoofable); enough to stop casual spam.
    address = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()
    now = time.monotonic()
    with _recent_lock:
        times = [t for t in _recent.get(address, []) if now - t < 3600]
        allowed = len(times) < APPLY_LIMIT
        if allowed:
            times.append(now)
        _recent[address] = times
    return allowed


@router.get("/share/{job_id}")
def share_link(job_id: int, db: Session = Depends(get_db), current_user: User = Depends(require_permission("jobs.manage"))):
    job = db.get(Job, job_id)
    if job is None or job.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Job not found")
    return {"ref": job_ref(job.id), "is_open": job.status == "open" and job.is_active}


@router.get("/jobs/{ref}")
def public_job(ref: str, db: Session = Depends(get_db)):
    job = _open_job(db, ref)
    return {
        "title": job.title, "location": job.location, "work_arrangement": job.work_arrangement,
        "min_experience": job.min_experience, "max_experience": job.max_experience,
        "qualification": job.qualification, "mandatory_skills": job.mandatory_skills,
        "preferred_skills": job.preferred_skills, "description": job.description,
    }


@router.post("/jobs/{ref}/apply", status_code=201)
async def apply(
    ref: str,
    request: Request,
    background: BackgroundTasks,
    full_name: str = Form(min_length=1, max_length=200),
    email: str = Form(max_length=320),
    phone: str = Form(min_length=6, max_length=30),
    total_experience: float | None = Form(default=None, ge=0, le=60),
    current_location: str | None = Form(default=None, max_length=200),
    consent: bool = Form(default=False),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    if not consent:
        raise HTTPException(status_code=422, detail="Please agree to share your details to apply.")
    try:
        email = str(TypeAdapter(EmailStr).validate_python(email.strip())).lower()
    except ValidationError:
        raise HTTPException(status_code=422, detail="Enter a valid email address.") from None
    job = _open_job(db, ref)
    original, extension, content = await _read_resume_upload(file)
    if not _allow(request):
        raise HTTPException(status_code=429, detail="Too many applications from this connection. Please try again later.")
    owner_id = job.recruiter_id or job.created_by_user_id

    candidate = db.scalar(select(Candidate).where(Candidate.organization_id == job.organization_id, Candidate.email == email))
    if candidate is None:
        candidate = Candidate(organization_id=job.organization_id, full_name=full_name.strip(), email=email,
                              phone=phone.strip(), total_experience=total_experience,
                              current_location=(current_location or "").strip() or None, source=SOURCE_PUBLIC)
        db.add(candidate)
        db.flush()
    elif db.scalar(select(CandidateSubmission.id).where(CandidateSubmission.candidate_id == candidate.id,
                                                         CandidateSubmission.job_id == job.id)):
        raise HTTPException(status_code=409, detail="You have already applied for this job.")
    candidate.consent_at = candidate.consent_at or datetime.now(timezone.utc)

    stored = file_storage.store(db, RESUME_UPLOAD_DIR, extension, content, RESUME_TYPES[extension][0])
    note = "Applied through the public job link"
    submission = CandidateSubmission(
        organization_id=job.organization_id, candidate_id=candidate.id, job_id=job.id, vendor_id=None,
        submitted_by_user_id=owner_id, status="Submitted", notes=note,
        resume_file_name=original[:300], resume_file_path=stored, resume_content_type=RESUME_TYPES[extension][0],
    )
    db.add(submission)
    from app.talent import resume_text_of
    candidate.resume_text = candidate.resume_text or resume_text_of(original, content)
    try:
        db.flush()
        db.add(CandidateStatusHistory(submission_id=submission.id, old_status=None, new_status="Submitted",
                                      changed_by_user_id=owner_id, note=note))
        record(db, db.get(User, owner_id), "candidate.apply", f"{candidate.full_name} applied to '{job.title}' through the public link")
        db.commit()
    except Exception:
        db.rollback()
        file_storage.discard_new(RESUME_UPLOAD_DIR, stored)
        raise
    if job.recruiter is not None:
        notify.queue(background, [job.recruiter.email], f"New application for {job.title}",
                     f"{candidate.full_name} applied for {job.title} through the public job link.")
    return {"message": "Thank you. Your application has been received."}
