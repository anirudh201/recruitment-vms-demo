"""roles: Talent Acquisition Specialists (Recruiter role) can submit candidates

Revision ID: d2f6b8c4a7e1
Revises: c8e1a5d3b6f2
"""
from typing import Sequence, Union

from alembic import op

revision: str = 'd2f6b8c4a7e1'
down_revision: Union[str, Sequence[str], None] = 'c8e1a5d3b6f2'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # make sure the permission exists, then give it to the Recruiter (TAS) role
    op.execute("""
        INSERT INTO permissions (code, description)
        SELECT 'candidates.submit', 'Submit candidates against authorized jobs'
        WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE code = 'candidates.submit')
    """)
    op.execute("""
        INSERT INTO role_permissions (role_id, permission_id)
        SELECT r.id, p.id FROM roles r, permissions p
        WHERE r.name = 'Recruiter' AND p.code = 'candidates.submit'
          AND NOT EXISTS (
              SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
          )
    """)


def downgrade() -> None:
    op.execute("""
        DELETE FROM role_permissions
        WHERE role_id IN (SELECT id FROM roles WHERE name = 'Recruiter')
          AND permission_id IN (SELECT id FROM permissions WHERE code = 'candidates.submit')
    """)
