"""Pydantic request schemas for the REST API."""
from typing import Optional

from pydantic import BaseModel, Field


class EvalTokenRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)


class ContractEvalTokenRequest(BaseModel):
    diet: str = Field(default="nonveg")
    allergens: list[str] = Field(default_factory=list)
    city: Optional[str] = Field(default=None, max_length=64)
    budget: Optional[int] = Field(default=None, gt=0)  # rupees


class RegisterRequest(BaseModel):
    address: Optional[str] = Field(default=None, max_length=512)
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=6, max_length=128)
    diet: str = Field(default="nonveg")
    allergens: list[str] = Field(default_factory=list)
    city: Optional[str] = Field(default=None, max_length=64)
    budget_paise: Optional[int] = Field(default=None, gt=0)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=320)
    password: str = Field(..., min_length=1, max_length=128)


class ProfileUpdateRequest(BaseModel):
    address: Optional[str] = Field(default=None, max_length=512)
    diet: Optional[str] = None
    allergens: Optional[list[str]] = None
    city: Optional[str] = Field(default=None, max_length=64)
    budget_paise: Optional[int] = Field(default=None, gt=0)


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


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    pending_confirmation_token: Optional[str] = None
    high_value_ack: bool = False
    budget_paise: Optional[int] = Field(default=None, gt=0)
    last_restaurant_id: Optional[str] = None
    last_dish_id: Optional[str] = None
    suggested_ids: list[str] = Field(default_factory=list, max_length=3)
    previous_eta: Optional[int] = Field(default=None, gt=0)


class PlannerPersonSchema(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    diet: str = Field(default="nonveg")
    allergens: list[str] = Field(default_factory=list)


class GroupPlanRequest(BaseModel):
    total_budget_paise: int = Field(..., gt=0)
    people: list[PlannerPersonSchema] = Field(..., min_length=1, max_length=20)
    city: Optional[str] = Field(default=None, max_length=64)
    restaurant_id: Optional[str] = Field(default=None, max_length=16)
    spice: Optional[str] = Field(default=None, max_length=16)
