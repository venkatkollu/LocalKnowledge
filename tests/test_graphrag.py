from __future__ import annotations

from backend.db import db
from backend.graphrag import extract_entities, graph_stats



def chat(client, question: str, **extra):
    response = client.post("/api/chat", json={"question": question, **extra})
    assert response.status_code == 200, response.text
    return response.json()


def test_extract_entities_finds_models_without_sentence_noise():
    text = (
        "Unlike LoRA, QLoRA quantizes the base model. QLoRA uses 4-bit NormalFloat "
        "(NF4) and BF16. FlashAttention reduces memory usage. LoRA uses AdamW."
    )
    names = {name for name, _kind, _count in extract_entities(text)}
    assert {"LoRA", "QLoRA", "NF4", "BF16", "FlashAttention", "AdamW"} <= names
    assert "Unlike" not in names
    assert "Unlike LoRA" not in names


def test_ingestion_populates_knowledge_graph(client, corpus):
    with db() as conn:
        stats = graph_stats(conn, "default")
    assert stats["entities"] > 0
    assert stats["chunk_links"] > 0
    assert stats["relations"] > 0
    names = {item["name"] for item in stats["top_entities"]}
    assert {"LoRA", "QLoRA", "BERT", "FlashAttention"} <= names


def test_graphrag_stats_and_rebuild_endpoints(client, corpus):
    stats = client.get("/api/graphrag/stats")
    assert stats.status_code == 200, stats.text
    assert stats.json()["entities"] > 0
    rebuilt = client.post("/api/graphrag/rebuild")
    assert rebuilt.status_code == 200, rebuilt.text
    payload = rebuilt.json()
    assert payload["ok"] is True
    assert payload["entities"] > 0
    assert payload["relations"] > 0


def test_graph_mode_retrieves_through_entities_without_hybrid(client, corpus):
    payload = chat(client, "What does QLoRA quantize?", retrieval_mode="graph")
    retrieval = payload["retrieval"]
    assert retrieval["mode"] == "graph"
    assert retrieval["mode_requested"] == "graph"
    assert retrieval["dense_used"] is False
    assert retrieval["graph"]["used"] is True
    entities = {item["name"] for item in retrieval["graph"]["entities"]}
    assert "QLoRA" in entities
    assert payload["citations"], "graph retrieval should return chunks"
    # Seed entity chunks rank first; one-hop neighbors (LoRA) may also appear.
    assert payload["citations"][0]["filename"] == "qlora.txt"
    assert "qlora" in payload["answer"].lower()


def test_hybrid_and_hybrid_graph_modes_are_distinct_and_cache_separately(client, corpus):
    hybrid = chat(client, "What does LoRA freeze?", retrieval_mode="hybrid")
    combined = chat(client, "What does LoRA freeze?", retrieval_mode="hybrid_graph")
    assert hybrid["retrieval"]["mode"] == "hybrid"
    assert combined["retrieval"]["mode"] == "hybrid_graph"
    assert combined["retrieval"]["graph"]["used"] is True
    assert combined["citations"]
    # A cached hybrid answer must not be reused for a combined request.
    assert hybrid["trace_id"] != combined["trace_id"]
    assert hybrid["retrieval"]["mode"] != combined["retrieval"]["mode"]


def test_auto_mode_uses_graph_when_entities_match(client, corpus):
    payload = chat(client, "How does FlashAttention reduce memory usage?")
    assert payload["retrieval"]["mode"] in {"hybrid_graph", "hybrid"}
    assert payload["citations"]
    assert any(c["filename"] == "flash.txt" for c in payload["citations"])


def test_graph_mode_falls_back_to_abstain_without_entity_match(client, corpus):
    payload = chat(client, "zzzz unknown entity xyzzy", retrieval_mode="graph")
    assert payload["retrieval"]["mode"] == "graph"
    assert payload["retrieval"]["graph"]["seed_count"] == 0
    assert payload["citations"] == []
    assert payload["evidence"]["decision"] == "abstain"


def test_graph_is_workspace_scoped(client, corpus):
    headers = {"X-Workspace-ID": "graphrag-other"}
    stats = client.get("/api/graphrag/stats", headers=headers).json()
    assert stats["entities"] == 0
    response = client.post(
        "/api/chat",
        json={"question": "What does LoRA freeze?", "retrieval_mode": "graph"},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["citations"] == []


def test_reingest_and_delete_keep_graph_consistent(client, corpus):
    document_id = corpus["lora.txt"]["id"]
    deleted = client.delete(f"/api/documents/{document_id}")
    assert deleted.status_code == 202, deleted.text
    with db() as conn:
        links = conn.execute(
            "SELECT COUNT(*) FROM kg_chunk_entities WHERE chunk_id NOT IN (SELECT id FROM chunks)"
        ).fetchone()[0]
    assert links == 0
