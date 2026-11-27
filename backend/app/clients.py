
import os
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field,field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import file_storage
from app.audit import record
from app.agreement_parser import parse_agreement
from app.contracts import ContractType, check_contract
from app.db_dependencies import get_db
from app.dependencies import require_any_permission, require_permission
from app.models import Client, ClientContact, User


router = APIRouter(prefix="/clients", tags=["Client Management"])

# Signed client agreements (kept like JDs: on disk, or in the database when FILE_STORAGE=database)
AGREEMENT_UPLOAD_DIR = Path(
    os.getenv("AGREEMENT_UPLOAD_DIR")
    or Path(__file__).resolve().parent.parent / "uploads" / "agreements"
)
MAX_AGREEMENT_BYTES = 15 * 1024 * 1024
AGREEMENT_TYPES = {
    ".pdf": ("application/pdf", b"%PDF-"),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", b"PK"),
}

# SPOC = day-to-day contact, FINANCE = billing / accounts, MANAGER = hiring or company manager
ContactType = Literal["SPOC", "HR", "FINANCE", "MANAGER", "OTHER"]


class ClientContactCreate(BaseModel):
    contact_type: ContactType
    name: str = Field(min_length=1, max_length=200)
    designation: str | None = Field(default=None, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=30)
    is_primary: bool = False



class ClientContactUpdate(BaseModel):
    contact_type: ContactType | None = None
    name: str | None = Field(default=None, min_length=1, max_length=200)
    designation: str | None = Field(default=None, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=30)
    is_primary: bool | None = None

    @field_validator("contact_type")
    @classmethod
    def contact_type_cannot_be_null_when_provided(cls, value):
        if value is None:
            raise ValueError("contact_type cannot be null")
        return value


class ClientCreate(BaseModel):
    company_name: str = Field(min_length=1, max_length=200)
    address: str | None = None
    notes: str | None = None
    # % of the hire's annual CTC; empty = the default (8.33%)
    fee_percent: float | None = Field(default=None, gt=0, le=100)
    contract_type: ContractType
    contract_start: date
    contract_end: date | None = None
    gstin: str | None = Field(default=None, max_length=20)
    pan_number: str | None = Field(default=None, max_length=10)
    payment_terms: str | None = Field(default=None, max_length=300)
    replacement_period: str | None = Field(default=None, max_length=200)
    contacts: list[ClientContactCreate] = Field(default_factory=list)


class ClientUpdate(BaseModel):
    company_name: str | None = Field(default=None, min_length=1, max_length=200)
    address: str | None = None
    notes: str | None = None
    fee_percent: float | None = Field(default=None, gt=0, le=100)
    contract_type: ContractType | None = None
    contract_start: date | None = None
    contract_end: date | None = None
    gstin: str | None = Field(default=None, max_length=20)
    pan_number: str | None = Field(default=None, max_length=10)
    payment_terms: str | None = Field(default=None, max_length=300)
    replacement_period: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None

class ClientContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    contact_type: str
    name: str
    designation: str | None = None
    email: str | None
    phone: str | None
    is_primary: bool
    created_at: datetime


class ClientResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    organization_id: int
    company_name: str
    address: str | None
    notes: str | None
    fee_percent: float | None = None
    contract_type: str | None = None
    contract_start: date | None = None
    contract_end: date | None = None
    gstin: str | None = None
    pan_number: str | None = None
    payment_terms: str | None = None
    replacement_period: str | None = None
    agreement_file_name: str | None = None
    agreement_uploaded_at: datetime | None = None
    is_active: bool
    created_at: datetime
    contacts: list[ClientContactResponse] = Field(default_factory=list)


def _upper_or_none(value: str | None) -> str | None:
    value = (value or "").strip().upper()
    return value or None


def get_client_for_organization(
    db: Session, client_id: int, organization_id: int
) -> Client:
    client = db.scalar(
        select(Client).where(
            Client.id == client_id,
            Client.organization_id == organization_id,
        )
    )
    if client is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client not found",
        )
    return client


