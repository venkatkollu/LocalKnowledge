from __future__ import annotations


def _document(client, name: str) -> dict:
    documents = client.get("/api/graph").json()["documents"]
    return next(doc for doc in documents if doc["filename"] == name)


def test_graph_lists_workspace_documents_and_versions(client, corpus):
    response = client.get("/api/graph")
    assert response.status_code == 200, response.text
    payload = response.json()

    assert payload["workspace"]["id"] == "default"
    assert payload["workspace"]["documents"] == len(corpus)
    assert payload["workspace"]["chunks"] >= 1
    assert payload["workspace"]["versions"] >= 1
    assert {doc["filename"] for doc in payload["documents"]} == set(corpus)
    assert payload["chunks"] == []
    assert payload["chunk_total"] == 0

    lora = _document(client, "lora.txt")
    assert lora["versions"], "indexed documents should expose their version rows"
    assert lora["versions"][0]["chunks"] >= 1
    assert all("excerpt" not in version for version in lora["versions"])


def test_graph_expands_one_document_chunks(client, corpus):
    lora = _document(client, "lora.txt")
    response = client.get(
        "/api/graph", params={"document_id": lora["id"], "chunk_limit": 1}
    )
    assert response.status_code == 200, response.text
    payload = response.json()

    assert payload["chunk_total"] >= 1
    assert len(payload["chunks"]) == 1
    chunk = payload["chunks"][0]
    assert chunk["document_id"] == lora["id"]
    assert chunk["excerpt"]
    assert chunk["version"] == lora["versions"][0]["version"]
    # Only the requested document contributes chunks.
    assert payload["workspace"]["documents"] == len(corpus)


def test_graph_chunk_limit_is_honoured(client, corpus):
    lora = _document(client, "lora.txt")
    payload = client.get(
        "/api/graph", params={"document_id": lora["id"], "chunk_limit": 1}
    ).json()
    assert len(payload["chunks"]) <= payload["chunk_total"]
    assert payload["chunk_limit"] == 1


def test_graph_rejects_unknown_document(client, corpus):
    response = client.get("/api/graph", params={"document_id": "does-not-exist"})
    assert response.status_code == 404


def test_graph_is_scoped_to_the_requested_workspace(client, corpus):
    payload = client.get(
        "/api/graph", headers={"X-Workspace-ID": "graph-other"}
    ).json()
    assert payload["workspace"]["id"] == "graph-other"
    assert payload["workspace"]["name"] == "graph-other"
    assert payload["documents"] == []
    assert payload["workspace"]["documents"] == 0
