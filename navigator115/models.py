from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, validate_default=True)


class Login(StrictModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)


class NewClient(StrictModel):
    username: str = Field(min_length=3, max_length=100, pattern=r"^[a-zA-Z0-9_.@-]+$")
    name: str = Field(min_length=2, max_length=200)
    password: str = Field(min_length=12, max_length=200)


class Requirement(StrictModel):
    label: str = Field(min_length=2, max_length=500)
    doc_type: Literal["contract", "act", "statement", "explanation", "other"]
    period_from: date | None = None
    period_to: date | None = None
    period_mode: Literal["date", "coverage"] = "date"
    amount: Decimal | None = Field(default=None, ge=0, max_digits=18, decimal_places=2)
    currency: Literal["RUB", "USD", "EUR"] = "RUB"
    inn: str | None = Field(default=None, pattern=r"^(\d{10}|\d{12})$")
    contract_number: str | None = Field(default=None, max_length=100)
    operation_id: str | None = Field(default=None, max_length=64)
    required: bool = True

    @model_validator(mode="after")
    def check_period(self):
        if bool(self.period_from) != bool(self.period_to):
            raise ValueError("Укажите обе границы периода")
        if self.period_from and self.period_to < self.period_from:
            raise ValueError("Конец периода раньше начала")
        return self


class CaseDetails(StrictModel):
    title: str = Field(min_length=3, max_length=200)
    scenario: Literal["doc_request", "operation_refusal", "remote_access_restriction", "fz161_restriction"] = "doc_request"
    mode: Literal["manual", "assisted"] = "assisted"
    legal_basis: str = Field(min_length=3, max_length=500)
    channel: str = Field(min_length=3, max_length=300)
    deadline: date


class CaseInput(CaseDetails):
    client_id: str = Field(min_length=1, max_length=64)
    requirements: list[Requirement] = Field(min_length=1, max_length=30)


class TextInput(StrictModel):
    text: str = Field(min_length=1, max_length=20000)


class Transition(StrictModel):
    status: Literal["sent", "submitted", "needs_info", "closed", "in_progress"]
    text: str = Field(default="", max_length=5000)
    policy_ack: bool = False
    expected_revision: int | None = Field(default=None, ge=1)


class Comment(StrictModel):
    text: str = Field(min_length=1, max_length=5000)
    internal: bool = False


class Review(StrictModel):
    status: Literal["matched", "missing", "mismatch", "review"]
    comment: str = Field(min_length=3, max_length=2000)
    expected_revision: int = Field(ge=1)


class Link(StrictModel):
    operation_id: str = Field(min_length=1, max_length=64)


class Heartbeat(StrictModel):
    active: bool = True


class DocType(StrictModel):
    doc_type: Literal["contract", "act", "statement", "explanation", "other"]
    comment: str = Field(min_length=3, max_length=2000)


class Finance(StrictModel):
    annual_cases: int = Field(default=0, ge=0, le=10000000)
    hourly_cost: Decimal | None = Field(default=None, ge=0, le=1000000)
    baseline_minutes: Decimal | None = Field(default=None, ge=0, le=100000)
    assisted_minutes: Decimal | None = Field(default=None, ge=0, le=100000)
    use_assumptions: bool = False
    license: Decimal = Field(default=0, ge=0, le=1000000000)
    infrastructure: Decimal = Field(default=0, ge=0, le=1000000000)
    internal_support: Decimal = Field(default=0, ge=0, le=1000000000)
    integration: Decimal = Field(default=0, ge=0, le=1000000000)
    equipment: Decimal = Field(default=0, ge=0, le=1000000000)
    vendor_support: Decimal | None = Field(default=None, ge=0, le=1000000000)
    vendor_core_share: Decimal | None = Field(default=None, ge=0, le=1000000000)