@router.post(
    "",
    response_model=ClientResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_client(
    payload: ClientCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    company_name = payload.company_name.strip()
    if not company_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Client company name cannot be empty",
        )

    duplicate = db.scalar(
        select(Client).where(
            Client.organization_id == current_user.organization_id,
            Client.company_name == company_name,
        )
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A client with this company name already exists",
        )

    primary_contacts = sum(1 for contact in payload.contacts if contact.is_primary)
    if primary_contacts > 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only one contact can be marked primary per client",
        )

    contract_end = check_contract(payload.contract_type, payload.contract_start, payload.contract_end)
    client = Client(
        organization_id=current_user.organization_id,
        company_name=company_name,
        address=payload.address,
        notes=payload.notes,
        fee_percent=payload.fee_percent,
        contract_type=payload.contract_type,
        contract_start=payload.contract_start,
        contract_end=contract_end,
        gstin=_upper_or_none(payload.gstin),
        pan_number=_upper_or_none(payload.pan_number),
        payment_terms=(payload.payment_terms or "").strip() or None,
        replacement_period=(payload.replacement_period or "").strip() or None,
        is_active=True,
    )

    for contact_data in payload.contacts:
        contact_name = contact_data.name.strip()
        if not contact_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Contact name cannot be empty",
            )
        client.contacts.append(
            ClientContact(
                contact_type=contact_data.contact_type,
                name=contact_name,
                designation=(contact_data.designation or "").strip() or None,
                email=str(contact_data.email) if contact_data.email else None,
                phone=contact_data.phone,
                is_primary=contact_data.is_primary,
            )
        )

    db.add(client)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(client)
    return client


@router.get("", response_model=list[ClientResponse])
def list_clients(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_permission("clients.manage", "clients.view")),
):
    return db.scalars(
        select(Client)
        .where(Client.organization_id == current_user.organization_id)
        .order_by(Client.id)
    ).all()


@router.get("/{client_id}", response_model=ClientResponse)
def get_client(
    client_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_permission("clients.manage", "clients.view")),
):
    return get_client_for_organization(
        db, client_id, current_user.organization_id
    )

