"""Folders, automatic paper metadata, folder-scoped chat and OCR for slides."""
from __future__ import annotations

import io

import pytest

from conftest import chat


def upload(client, name, data: bytes, mime="application/octet-stream", folder_id: str | None = None):
    url = "/api/documents" + (f"?folder_id={folder_id}" if folder_id else "")
    response = client.post(url, files={"files": (name, io.BytesIO(data), mime)})
    assert response.status_code == 200, response.text
    assert name in response.json()["accepted"], response.json()
    return next(
        d for d in client.get("/api/documents").json()["documents"] if d["filename"] == name
    )


def create_folder(client, name):
    response = client.post("/api/folders", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["folder"]


def test_folder_crud_move_and_upload_scope(client, corpus):
    folder = create_folder(client, "Previous year papers")
    duplicate = client.post("/api/folders", json={"name": "previous year papers"})
    assert duplicate.status_code == 409

    lora = corpus["lora.txt"]["id"]
    bert = corpus["bert.txt"]["id"]
    moved = client.post(f"/api/folders/{folder['id']}/documents", json={"document_ids": [lora, bert]})
    assert moved.status_code == 200, moved.text
    detail = client.get(f"/api/folders/{folder['id']}").json()
    assert {d["filename"] for d in detail["documents"]} == {"lora.txt", "bert.txt"}

    renamed = client.patch(f"/api/folders/{folder['id']}", json={"name": "PYQs"})
    assert renamed.status_code == 200
    assert renamed.json()["folder"]["name"] == "PYQs"

    # Upload directly into a folder.
    exam_text = b"Subject: Physics\nSemester: III\nMid Semester Examination - I, 2022\nQ1. State Gauss law.\nQ2. Define electric flux.\n"
    uploaded = upload(client, "Physics_Mid1_2022.txt", exam_text, folder_id=folder["id"])
    assert uploaded["folder_id"] == folder["id"]

    # Removing one document unfiles it without deleting it.
    removed = client.delete(f"/api/folders/{folder['id']}/documents/{bert}")
    assert removed.status_code == 200
    detail = client.get(f"/api/folders/{folder['id']}").json()
    assert {d["filename"] for d in detail["documents"]} == {"lora.txt", "Physics_Mid1_2022.txt"}

    # Deleting the folder unfiles the remaining documents.
    deleted = client.delete(f"/api/folders/{folder['id']}")
    assert deleted.status_code == 200
    assert deleted.json()["unfiled_documents"] == 2
    names = {d["filename"] for d in client.get("/api/documents").json()["documents"]}
    assert {"lora.txt", "bert.txt", "Physics_Mid1_2022.txt"} <= names


def test_automatic_paper_metadata_and_manual_edit(client, corpus):
    text = (
        b"DELHI TECHNOLOGICAL UNIVERSITY\n"
        b"Mid Semester Examination - I, November 2022\n"
        b"Subject: Data Structures\n"
        b"Semester: III\n"
        b"Time: 2 Hours    Max Marks: 30\n"
        b"Q1. Explain the time complexity of binary search.\n"
    )
    row = upload(client, "DS_Mid1_2022.txt", text)
    assert row["subject"] == "Data Structures"
    assert row["semester"] == "Semester 3"
    assert row["exam_year"] == 2022
    assert row["exam_type"] == "Mid 1"
    assert row["metadata"]["exam_year"] == 2022
    assert "Mid 1" in row["metadata_label"]

    edited = client.patch(
        f"/api/documents/{row['id']}",
        json={"subject": "Algorithms", "exam_type": "Mid 2"},
    )
    assert edited.status_code == 200, edited.text
    updated = edited.json()["document"]
    assert updated["subject"] == "Algorithms"
    assert updated["exam_type"] == "Mid 2"
    assert updated["metadata_source"] == "manual"


def test_folder_scoped_chat_and_overview(client, corpus):
    papers = create_folder(client, "Previous year papers")
    other = create_folder(client, "Other notes")
    doc_ids = [corpus["lora.txt"]["id"], corpus["bert.txt"]["id"]]
    client.post(f"/api/folders/{papers['id']}/documents", json={"document_ids": doc_ids})
    client.post(f"/api/folders/{other['id']}/documents", json={"document_ids": [corpus["flash.txt"]["id"]]})

    scoped = chat(client, "What optimizer is used?", folder_id=papers["id"])
    assert scoped["retrieval"]["folder_id"] == papers["id"]
    cited = {c["filename"] for c in scoped["citations"]}
    assert cited <= {"lora.txt", "bert.txt"}
    assert "flash.txt" not in cited

    overview = client.get(f"/api/folders/{papers['id']}/overview").json()
    assert "lora.txt" in overview["overview"]
    assert "bert.txt" in overview["overview"]
    assert overview["generated_by"] in {"heuristic", "llm", "cache"}

    workspace_overview = client.get("/api/overview").json()
    assert "lora.txt" in workspace_overview["overview"]


def test_cross_paper_question_synthesis(client):
    papers = create_folder(client, "PYQs")
    docs = [
        (
            "Physics_Mid1_2022.txt",
            b"Subject: Physics\nMid Semester Examination - I, 2022\nQ1. Define electric flux.\nQ2. State Gauss law.\n",
        ),
        (
            "Physics_Mid1_2023.txt",
            b"Subject: Physics\nMid Semester Examination - I, 2023\nQ1. Explain electric potential.\nQ2. Derive the wave equation.\n",
        ),
    ]
    for name, data in docs:
        upload(client, name, data, folder_id=papers["id"])

    response = chat(
        client,
        "Give all the questions from every year, group them by question number.",
        folder_id=papers["id"],
    )
    assert response["retrieval"]["mode"] == "synthesis"
    cited = {c["filename"] for c in response["citations"]}
    assert cited == {"Physics_Mid1_2022.txt", "Physics_Mid1_2023.txt"}
    assert response["answer"]
    assert "electric" in response["answer"].lower()


def test_image_only_pptx_is_ocred(client, corpus):
    from PIL import Image, ImageDraw
    from pptx import Presentation
    from pptx.util import Inches

    from backend.ocr import ocr_engine

    if ocr_engine() is None:
        pytest.skip("No OCR engine installed")

    image = Image.new("RGB", (1400, 400), "white")
    draw = ImageDraw.Draw(image)
    try:
        from PIL import ImageFont

        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 72)
    except Exception:
        font = None
    draw.text((50, 130), "BINARY SEARCH TREE", fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    slide.shapes.add_picture(io.BytesIO(buffer.getvalue()), Inches(1), Inches(1), width=Inches(8))
    deck = io.BytesIO()
    presentation.save(deck)

    row = upload(client, "image_deck.pptx", deck.getvalue())
    assert row["processing_status"] == "synced"
    detail = client.get(f"/api/documents/{row['id']}").json()
    assert "binary" in detail["content"].lower()
    assert row["parser"].startswith("pptx+ocr")
