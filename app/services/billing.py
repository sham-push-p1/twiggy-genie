"""Integer-paise billing and budget rules."""
from dataclasses import dataclass
from typing import Optional

from app.services.errors import ErrorCode, ServiceError

TAX_RATE_PERCENT = 5
DELIVERY_FEE_PAISE = 2500  # Rs 25.00
HIGH_VALUE_THRESHOLD_PAISE = 200000  # Rs 2,000.00


@dataclass(frozen=True)
class Bill:
    subtotal_paise: int
    tax_paise: int
    delivery_paise: int
    total_paise: int

    def to_dict(self) -> dict[str, int]:
        return {
            "subtotal_paise": self.subtotal_paise,
            "tax_paise": self.tax_paise,
            "delivery_paise": self.delivery_paise,
            "total_paise": self.total_paise,
        }


def calculate_bill(subtotal_paise: int) -> Bill:
    """Compute subtotal + 5% tax (rounded half-up) + Rs 25 delivery in integer paise."""
    if subtotal_paise < 0:
        raise ValueError("subtotal_paise must be non-negative")
    tax_paise = (subtotal_paise * TAX_RATE_PERCENT + 50) // 100
    delivery_paise = DELIVERY_FEE_PAISE
    total_paise = subtotal_paise + tax_paise + delivery_paise
    return Bill(
        subtotal_paise=subtotal_paise,
        tax_paise=tax_paise,
        delivery_paise=delivery_paise,
        total_paise=total_paise,
    )


def check_budget(total_paise: int, budget_paise: Optional[int]) -> None:
    """Raise BUDGET_EXCEEDED with the difference when total exceeds budget."""
    if budget_paise is not None and total_paise > budget_paise:
        diff = total_paise - budget_paise
        raise ServiceError(
            ErrorCode.BUDGET_EXCEEDED,
            f"Order total ({total_paise} paise) exceeds budget ({budget_paise} paise) by {diff} paise",
            details={
                "total_paise": total_paise,
                "budget_paise": budget_paise,
                "difference_paise": diff,
            },
        )
