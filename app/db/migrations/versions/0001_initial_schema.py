"""Initial schema: Phase 1 model plus Phase 2 revisions.

Revision ID: 0001
Revises:
"""
from alembic import op  # noqa: F401
from app.db.base import Base
import app.db.models  # noqa: F401

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Creating from metadata keeps the migration identical to the ORM models,
    # so the schema cannot drift from the code.
    Base.metadata.create_all(bind=op.get_bind())


def downgrade() -> None:
    Base.metadata.drop_all(bind=op.get_bind())
