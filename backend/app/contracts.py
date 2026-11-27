"""Contract dates for clients and channel partners (same rules for both).

FULL_TIME  = ongoing contract: start date only (any end date is ignored).
FIXED_TERM = start and end date, end after start.
The start date is always required.
"""
from datetime import date
from typing import Literal

from fastapi import HTTPException

ContractType = Literal["FULL_TIME", "FIXED_TERM"]


def check_contract(contract_type: str | None, start: date | None, end: date | None) -> date | None:
    """Raise a clear 422 if the contract is incomplete; return the end date to store."""
    if contract_type not in ("FULL_TIME", "FIXED_TERM"):
        raise HTTPException(status_code=422, detail="Choose the contract type (Full time or Fixed term).")
    if start is None:
        raise HTTPException(status_code=422, detail="The contract start date is required.")
    if contract_type == "FULL_TIME":
        return None
    if end is None:
        raise HTTPException(status_code=422, detail="A fixed-term contract needs an end date.")
    if end <= start:
        raise HTTPException(status_code=422, detail="The contract end date must be after the start date.")
    return end
