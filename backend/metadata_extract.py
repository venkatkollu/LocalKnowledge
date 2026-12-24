"""Automatic paper metadata (subject, semester, year, exam type) extraction.

Exam papers and lecture notes carry their identity in the header, the file name
or both. Deterministic patterns capture the common cases without a model call;
an optional generation-provider pass refines them when a provider is configured.
The merged result is stored as JSON on the document row so the UI can show it
and folder-scoped synthesis can group evidence by paper.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

_ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8}

_EXAM_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bmid[\s_-]*(?:term|sem(?:ester)?)?[\s_-]*(?:exam(?:ination)?|test)?[\s_-]*[-–:]?[\s_-]*(?:1|i|one)\b", re.I), "Mid 1"),
    (re.compile(r"\bmid[\s_-]*(?:term|sem(?:ester)?)?[\s_-]*(?:exam(?:ination)?|test)?[\s_-]*[-–:]?[\s_-]*(?:2|ii|two)\b", re.I), "Mid 2"),
    (re.compile(r"\b(?:1st|first|i)[\s_-]*mid[\s_-]*(?:term|sem(?:ester)?|exam(?:ination)?)?\b", re.I), "Mid 1"),
    (re.compile(r"\b(?:2nd|second|ii)[\s_-]*mid[\s_-]*(?:term|sem(?:ester)?|exam(?:ination)?)?\b", re.I), "Mid 2"),
    (re.compile(r"\bmid[\s_-]*(?:term|sem(?:ester)?)?[\s_-]*(?:exam(?:ination)?|test)?\b", re.I), "Midterm"),
    (re.compile(r"\b(?:first|1st|i)\s+(?:mid|internal|sessional|term)\b", re.I), "Mid 1"),
    (re.compile(r"\b(?:second|2nd|ii)\s+(?:mid|internal|sessional|term)\b", re.I), "Mid 2"),
    (re.compile(r"\bmid[\s_-]*(?:term|sem(?:ester)?|internal|sessional)\b", re.I), "Midterm"),
    (re.compile(r"\b(?:i|ii|iii|iv)\s+(?:internal|sessional)s?\b", re.I), "Internal Exam"),
    (re.compile(r"\b(?:internal|sessional)\s*(?:exam|test|assessment)?s?\b", re.I), "Internal Exam"),
    (re.compile(r"\b(?:end[\s_-]*(?:sem(?:ester)?)?|semester\s+end|final\s+(?:exam|semester|theory))\b", re.I), "End Semester"),
    (re.compile(r"\bexternal\s+(?:exam|examination)\b", re.I), "End Semester"),
    (re.compile(r"\bunit\s*[-:]?\s*([1-5])\b", re.I), "Unit Test"),
    (re.compile(r"\bquiz\b", re.I), "Quiz"),
    (re.compile(r"\bassignment\b", re.I), "Assignment"),
    (re.compile(r"\bmodel\s+(?:question\s+)?paper\b", re.I), "Model Paper"),
    (re.compile(r"\b(?:previous|past)\s+year(?:s)?\s+(?:question\s+)?papers?\b", re.I), "Previous Year Paper"),
    (re.compile(r"\bquestion\s+paper\b|\bquestion\s+bank\b", re.I), "Question Paper"),
]

_SEMESTER_PATTERNS = [
    re.compile(r"\bsemester\s*[-:.#]?\s*([ivx]{1,4}|[1-8])\b", re.I),
    re.compile(r"\bsem\s*[-:.#]?\s*([ivx]{1,4}|[1-8])\b", re.I),
    re.compile(r"\b([ivx]{1,4}|[1-8])\s*(?:st|nd|rd|th)?\s*sem(?:ester)?\b", re.I),
    re.compile(r"\b([1-8])\s*(?:st|nd|rd|th)\s+sem(?:ester)?\b", re.I),
]

_YEAR_RANGE = re.compile(r"\b(19[89]\d|20[0-3]\d)\s*[-–/]\s*(?:20)?(\d{2})\b")
_YEAR = re.compile(r"\b(19[89]\d|20[0-3]\d)\b")
_COURSE_CODE = re.compile(r"\b([A-Z]{2,5}[\s-]?\d{3,4}[A-Z]?)\b")
_MONTHS = (
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
)
_FILENAME_NOISE = re.compile(
    r"\b(?:question\s+papers?|qps?|previous\s+years?|past\s+years?|model\s+papers?|"
    r"mid[\s_-]*(?:term|sem(?:ester)?)?[\s_-]*[-–]?(?:1|2|i|ii|one|two)?|"
    r"end[\s_-]*(?:sem(?:ester)?)?|semester|sem|supplementary|regular|"
    r"internal|external|sessional|exam(?:ination)?s?|final|quiz|assignment|"
    r"unit\s*[-:]?\s*[1-5]|19[89]\d|20[0-3]\d|20\d{2}[-–/]\d{2}|"
    r"odd|even|batch)\b|(?<!\w)(?:i|ii|iii|iv|v)(?!\w)",
    re.I,
)
_GENERIC_SUBJECTS = {
    "", "exam", "examination", "question paper", "question papers", "paper",
    "semester", "sem", "university", "college", "test", "notes", "document",
}


def _clean(value: str | None, limit: int = 120) -> str | None:
    if not value:
        return None
    text = re.sub(r"\s+", " ", value).strip(" \t-–—:;,.\n")
    if not text:
        return None
    return text[:limit].strip()


def _roman_to_int(value: str) -> int | None:
    lowered = value.lower()
    if lowered.isdigit():
        number = int(lowered)
        return number if 1 <= number <= 8 else None
    return _ROMAN.get(lowered)


def _extract_exam_type(haystack: str) -> str | None:
    for pattern, label in _EXAM_PATTERNS:
        match = pattern.search(haystack)
        if not match:
            continue
        if label == "Unit Test" and match.lastindex:
            return f"Unit Test {match.group(1)}"
        return label
    return None


def _extract_semester(text: str) -> str | None:
    for pattern in _SEMESTER_PATTERNS:
        match = pattern.search(text)
        if match:
            number = _roman_to_int(match.group(1))
            if number:
                return f"Semester {number}"
    return None


def _extract_year(text: str) -> int | None:
    range_match = _YEAR_RANGE.search(text)
    if range_match:
        return int(range_match.group(1))
    years = [int(match.group(1)) for match in _YEAR.finditer(text)]
    if not years:
        return None
    # Prefer the most frequent year, then the earliest one (the starting year
    # of an academic session is the useful grouping key).
    counts: dict[int, int] = {}
    for year in years:
        counts[year] = counts.get(year, 0) + 1
    return max(counts, key=lambda year: (counts[year], -year))


def _extract_subject(text: str, filename: str) -> str | None:
    head = text[:4000]
    for pattern in (
        re.compile(r"\b(?:subject|course|paper)\s*(?:name|title)?\s*[:=\-]\s*([^\n|]{2,90})", re.I),
        re.compile(r"\b(?:subject|course)\s+code\s*[:=\-]\s*([^\n|]{2,60})", re.I),
    ):
        match = pattern.search(head)
        if match:
            candidate = _clean(match.group(1))
            if candidate and candidate.casefold() not in _GENERIC_SUBJECTS:
                return candidate
    stem = Path(filename).stem
    cleaned = re.sub(r"[_\-]+", " ", stem)
    cleaned = _FILENAME_NOISE.sub(" ", cleaned)
    cleaned = re.sub(r"\b(?:%s)\b" % "|".join(_MONTHS), " ", cleaned, flags=re.I)
    cleaned = re.sub(r"[^A-Za-z0-9&+ ]+", " ", cleaned)
    candidate = _clean(cleaned)
    if candidate and len(candidate) >= 3 and candidate.casefold() not in _GENERIC_SUBJECTS:
        if any(char.isalpha() for char in candidate):
            return candidate
    # Fall back to the first descriptive header line, skipping common
    # institution or roll-number lines.
    for line in head.splitlines()[:12]:
        value = _clean(line)
        if not value or len(value) < 3 or len(value) > 80:
            continue
        if re.search(
            r"\b(?:university|college|institute|school|department|time|duration|"
            r"max(?:imum)?\s*marks|marks|date|roll|reg(?:istration)?|code|semester|"
            r"exam(?:ination)?|question\s+paper)\b",
            value,
            re.I,
        ):
            continue
        if re.search(r"^\d+$", value):
            continue
        return value
    return None


def _extract_institution(text: str) -> str | None:
    match = re.search(
        r"\b([A-Z][A-Za-z.&' ]{2,70}?(?:University|College|Institute|Academy|School))\b",
        text[:4000],
    )
    return _clean(match.group(1), 120) if match else None


def _extract_marks(text: str, *labels: str) -> str | None:
    head = text[:4000]
    for label in labels:
        match = re.search(rf"\b(?:{label})\s*[:=\-]?\s*(\d{{1,4}})\b", head, re.I)
        if match:
            return match.group(1)
    return None


def extract_document_metadata(text: str, filename: str) -> dict[str, Any]:
    """Deterministic metadata from the filename and the opening text."""
    head = (text or "")[:4000]
    stem_text = re.sub(r"[_\-]+", " ", Path(filename).stem)
    combined = f"{stem_text}\n{head}"
    exam_type = _extract_exam_type(combined)
    semester = _extract_semester(combined)
    year = _extract_year(f"{stem_text} {head}")
    subject = _extract_subject(text or "", filename)
    institution = _extract_institution(text or "")
    code_match = _COURSE_CODE.search(head)
    max_marks = _extract_marks(head, "max(?:imum)?\\s*marks", "total\\s*marks", "marks")
    duration = re.search(
        r"\b(?:time|duration)\s*(?:allowed)?\s*[:=\-]?\s*([0-3]?\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?))",
        head,
        re.I,
    )
    summary_source = re.sub(r"\s+", " ", text or "").strip()
    summary = summary_source[:220] + ("…" if len(summary_source) > 220 else "") if summary_source else ""
    paper_like = bool(
        exam_type
        or re.search(r"\b(?:marks|semester|question\s+paper|exam(?:ination)?|duration|subject)\b", head, re.I)
    )
    metadata: dict[str, Any] = {
        "subject": subject,
        "semester": semester,
        "exam_year": year,
        "year": year,
        "exam_type": exam_type,
        "institution": institution,
        "course_code": _clean(code_match.group(1), 40) if code_match else None,
        "max_marks": max_marks,
        "duration": _clean(duration.group(1), 40) if duration else None,
        "paper_like": paper_like,
        "summary": summary or None,
    }
    return {key: value for key, value in metadata.items() if value not in (None, "")}


_LLM_SYSTEM = (
    "You extract structured metadata from a study document (exam paper, notes or slides). "
    "Reply with only a JSON object with these keys: subject (string or null), "
    "semester (for example 'Semester 3' or null), exam_year (four-digit integer or null), "
    "exam_type (for example 'Mid 1', 'Mid 2', 'End Semester', 'Quiz', 'Assignment' or null), "
    "institution (string or null), course_code (string or null), "
    "summary (one or two sentences on what the document covers). "
    "Use only facts from the filename and excerpt. Never invent a value."
)


def _llm_metadata(provider: dict[str, Any], filename: str, text: str) -> dict[str, Any] | None:
    from . import providers

    excerpt = re.sub(r"\s+", " ", (text or "")[:2500]).strip()
    if not excerpt:
        return None
    try:
        result = providers.provider_request(
            provider,
            "/chat/completions",
            {
                "model": provider["model"],
                "temperature": 0.0,
                "max_tokens": 350,
                "messages": [
                    {"role": "system", "content": _LLM_SYSTEM},
                    {"role": "user", "content": f"Filename: {filename}\n\nExcerpt:\n{excerpt}"},
                ],
            },
            timeout=25,
        )
    except Exception:
        return None
    content = ((result.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
    content = re.sub(r"<think(?:ing)?>.*?</think(?:ing)?>", " ", content, flags=re.I | re.S).strip()
    match = re.search(r"\{.*\}", content, re.S)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except (TypeError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    cleaned: dict[str, Any] = {}
    for key in ("subject", "semester", "exam_type", "institution", "course_code"):
        value = _clean(str(data.get(key) or ""))
        if value and value.casefold() not in {"null", "none", "n/a", "unknown"}:
            cleaned[key] = value
    raw_summary = data.get("summary")
    if isinstance(raw_summary, str):
        summary = re.sub(r"\s+", " ", raw_summary).strip()
        if summary and summary.casefold() not in {"null", "none", "n/a", "unknown"}:
            cleaned["summary"] = summary[:500]
    year_value = data.get("exam_year", data.get("year"))
    if year_value not in (None, "", "null"):
        try:
            year = int(str(year_value)[:4])
            if 1950 <= year <= 2100:
                cleaned["exam_year"] = year
                cleaned["year"] = year
        except (TypeError, ValueError):
            pass
    if "semester" in cleaned:
        number = _extract_semester(cleaned["semester"]) or _extract_semester(f"semester {cleaned['semester']}")
        if number:
            cleaned["semester"] = number
    return cleaned or None


def enrich_document_metadata(
    provider: dict[str, Any] | None,
    filename: str,
    text: str,
) -> tuple[dict[str, Any], str]:
    """Return ``(metadata, source)`` using heuristics and an optional LLM pass."""
    deterministic = extract_document_metadata(text, filename)
    mode = os.getenv("KNOWLEDGEOS_LLM_METADATA", "auto").strip().lower()
    if provider is None or mode in {"0", "false", "no", "off", "none"}:
        return deterministic, "heuristic"
    refined = _llm_metadata(provider, filename, text)
    if not refined:
        return deterministic, "heuristic"
    merged = dict(deterministic)
    # A model reading the header beats a filename guess for labels, but the
    # deterministic summary stays when the model returned none.
    for key, value in refined.items():
        if key in {"paper_like"}:
            continue
        if value:
            merged[key] = value
    if not merged.get("summary") and deterministic.get("summary"):
        merged["summary"] = deterministic["summary"]
    if merged.get("exam_year") is not None:
        merged["year"] = merged["exam_year"]
    return merged, "llm"


_QUESTION_LINE = re.compile(
    r"^\s*(?:Q(?:uestion)?\.?\s*)?(\d{1,2})\s*[.)\]:-]\s*(.+)$|"
    r"^\s*Q(?:uestion)?\.?\s*(\d{1,2})\b[:\s]*(.+)$|"
    r"^\s*\(?([a-d])\)\s*[.):-]\s*(.+)$",
    re.I,
)


def extract_questions(text: str) -> list[dict[str, str]]:
    """Cheap numbered-question extraction used as an offline fallback."""
    questions: list[dict[str, str]] = []
    for line in (text or "").splitlines():
        value = line.strip()
        if not value or len(value) > 500:
            continue
        match = _QUESTION_LINE.match(value)
        if not match:
            continue
        number = match.group(1) or match.group(3) or match.group(5)
        body = match.group(2) or match.group(4) or match.group(6) or ""
        body = re.sub(r"\s+", " ", body).strip()
        if len(body) < 3:
            continue
        label = str(number).upper() if str(number).isalpha() else str(number)
        questions.append({"number": label, "text": body[:400]})
    return questions[:120]


def metadata_label(metadata: dict[str, Any] | None) -> str:
    """Compact human label such as ``Physics · Semester 3 · 2022 · Mid 1``."""
    if not metadata:
        return ""
    parts = []
    if metadata.get("subject"):
        parts.append(str(metadata["subject"]))
    if metadata.get("semester"):
        parts.append(str(metadata["semester"]))
    year = metadata.get("exam_year") or metadata.get("year")
    if year:
        parts.append(str(year))
    if metadata.get("exam_type"):
        parts.append(str(metadata["exam_type"]))
    return " · ".join(parts)
