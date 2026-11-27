
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, EmailStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import record
from app.contracts import ContractType, check_contract
from app.db_dependencies import get_db
from app.dependencies import require_any_permission, require_permission
from app.models import User, Vendor


router = APIRouter(prefix="/vendors", tags=["Vendor Management"])


class VendorCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(default=None, max_length=30)
    contract_type: ContractType
    contract_start: date
    contract_end: date | None = None


class VendorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    organization_id: int
    name: str
    contact_name: str | None
    contact_email: str | None
    contact_phone: str | None
    contract_type: str | None = None
    contract_start: date | None = None
    contract_end: date | None = None
    is_active: bool


@router.post("", response_model=VendorResponse, status_code=status.HTTP_201_CREATED)
def create_vendor(
    payload: VendorCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("vendors.manage")),
):
    vendor = Vendor(
        organization_id=current_user.organization_id,
        name=payload.name.strip(),
        contact_name=payload.contact_name,
        contact_email=str(payload.contact_email) if payload.contact_email else None,
        contact_phone=payload.contact_phone,
        contract_type=payload.contract_type,
        contract_start=payload.contract_start,
        contract_end=check_contract(payload.contract_type, payload.contract_start, payload.contract_end),
        is_active=True,
    )

    if not vendor.name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Vendor name cannot be empty",
        )

    db.add(vendor)
    db.commit()
    db.refresh(vendor)
    return vendor


@router.get("", response_model=list[VendorResponse])
def list_vendors(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_permission("vendors.manage", "vendors.view")),
):
    return db.scalars(
        select(Vendor)
        .where(Vendor.organization_id == current_user.organization_id)
        .order_by(Vendor.id)
    ).all()


class VendorUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    contact_name: str | None = Field(default=None, max_length=200)
    contact_email: EmailStr | None = None
    contact_phone: str | None = Field(default=None, max_length=30)
    contract_type: ContractType | None = None
    contract_start: date | None = None
    contract_end: date | None = None
    is_active: bool | None = None


@router.patch("/{vendor_id}", response_model=VendorResponse)
def update_vendor(
    vendor_id: int,
    payload: VendorUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("vendors.manage")),
):
    """Edit a channel partner, or deactivate / reactivate it.

    A deactivated partner cannot be given new requirements, and its logins cannot sign in.
    Nothing is deleted: its assignments and submitted candidates are kept.
    """
    vendor = db.get(Vendor, vendor_id)
    if vendor is None or vendor.organization_id != current_user.organization_id:
        raise HTTPException(status_code=404, detail="Vendor not found")
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is not None:
        changes["name"] = changes["name"].strip()
        if not changes["name"]:
            raise HTTPException(status_code=422, detail="Vendor name cannot be empty")
    if "contact_email" in changes and changes["contact_email"] is not None:
        changes["contact_email"] = str(changes["contact_email"])
    if any(field in changes for field in ("contract_type", "contract_start", "contract_end")):
        changes["contract_end"] = check_contract(
            changes.get("contract_type", vendor.contract_type),
            changes.get("contract_start", vendor.contract_start),
            changes.get("contract_end", vendor.contract_end),
        )
    for field, value in changes.items():
        if field == "name" and value is None:
            continue
        setattr(vendor, field, value)
    record(db, current_user, "partner.update", f"Edited partner '{vendor.name}': {', '.join(changes)}")
    db.commit()
    db.refresh(vendor)
    return vendor