@router.patch("/{client_id}", response_model=ClientResponse)
def update_client(
    client_id: int,
    payload: ClientUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    client = get_client_for_organization(
        db, client_id, current_user.organization_id
    )

    changes = payload.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide at least one field to update",
        )

    if "company_name" in changes:
        company_name = changes["company_name"]
        if company_name is None or not company_name.strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Client company name cannot be empty",
            )

        company_name = company_name.strip()

        duplicate = db.scalar(
            select(Client).where(
                Client.organization_id == current_user.organization_id,
                Client.company_name == company_name,
                Client.id != client_id,
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A client with this company name already exists",
            )

        changes["company_name"] = company_name

    for field in ("gstin", "pan_number"):
        if field in changes:
            changes[field] = _upper_or_none(changes[field])
    if any(field in changes for field in ("contract_type", "contract_start", "contract_end")):
        changes["contract_end"] = check_contract(
            changes.get("contract_type", client.contract_type),
            changes.get("contract_start", client.contract_start),
            changes.get("contract_end", client.contract_end),
        )

    for field, value in changes.items():
        setattr(client, field, value)
    record(db, current_user, "client.update", f"Edited client '{client.company_name}': {', '.join(changes)}")

    db.commit()
    db.refresh(client)
    return client


def _check_agreement(filename: str, content: bytes) -> tuple[str, str]:
    extension = Path(filename).suffix.lower()
    if extension not in AGREEMENT_TYPES:
        raise HTTPException(status_code=415, detail="Upload the agreement as a PDF or Word (DOCX) file.")
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(content) > MAX_AGREEMENT_BYTES:
        raise HTTPException(status_code=413, detail="The agreement must be 15 MB or smaller.")
    content_type, signature = AGREEMENT_TYPES[extension]
    if not content.startswith(signature):
        raise HTTPException(status_code=422, detail="The file content does not match its extension. Please upload the original file.")
    return extension, content_type


@router.post("/agreement/read")
async def read_agreement(
    file: UploadFile = File(...),
    current_user: User = Depends(require_permission("clients.manage")),
):
    """Suggest client details from a signed agreement (nothing is saved)."""
    name = Path(file.filename or "").name
    content = await file.read()
    _check_agreement(name, content)
    try:
        return parse_agreement(name, content)
    except Exception:
        return {"readable": False}


@router.post("/{client_id}/agreement", response_model=ClientResponse)
async def upload_agreement(
    client_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    """Attach (or replace) the client's signed agreement."""
    client = get_client_for_organization(db, client_id, current_user.organization_id)
    original_name = Path(file.filename or "").name
    content = await file.read()
    extension, content_type = _check_agreement(original_name, content)

    stored_name = file_storage.store(db, AGREEMENT_UPLOAD_DIR, extension, content, content_type)
    previous = client.agreement_file_path
    client.agreement_file_name = (original_name or f"Agreement{extension}")[:300]
    client.agreement_file_path = stored_name
    client.agreement_content_type = content_type
    client.agreement_uploaded_at = datetime.now(timezone.utc)
    try:
        db.commit()
    except Exception:
        db.rollback()
        file_storage.discard_new(AGREEMENT_UPLOAD_DIR, stored_name)
        raise
    db.refresh(client)
    if previous:
        file_storage.discard_old(db, AGREEMENT_UPLOAD_DIR, previous)
        db.refresh(client)
    return client


@router.get("/{client_id}/agreement")
def download_agreement(
    client_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    """The client's signed agreement (Super Admin / client managers only)."""
    client = get_client_for_organization(db, client_id, current_user.organization_id)
    if not client.agreement_file_path:
        raise HTTPException(status_code=404, detail="No agreement has been uploaded for this client.")
    response = file_storage.file_response(
        db, AGREEMENT_UPLOAD_DIR, client.agreement_file_path,
        client.agreement_content_type or "application/octet-stream", client.agreement_file_name or "agreement",
    )
    if response is None:
        raise HTTPException(status_code=404, detail="The stored agreement could not be found on the server.")
    return response

@router.post(
    "/{client_id}/contacts",
    response_model=ClientContactResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_client_contact(
    client_id: int,
    payload: ClientContactCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    client = get_client_for_organization(
        db, client_id, current_user.organization_id
    )

    contact_name = payload.name.strip()
    if not contact_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Contact name cannot be empty",
        )

    if payload.is_primary:
        for contact in client.contacts:
            contact.is_primary = False

    contact = ClientContact(
        client_id=client.id,
        contact_type=payload.contact_type,
        name=contact_name,
        designation=(payload.designation or "").strip() or None,
        email=str(payload.email) if payload.email else None,
        phone=payload.phone,
        is_primary=payload.is_primary,
    )

    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


@router.patch(
    "/{client_id}/contacts/{contact_id}",
    response_model=ClientContactResponse,
)
def update_client_contact(
    client_id: int,
    contact_id: int,
    payload: ClientContactUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("clients.manage")),
):
    client = get_client_for_organization(
        db, client_id, current_user.organization_id
    )

    contact = db.scalar(
        select(ClientContact).where(
            ClientContact.id == contact_id,
            ClientContact.client_id == client.id,
        )
    )

    if contact is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Contact not found",
        )

    changes = payload.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide at least one field to update",
        )

    if "name" in changes:
        if changes["name"] is None or not changes["name"].strip():
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Contact name cannot be empty",
            )
        changes["name"] = changes["name"].strip()

    if "email" in changes:
        changes["email"] = (
            str(changes["email"]) if changes["email"] else None
        )

    if changes.get("is_primary") is True:
        for other_contact in client.contacts:
            if other_contact.id != contact.id:
                other_contact.is_primary = False

    for field, value in changes.items():
        setattr(contact, field, value)

    db.commit()
    db.refresh(contact)
    return contact
