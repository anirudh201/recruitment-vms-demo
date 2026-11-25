"""organizations: read the LinkedIn follower count automatically (source and check times)

Revision ID: c8e1a5d3b6f2
Revises: b7d2f9a4c1e3
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'c8e1a5d3b6f2'
down_revision: Union[str, Sequence[str], None] = 'b7d2f9a4c1e3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('organizations', sa.Column('linkedin_source', sa.String(length=20), nullable=True))
    op.add_column('organizations', sa.Column('linkedin_checked_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('linkedin_read_at', sa.DateTime(timezone=True), nullable=True))
    # counts saved before this change were typed in by hand
    op.execute("UPDATE organizations SET linkedin_source = 'manual' WHERE linkedin_followers IS NOT NULL")


def downgrade() -> None:
    for column in ('linkedin_read_at', 'linkedin_checked_at', 'linkedin_source'):
        op.drop_column('organizations', column)
