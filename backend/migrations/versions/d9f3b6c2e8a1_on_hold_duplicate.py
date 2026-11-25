"""candidate submissions: 'On Hold' and 'Duplicate' statuses

Revision ID: d9f3b6c2e8a1
Revises: d2f6b8c4a7e1
"""
from typing import Sequence, Union

from alembic import op

revision: str = 'd9f3b6c2e8a1'
down_revision: Union[str, Sequence[str], None] = 'd2f6b8c4a7e1'
branch_labels = None
depends_on = None

STATUS_CHECK = 'ck_candidate_submissions_candidate_submission_status_valid'
OLD_STATUSES = (
    "'Submitted', 'Screening', 'Shortlisted', 'Sent to Client', 'Interview Scheduled', 'Selected', "
    "'Offer Accepted', 'Joined', 'Rejected', 'Withdrawn', 'Offer Declined'"
)
NEW_STATUSES = (
    "'Submitted', 'Screening', 'Shortlisted', 'Sent to Client', 'On Hold', 'Interview Scheduled', 'Selected', "
    "'Offer Accepted', 'Joined', 'Rejected', 'Duplicate', 'Withdrawn', 'Offer Declined'"
)


def upgrade() -> None:
    op.drop_constraint(op.f(STATUS_CHECK), 'candidate_submissions', type_='check')
    op.create_check_constraint(op.f(STATUS_CHECK), 'candidate_submissions', f"status IN ({NEW_STATUSES})")


def downgrade() -> None:
    # the old list does not know the new statuses: On Hold goes back to Sent to Client, Duplicate to Rejected
    op.execute("UPDATE candidate_submissions SET status = 'Sent to Client' WHERE status = 'On Hold'")
    op.execute("UPDATE candidate_submissions SET status = 'Rejected' WHERE status = 'Duplicate'")
    op.drop_constraint(op.f(STATUS_CHECK), 'candidate_submissions', type_='check')
    op.create_check_constraint(op.f(STATUS_CHECK), 'candidate_submissions', f"status IN ({OLD_STATUSES})")
