"""contracts (clients and partners), client agreement, contact roles, billing

Revision ID: a1c4e7b2d9f6
Revises: e8b3d6f2a9c5
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'a1c4e7b2d9f6'
down_revision: Union[str, Sequence[str], None] = 'e8b3d6f2a9c5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ('clients', 'vendors'):
        op.add_column(table, sa.Column('contract_type', sa.String(length=20), nullable=True))
        op.add_column(table, sa.Column('contract_start', sa.Date(), nullable=True))
        op.add_column(table, sa.Column('contract_end', sa.Date(), nullable=True))
    op.add_column('clients', sa.Column('gstin', sa.String(length=20), nullable=True))
    op.add_column('clients', sa.Column('pan_number', sa.String(length=10), nullable=True))
    op.add_column('clients', sa.Column('payment_terms', sa.String(length=300), nullable=True))
    op.add_column('clients', sa.Column('replacement_period', sa.String(length=200), nullable=True))
    op.add_column('clients', sa.Column('agreement_file_name', sa.String(length=300), nullable=True))
    op.add_column('clients', sa.Column('agreement_file_path', sa.String(length=500), nullable=True))
    op.add_column('clients', sa.Column('agreement_content_type', sa.String(length=150), nullable=True))
    op.add_column('clients', sa.Column('agreement_uploaded_at', sa.DateTime(timezone=True), nullable=True))

    op.add_column('client_contacts', sa.Column('designation', sa.String(length=200), nullable=True))
    op.drop_constraint(op.f('ck_client_contacts_contact_type_valid'), 'client_contacts', type_='check')
    op.create_check_constraint(
        op.f('ck_client_contacts_contact_type_valid'), 'client_contacts', "contact_type IN ('SPOC', 'HR', 'FINANCE', 'MANAGER', 'OTHER')"
    )

    op.add_column('candidate_submissions', sa.Column(
        'invoice_status', sa.String(length=20), server_default=sa.text("'TO_BILL'"), nullable=False))
    op.add_column('candidate_submissions', sa.Column('invoice_number', sa.String(length=60), nullable=True))
    op.add_column('candidate_submissions', sa.Column('invoice_date', sa.Date(), nullable=True))
    op.add_column('candidate_submissions', sa.Column('payment_date', sa.Date(), nullable=True))
    op.add_column('candidate_submissions', sa.Column('billing_note', sa.Text(), nullable=True))


def downgrade() -> None:
    for column in ('billing_note', 'payment_date', 'invoice_date', 'invoice_number', 'invoice_status'):
        op.drop_column('candidate_submissions', column)
    op.execute("UPDATE client_contacts SET contact_type = 'OTHER' WHERE contact_type IN ('SPOC', 'MANAGER')")
    op.drop_constraint(op.f('ck_client_contacts_contact_type_valid'), 'client_contacts', type_='check')
    op.create_check_constraint(op.f('ck_client_contacts_contact_type_valid'), 'client_contacts', "contact_type IN ('HR', 'FINANCE', 'OTHER')")
    op.drop_column('client_contacts', 'designation')
    for column in ('agreement_uploaded_at', 'agreement_content_type', 'agreement_file_path', 'agreement_file_name',
                   'replacement_period', 'payment_terms', 'pan_number', 'gstin'):
        op.drop_column('clients', column)
    for table in ('vendors', 'clients'):
        for column in ('contract_end', 'contract_start', 'contract_type'):
            op.drop_column(table, column)
