"""Request payload models shared by the HTTP layer."""
from __future__ import annotations

from typing import Any, Literal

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
