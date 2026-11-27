"""organizations: LinkedIn follower count for the dashboard

Revision ID: b7d2f9a4c1e3
Revises: a1c4e7b2d9f6
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'b7d2f9a4c1e3'
down_revision: Union[str, Sequence[str], None] = 'a1c4e7b2d9f6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('organizations', sa.Column('linkedin_followers', sa.Integer(), nullable=True))
    op.add_column('organizations', sa.Column('linkedin_followers_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('linkedin_previous', sa.Integer(), nullable=True))
    op.add_column('organizations', sa.Column('linkedin_previous_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for column in ('linkedin_previous_at', 'linkedin_previous', 'linkedin_followers_at', 'linkedin_followers'):
        op.drop_column('organizations', column)
