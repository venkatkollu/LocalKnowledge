"""Fast scoring primitives backed by the Rust `localrag_core` extension.

The Rust extension is built from `rust/localrag-core` and installed as the
`localrag_core` Python module. When it is not installed, the same functions
fall back to NumPy (or pure Python) with identical results, so the backend
runs without a Rust toolchain.
"""
from __future__ import annotations

import array
import json
import math
import re
from functools import lru_cache
from typing import Any, Iterable, Sequence

try:  # pragma: no cover - exercised by installed/uninstalled environments
    import localrag_core as _core
except Exception:  # pragma: no cover
    _core = None

_TOKEN_RE = re.compile(r"[a-z0-9_]+")


def backend() -> str:
    """Name of the active compute backend: ``rust`` or ``python``."""
    return "rust" if _core is not None else "python"


def embedding_blob(vector: Sequence[float]) -> bytes:
    """Pack an embedding as little-endian float32 bytes for fast reuse."""
    try:
        import numpy as np
        return np.asarray(vector, dtype="<f4").tobytes()
    except Exception:
        return array.array("f", vector).tobytes()


@lru_cache(maxsize=50_000)
def _parsed_embedding(raw: str) -> tuple[Any, ...] | None:
    """Decode one embedding JSON string once and reuse it across queries."""
    if not raw or raw == "[]":
        return None
    try:
        vector = json.loads(raw)
    except (TypeError, ValueError, json.JSONDecodeError):
        return None
    if not isinstance(vector, list):
        return None
    return tuple(vector)


def _python_cosine_json(query: Sequence[float], embedding_jsons: Sequence[str]) -> list[float]:
    if not query:
        return [0.0] * len(embedding_jsons)
    try:
        import numpy as np
    except Exception:
        np = None
    if np is not None:
        q = np.asarray(query, dtype=np.float32)
        q_norm = float(np.linalg.norm(q))
        if q_norm == 0.0:
            return [0.0] * len(embedding_jsons)
        scores = np.zeros(len(embedding_jsons), dtype=np.float32)
        buckets: dict[int, tuple[list[int], list[tuple[Any, ...]]]] = {}
        for index, raw in enumerate(embedding_jsons):
            vector = _parsed_embedding(raw)
            if vector is None or len(vector) != len(query):
                continue
            buckets.setdefault(len(vector), ([], []))[0].append(index)
            buckets[len(vector)][1].append(vector)
        for _dim, (positions, vectors) in buckets.items():
            matrix = np.asarray(vectors, dtype=np.float32)
            norms = np.linalg.norm(matrix, axis=1) * q_norm
            dots = matrix @ q
            valid = norms > 0.0
            bucket_scores = np.zeros(len(positions), dtype=np.float32)
            bucket_scores[valid] = dots[valid] / norms[valid]
            scores[np.asarray(positions, dtype=np.int64)] = bucket_scores
        return scores.tolist()
    # Pure-Python fallback.
    parsed: list[tuple[Any, ...] | None] = []
    for raw in embedding_jsons:
        vector = _parsed_embedding(raw)
        if vector is not None and len(vector) != len(query):
            vector = None
        parsed.append(vector)
    query_norm = math.sqrt(sum(value * value for value in query)) or 0.0
    results: list[float] = []
    for vector in parsed:
        if vector is None or query_norm == 0.0:
            results.append(0.0)
            continue
        norm = math.sqrt(sum(value * value for value in vector))
        if norm == 0.0:
            results.append(0.0)
            continue
        results.append(sum(a * b for a, b in zip(query, vector)) / (query_norm * norm))
    return results


def cosine_json(query: Sequence[float], embedding_jsons: Sequence[str]) -> list[float]:
    """Cosine similarity of ``query`` against many JSON-encoded embeddings."""
    rows = list(embedding_jsons)
    if not rows:
        return []
    if _core is not None:
        try:
            return list(_core.cosine_json([float(value) for value in query], rows))
        except Exception:
            pass
    return _python_cosine_json(query, rows)


def _python_lexical_overlap(terms: Sequence[str], texts: Sequence[str]) -> list[float]:
    wanted = [term.lower() for term in terms]
    if not wanted:
        return [0.0] * len(texts)
    total = len(wanted)
    results: list[float] = []
    for text in texts:
        present = set(_TOKEN_RE.findall(text.lower()))
        matched = sum(1 for term in wanted if term in present)
        results.append(matched / total)
    return results


def lexical_overlap(terms: Iterable[str], texts: Sequence[str]) -> list[float]:
    """Fraction of query terms present as whole tokens in each text."""
    wanted = [str(term) for term in terms]
    rows = list(texts)
    if not rows:
        return []
    if not wanted:
        return [0.0] * len(rows)
    if _core is not None:
        try:
            return list(_core.lexical_overlap(wanted, rows))
        except Exception:
            pass
    return _python_lexical_overlap(wanted, rows)
