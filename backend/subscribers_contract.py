"""Frozen API contract for daily-picks email subscribers.

The owner adds trial users' addresses on this machine; nobody can subscribe from
outside. A subscriber receives mail only after confirming, and every mail says how
to unsubscribe. Tokens are never returned by the API: they belong to the recipient.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SubscriberStatus = Literal["pending", "active", "stopped"]
StopReason = Literal["owner", "unsubscribed"]
MAX_SUBSCRIBERS = 50  # keeps one daily send well inside personal SMTP limits
EMAIL_PATTERN = r"^[^@\s]{1,64}@[^@\s]+\.[A-Za-z]{2,24}$"


class SubscriberCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    email: str = Field(pattern=EMAIL_PATTERN, max_length=254, description="试用者的邮箱")
    name: str = Field(default="", max_length=20, description="称呼，用在邮件开头")


class Subscriber(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: int
    email: str
    name: str
    status: SubscriberStatus
    stop_reason: StopReason | None = None
    created_at: datetime
    confirm_sent_at: datetime | None = Field(default=None, description="最近一次发确认邮件")
    confirmed_at: datetime | None = None
    stopped_at: datetime | None = None
    last_sent_at: datetime | None = Field(default=None, description="最近一次成功发出每日优选")
    last_result: str | None = Field(default=None, description="最近一次发信结果")


class SubscriberActionResult(BaseModel):
    """A subscriber after an action, plus what happened to the email it involved."""

    model_config = ConfigDict(extra="forbid")
    subscriber: Subscriber
    email_status: str = Field(description="确认邮件：已发送 / 未配置发信邮箱 / 发送失败原因")


class SubscriberListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    data: list[Subscriber]
    mail_ready: bool = Field(description="是否已配置发信邮箱（SMTP）")
    links_enabled: bool = Field(
        description="是否配置了 LITCHI_PUBLIC_URL；没有时邮件里请对方回复邮件确认或退订"
    )
    schedule_enabled: bool = Field(description="LITCHI_DAILY_DIGEST=1 时每个工作日定时发送")
    schedule_time: str = Field(description="每日发送时间（上海时间）")
    max_subscribers: int = MAX_SUBSCRIBERS
