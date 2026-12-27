"""Update user_profiles.diet check constraint to veg, nonveg, jain, eggetarian.

Revision ID: 0002_diet_values
Revises: 0001_initial_schema
Create Date: 2026-12-27
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_profile_diet", "user_profiles", type_="check")
    op.execute("UPDATE user_profiles SET diet = 'nonveg' WHERE diet = 'any'")
    op.execute("UPDATE user_profiles SET diet = 'eggetarian' WHERE diet = 'egg'")
    op.create_check_constraint(
        "ck_profile_diet",
        "user_profiles",
        "diet IN ('veg','nonveg','jain','eggetarian')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_profile_diet", "user_profiles", type_="check")
    op.execute("UPDATE user_profiles SET diet = 'any' WHERE diet = 'nonveg'")
    op.execute("UPDATE user_profiles SET diet = 'egg' WHERE diet = 'eggetarian'")
    op.create_check_constraint(
        "ck_profile_diet",
        "user_profiles",
        "diet IN ('any','veg','jain','egg')",
    )
