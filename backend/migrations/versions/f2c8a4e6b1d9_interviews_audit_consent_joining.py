"""interviews, activity log, candidate consent, joining dates

Revision ID: f2c8a4e6b1d9
Revises: d9f3b6c2e8a1
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'f2c8a4e6b1d9'
down_revision: Union[str, Sequence[str], None] = 'd9f3b6c2e8a1'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('candidates', sa.Column('consent_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('candidate_submissions', sa.Column('expected_joining_date', sa.Date(), nullable=True))
    op.add_column('candidate_submissions', sa.Column('joining_date', sa.Date(), nullable=True))
    op.create_table(
        'interviews',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('submission_id', sa.Integer(), sa.ForeignKey('candidate_submissions.id', ondelete='CASCADE'), nullable=False),
        sa.Column('scheduled_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('round', sa.String(length=100), nullable=False),
        sa.Column('mode', sa.String(length=20), nullable=False),
        sa.Column('interviewer', sa.String(length=200), nullable=True),
        sa.Column('location', sa.String(length=500), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_by_user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index('ix_interviews_submission_id', 'interviews', ['submission_id'])
    op.create_index('ix_interviews_scheduled_at', 'interviews', ['scheduled_at'])
    op.create_table(
        'audit_logs',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('organization_id', sa.Integer(), sa.ForeignKey('organizations.id', ondelete='CASCADE'), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('user_email', sa.String(length=320), nullable=True),
        sa.Column('action', sa.String(length=60), nullable=False),
        sa.Column('summary', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    for column in ('organization_id', 'user_id', 'action', 'created_at'):
        op.create_index(f'ix_audit_logs_{column}', 'audit_logs', [column])
    # Existing joined candidates: use the date they were moved to Joined as the joining date.
    op.execute(
        "UPDATE candidate_submissions s SET joining_date = h.joined::date FROM ("
        " SELECT submission_id, MIN(changed_at) AS joined FROM candidate_status_history"
        " WHERE new_status = 'Joined' GROUP BY submission_id) h"
        " WHERE s.id = h.submission_id AND s.status = 'Joined'"
    )


def downgrade() -> None:
    op.drop_table('audit_logs')
    op.drop_table('interviews')
    op.drop_column('candidate_submissions', 'joining_date')
    op.drop_column('candidate_submissions', 'expected_joining_date')
    op.drop_column('candidates', 'consent_at')
