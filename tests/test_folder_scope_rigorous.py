"""Strict folder scope: a folder chat must only see that folder's chunks."""
from __future__ import annotations

import io

from conftest import chat


def upload(client, name, data: bytes, folder_id: str | None = None):
    url = "/api/documents" + (f"?folder_id={folder_id}" if folder_id else "")
    response = client.post(url, files={"files": (name, io.BytesIO(data), "text/plain")})
    assert response.status_code == 200, response.text
    return next(
        d for d in client.get("/api/documents").json()["documents"] if d["filename"] == name
    )


def create_folder(client, name):
    response = client.post("/api/folders", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["folder"]


def folder_response_names(response, folder_id):
    """Assert every returned candidate and citation comes from the folder."""
    assert response["retrieval"]["folder_id"] == folder_id
    assert response["retrieval"]["filters"]["folder_id"] == folder_id
    names = {item["filename"] for item in response["citations"]}
    names |= {item["filename"] for item in response["retrieval"]["candidates"]}
    return names


def test_folder_chat_only_uses_folder_chunks_in_all_modes(client, corpus):
    inside = create_folder(client, "Inside folder")
    outside = create_folder(client, "Outside folder")
    lora = corpus["lora.txt"]["id"]
    bert = corpus["bert.txt"]["id"]
    flash = corpus["flash.txt"]["id"]
    client.post(f"/api/folders/{inside['id']}/documents", json={"document_ids": [lora, bert]})
    client.post(f"/api/folders/{outside['id']}/documents", json={"document_ids": [flash]})
    inside_names = {"lora.txt", "bert.txt"}

    questions = [
        "What optimizer is used?",
        "How does FlashAttention compute the softmax tiling?",
        "What hidden size and attention heads are used?",
        "Question about paged optimizers and quantized base weights.",
    ]
    for mode in ("auto", "hybrid", "graph", "hybrid_graph"):
        for question in questions:
            response = chat(
                client,
                question,
                folder_id=inside["id"],
                retrieval_mode=mode,
                disable_cache=True,
            )
            names = folder_response_names(response, inside["id"])
            assert names <= inside_names, (mode, question, names)
            assert "flash.txt" not in names
            assert "qlora.txt" not in names
            assert "flash.txt" not in response["answer"]
            assert "qlora.txt" not in response["answer"]
        # The outside folder still finds its own document.
        outside_response = chat(
            client,
            "How does FlashAttention compute the softmax tiling?",
            folder_id=outside["id"],
            retrieval_mode=mode,
            disable_cache=True,
        )
        outside_names = folder_response_names(outside_response, outside["id"])
        assert outside_names <= {"flash.txt"}, (mode, outside_names)


def test_all_folders_sees_chunks_from_every_folder(client, corpus):
    inside = create_folder(client, "Inside folder")
    outside = create_folder(client, "Outside folder")
    client.post(
        f"/api/folders/{inside['id']}/documents",
        json={"document_ids": [corpus["lora.txt"]["id"], corpus["bert.txt"]["id"]]},
    )
    client.post(
        f"/api/folders/{outside['id']}/documents",
        json={"document_ids": [corpus["flash.txt"]["id"]]},
    )

    question = "How does FlashAttention compute the softmax tiling in shared memory?"
    scoped = chat(client, question, folder_id=inside["id"], retrieval_mode="hybrid", disable_cache=True)
    assert "flash.txt" not in {c["filename"] for c in scoped["citations"]}

    unscoped = chat(client, question, retrieval_mode="hybrid", disable_cache=True)
    assert unscoped["retrieval"]["folder_id"] is None
    assert "folder_id" not in unscoped["retrieval"]["filters"]
    assert "flash.txt" in {c["filename"] for c in unscoped["citations"]}

    # Unfiled documents are visible in All folders, never inside a folder.
    qlora = chat(
        client,
        "Question about paged optimizers and quantized base weights.",
        retrieval_mode="hybrid",
        disable_cache=True,
    )
    assert "qlora.txt" in {c["filename"] for c in qlora["citations"]}
    unfiled_scoped = chat(
        client,
        "Question about paged optimizers and quantized base weights.",
        folder_id=inside["id"],
        retrieval_mode="hybrid",
        disable_cache=True,
    )
    assert "qlora.txt" not in {c["filename"] for c in unfiled_scoped["citations"]}


def test_folder_catalog_answers_only_list_that_folder(client, corpus):
    inside = create_folder(client, "Inside folder")
    client.post(
        f"/api/folders/{inside['id']}/documents",
        json={"document_ids": [corpus["lora.txt"]["id"], corpus["bert.txt"]["id"]]},
    )

    counted = chat(
        client,
        "How many documents are in this workspace?",
        folder_id=inside["id"],
        disable_cache=True,
    )
    assert {d["filename"] for d in counted["documents"]} == {"lora.txt", "bert.txt"}
    assert "2" in counted["answer"]
    assert "flash.txt" not in counted["answer"]

    listed = chat(
        client,
        "List all document names",
        folder_id=inside["id"],
        disable_cache=True,
    )
    assert {d["filename"] for d in listed["documents"]} == {"lora.txt", "bert.txt"}
    assert "lora.txt" in listed["answer"] and "bert.txt" in listed["answer"]
    for outside_name in ("flash.txt", "qlora.txt", "empty.txt", "injection.txt"):
        assert outside_name not in listed["answer"]


def test_folder_scope_does_not_leak_a_named_outside_file(client, corpus):
    inside = create_folder(client, "Inside folder")
    client.post(
        f"/api/folders/{inside['id']}/documents",
        json={"document_ids": [corpus["lora.txt"]["id"], corpus["bert.txt"]["id"]]},
    )
    for mode in ("hybrid", "auto", "graph"):
        response = chat(
            client,
            "What does flash.txt say about FlashAttention softmax?",
            folder_id=inside["id"],
            retrieval_mode=mode,
            disable_cache=True,
        )
        names = {c["filename"] for c in response["citations"]}
        assert "flash.txt" not in names, (mode, names)
        assert names <= {"lora.txt", "bert.txt"}, (mode, names)


def test_cache_keeps_folder_and_all_folders_answers_separate(client, corpus):
    inside = create_folder(client, "Inside folder")
    client.post(
        f"/api/folders/{inside['id']}/documents",
        json={"document_ids": [corpus["lora.txt"]["id"], corpus["bert.txt"]["id"]]},
    )
    question = "Question about paged optimizers and quantized base weights."

    # Folder first, then All folders with the same question. The cached folder
    # answer must not be served for the unscoped request.
    inside_first = chat(client, question, folder_id=inside["id"], retrieval_mode="hybrid")
    all_second = chat(client, question, retrieval_mode="hybrid")
    assert all_second["retrieval"]["folder_id"] is None
    assert "folder_id" not in all_second["retrieval"]["filters"]
    assert "qlora.txt" in {c["filename"] for c in all_second["citations"]}
    assert "qlora.txt" not in {c["filename"] for c in inside_first["citations"]}

    # And the other direction: an unscoped cached answer must not appear in a
    # folder request for the same question.
    inside_second = chat(client, question, folder_id=inside["id"], retrieval_mode="hybrid")
    assert inside_second["retrieval"]["folder_id"] == inside["id"]
    assert "qlora.txt" not in {c["filename"] for c in inside_second["citations"]}


def test_moving_documents_updates_folder_scope_immediately(client, corpus):
    inside = create_folder(client, "Inside folder")
    flash = corpus["flash.txt"]["id"]
    client.post(
        f"/api/folders/{inside['id']}/documents",
        json={"document_ids": [corpus["lora.txt"]["id"]]},
    )
    question = "How does FlashAttention compute the softmax tiling in shared memory?"

    before = chat(
        client, question, folder_id=inside["id"], retrieval_mode="hybrid", disable_cache=True
    )
    assert "flash.txt" not in {c["filename"] for c in before["citations"]}

    # Moving a document into the folder must be visible on the next request,
    # even though the dense vector cache was already warm for this folder.
    client.post(f"/api/folders/{inside['id']}/documents", json={"document_ids": [flash]})
    after = chat(
        client, question, folder_id=inside["id"], retrieval_mode="hybrid", disable_cache=True
    )
    assert "flash.txt" in {c["filename"] for c in after["citations"]}

    # Removing it must hide it again at once.
    client.delete(f"/api/folders/{inside['id']}/documents/{flash}")
    removed = chat(
        client, question, folder_id=inside["id"], retrieval_mode="hybrid", disable_cache=True
    )
    assert "flash.txt" not in {c["filename"] for c in removed["citations"]}
