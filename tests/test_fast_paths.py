from __future__ import annotations

from pathlib import Path

from backend import fastcore, ocr, parsing, providers


def test_fastcore_python_fallback_matches_formula():
    rows = ["[1.0, 0.0]", "[0.0, 1.0]", "not json", "[]", "[1.0, 1.0]"]
    query = [1.0, 0.0]
    expected = [1.0, 0.0, 0.0, 0.0, 0.70710677]
    for result in (
        fastcore.cosine_json(query, rows),
        fastcore._python_cosine_json(query, rows),
    ):
        assert len(result) == len(expected)
        for got, want in zip(result, expected):
            assert abs(got - want) < 1e-4, (result, expected)


def test_fastcore_lexical_overlap_uses_whole_tokens():
    terms = ["lora", "cat"]
    texts = ["LoRA freezes weights; education is different", "cats have whiskers"]
    for result in (
        fastcore.lexical_overlap(terms, texts),
        fastcore._python_lexical_overlap(terms, texts),
    ):
        assert abs(result[0] - 0.5) < 1e-6
        assert result[1] == 0.0


def test_rust_backend_reports_expected_name():
    assert fastcore.backend() in {"rust", "python"}


def test_ocr_engine_can_be_disabled(monkeypatch):
    monkeypatch.setenv("KNOWLEDGEOS_OCR_ENGINE", "none")
    assert ocr.ocr_engine() is None
    assert ocr.ocr_images([b"not-an-image"]) == [""]


def test_pdf_text_uses_pymupdf_when_available(monkeypatch, tmp_path: Path):
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "LoRA freezes the pre-trained weights and trains adapters.")
    pdf = tmp_path / "sample.pdf"
    doc.save(str(pdf))
    doc.close()

    monkeypatch.setenv("KNOWLEDGEOS_OCR_ENGINE", "none")
    monkeypatch.setenv("KNOWLEDGEOS_OCR_MIN_CHARS", "16")
    extracted = parsing.extract_document(pdf, "sample.pdf")
    assert extracted.pages == 1
    assert "LoRA freezes" in extracted.text
    assert extracted.parser.startswith("pymupdf")


def test_embed_texts_batches_ollama_in_one_request(monkeypatch):
    calls: list[dict] = []

    def fake_post(path, payload, timeout=30.0):
        calls.append({"path": path, "payload": payload})
        return {"embeddings": [[0.5, 0.5] for _ in payload["input"]]}

    monkeypatch.setattr(providers, "ensure_ollama_available", lambda: None)
    monkeypatch.setattr(providers, "ollama_post", fake_post)
    vectors = providers.ollama_embed_texts(["one", "two", "three"])
    assert vectors == [[0.5, 0.5]] * 3
    assert len(calls) == 1
    assert calls[0]["path"] == "/api/embed"
    assert calls[0]["payload"]["input"] == ["one", "two", "three"]


def test_embed_texts_falls_back_to_per_text_when_batch_is_rejected(monkeypatch):
    calls: list[str] = []

    def fake_post(path, payload, timeout=30.0):
        calls.append(path)
        raise RuntimeError("batch not supported")

    monkeypatch.setattr(providers, "ensure_ollama_available", lambda: None)
    monkeypatch.setattr(providers, "ollama_post", fake_post)
    monkeypatch.setattr(providers, "ollama_embed_text", lambda text: [1.0, 0.0])
    vectors = providers.ollama_embed_texts(["one", "two"])
    assert vectors == [[1.0, 0.0], [1.0, 0.0]]
    assert len(calls) == 1
