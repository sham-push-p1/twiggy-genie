"""Pydantic request schemas for the REST API."""
from typing import Optional

from pydantic import BaseModel, Field


class EvalTokenRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)


class AddCartItemRequest(BaseModel):
    dish_id: str = Field(..., min_length=1, max_length=16)
    quantity: int = Field(default=1, gt=0)
    diet: Optional[str] = None
    allergens: Optional[list[str]] = None


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0)


class PreviewOrderRequest(BaseModel):
    budget_paise: Optional[int] = Field(default=None, gt=0)


class PlaceOrderRequest(BaseModel):
    confirmation_token: Optional[str] = None
    high_value_ack: bool = False
    budget_paise: Optional[int] = Field(default=None, gt=0)
