"""Request payload models shared by the HTTP layer."""
from __future__ import annotations

from datetime import date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, field_validator


class ProviderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    kind: str = Field(min_length=1, max_length=80)
    base_url: str = Field(min_length=8, max_length=500)
    model: str = Field(min_length=1, max_length=200)
    role: str = Field(default="Generation", pattern="^(Generation|Embeddings|Both)$")
    api_key: str = Field(min_length=1, max_length=1000)

    @field_validator("base_url")
    @classmethod
    def valid_url(cls, value: str) -> str:
        if not value.startswith(("http://", "https://")):
            raise ValueError("base_url must use http:// or https://")
        return value.rstrip("/")



class ProviderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    base_url: str | None = Field(default=None, min_length=8, max_length=500)
    model: str | None = Field(default=None, min_length=1, max_length=200)
    role: str | None = Field(default=None, pattern="^(Generation|Embeddings|Both)$")
    api_key: str | None = Field(default=None, min_length=1, max_length=1000)
    enabled: bool | None = None



class ChatTurn(BaseModel):
    """One earlier message in the conversation, sent back for follow-ups."""

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=20_000)
    top_k: int = Field(default=6, ge=1, le=20)
    stream: bool = False
    model_profile_id: str | None = None
    document_id: str | None = Field(default=None, min_length=1, max_length=128)
    document_ids: list[str] | None = Field(default=None, max_length=64)
    # Restrict retrieval, catalog answers and synthesis to one folder.
    folder_id: str | None = Field(default=None, min_length=1, max_length=128)
    filters: dict[str, Any] | None = None
    disable_cache: bool = False
    # Retrieval strategy chosen per query:
    # - auto: hybrid FTS5/dense plus graph expansion when entity seeds match
    # - hybrid: FTS5/BM25 + dense vectors only
    # - graph: entity graph only (no embedding call)
    # - hybrid_graph: both retrievers fused with reciprocal ranks
    retrieval_mode: Literal["auto", "hybrid", "graph", "hybrid_graph"] = "auto"
    # Earlier turns, oldest first. The client sends only the last few.
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)



class GoldenSetItem(BaseModel):
    question: str = Field(min_length=1, max_length=20_000)
    expected_document_id: str | None = None
    expected_chunk_id: str | None = None



class FeedbackRequest(BaseModel):
    trace_id: str
    rating: int = Field(ge=-1, le=1)
    comment: str | None = Field(default=None, max_length=2000)



class VerifyRequest(BaseModel):
    answer: str = Field(min_length=1, max_length=20_000)
    citation_chunk_ids: list[str] = Field(min_length=1, max_length=20)



class SyncRequest(BaseModel):
    document_id: str | None = None



class IndexCreate(BaseModel):
    embedding: str | None = None
    notes: str | None = None


class FolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)


class FolderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)


class FolderDocumentsUpdate(BaseModel):
    document_ids: list[str] = Field(min_length=1, max_length=500)


DayString = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$", min_length=10, max_length=10)]
NoteColor = Literal["paper", "rose", "sage", "lilac", "sand", "sky", "blush"]
TaskPriority = Literal["high", "med", "low"]
FocusMode = Literal["focus", "short", "long"]


def clean_tags(tags: list[str] | None) -> list[str] | None:
    if tags is None:
        return None
    cleaned: list[str] = []
    for tag in tags:
        text = tag.strip().lstrip("#").strip()
        if text and text not in cleaned:
            cleaned.append(text[:40])
    return cleaned[:30]


class NoteCreate(BaseModel):
    title: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=200_000)
    tags: list[str] = Field(default_factory=list, max_length=30)
    pinned: bool = False
    color: NoteColor = "paper"

    @field_validator("tags")
    @classmethod
    def valid_tags(cls, value: list[str]) -> list[str]:
        return clean_tags(value) or []


class NoteUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=200_000)
    tags: list[str] | None = Field(default=None, max_length=30)
    pinned: bool | None = None
    color: NoteColor | None = None

    @field_validator("tags")
    @classmethod
    def valid_tags(cls, value: list[str] | None) -> list[str] | None:
        return clean_tags(value)


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    done: bool = False
    due_date: DayString | None = None
    priority: TaskPriority = "med"
    tag: str = Field(default="", max_length=40)

    @field_validator("due_date")
    @classmethod
    def valid_due(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    done: bool | None = None
    due_date: DayString | None = None
    priority: TaskPriority | None = None
    tag: str | None = Field(default=None, max_length=40)

    @field_validator("due_date")
    @classmethod
    def valid_due(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value


class FocusSessionCreate(BaseModel):
    mode: FocusMode = "focus"
    minutes: int = Field(ge=1, le=240)
    ended_at: int | None = Field(default=None, ge=0)
    day: DayString | None = None

    @field_validator("day")
    @classmethod
    def valid_day(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value


class HabitCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    color: str = Field(default="#E6EEE7", max_length=32)


class HabitUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    color: str | None = Field(default=None, max_length=32)


class HabitDayUpdate(BaseModel):
    done: bool


class DocumentUpdate(BaseModel):
    folder_id: str | None = Field(default=None, max_length=128)
    title: str | None = Field(default=None, max_length=300)
    subject: str | None = Field(default=None, max_length=200)
    semester: str | None = Field(default=None, max_length=60)
    exam_year: int | None = Field(default=None, ge=1900, le=2100)
    exam_type: str | None = Field(default=None, max_length=80)
    institution: str | None = Field(default=None, max_length=200)
    summary: str | None = Field(default=None, max_length=1000)
