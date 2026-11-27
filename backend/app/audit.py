"""Activity log (who changed what, and when) and a full Excel backup of the database."""
from datetime import date, datetime, timezone
from io import BytesIO

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from openpyxl import Workbook
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db_dependencies import get_db
from app.dependencies import require_permission
from app.models import AuditLog, Base, User

router = APIRouter(prefix="/audit-logs", tags=["Activity log"])

# Never exported: password hashes, and uploaded file bytes (too big for Excel; Neon keeps its own copies).
BACKUP_SKIP_TABLES = {"stored_files"}
BACKUP_SKIP_COLUMNS = {"password_hash"}


def record(db: Session, user: User | None, action: str, summary: str) -> None:
    """Add an activity-log row to the caller's transaction (it is saved with the caller's commit)."""
    if user is None:
        return
    db.add(AuditLog(organization_id=user.organization_id, user_id=user.id, user_email=user.email,
                    action=action, summary=summary[:2000]))


def _super_admin(current_user: User = Depends(require_permission("audit_logs.view"))) -> User:
    if not any(role.name == "Super Admin" for role in current_user.roles):
        raise HTTPException(status_code=403, detail="Only the Super Admin can do this.")
    return current_user


@router.get("")
def list_activity(
    q: str | None = Query(default=None, max_length=200),
    action: str | None = Query(default=None, max_length=60),
    page: int = Query(default=1, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("audit_logs.view")),
):
    page_size = 50
    query = select(AuditLog).where(AuditLog.organization_id == current_user.organization_id)
    if action:
        query = query.where(AuditLog.action == action)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.where(or_(AuditLog.summary.ilike(like), AuditLog.user_email.ilike(like)))
    rows = db.scalars(query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
                      .offset((page - 1) * page_size).limit(page_size + 1)).all()
    return {
        "page": page,
        "has_more": len(rows) > page_size,
        "items": [
            {"id": r.id, "action": r.action, "summary": r.summary, "user_email": r.user_email, "created_at": r.created_at}
            for r in rows[:page_size]
        ],
    }


def _cell(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=None) if value.tzinfo else value  # Excel has no time zones (stored as UTC)
    if isinstance(value, (bytes, bytearray, memoryview)):
        return None
    if value is None or isinstance(value, (str, int, float, bool, date)):
        return value
    return str(value)  # Decimal and anything else


@router.get("/backup")
def download_backup(db: Session = Depends(get_db), current_user: User = Depends(_super_admin)):
    """Every table as one Excel sheet. Uploaded files (CVs, JDs, agreements) are not included."""
    workbook = Workbook()
    workbook.remove(workbook.active)
    for table in Base.metadata.sorted_tables:
        if table.name in BACKUP_SKIP_TABLES:
            continue
        columns = [column for column in table.columns if column.name not in BACKUP_SKIP_COLUMNS]
        sheet = workbook.create_sheet(table.name[:31])
        sheet.append([column.name for column in columns])
        for row in db.execute(select(*columns)).all():
            sheet.append([_cell(value) for value in row])
    record(db, current_user, "backup.download", "Downloaded a full database backup")
    db.commit()
    buffer = BytesIO()
    workbook.save(buffer)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return Response(
        buffer.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="vms-backup-{stamp}.xlsx"'},
    )
