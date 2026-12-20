"""Fast, local OCR adapters for images and rendered PDF pages.

Engines:
- ``tesseract``: the system Tesseract binary through ``pytesseract``. Fast on
  CPU pages and the measured default when installed.
- ``rapidocr``: RapidOCR (PP-OCRv6 small ONNX models, bundled with the
  ``rapidocr`` package). Good for multilingual or GPU use. Slower on CPU
  pages than Tesseract, so it is used only when Tesseract is unavailable,
  or when explicitly selected.
- ``none``: disable OCR.

Configuration (environment):
- ``KNOWLEDGEOS_OCR_ENGINE``: ``auto`` (default), ``tesseract``, ``rapidocr``, ``none``.
- ``KNOWLEDGEOS_OCR_DPI``: render DPI for PDF pages (default ``150``).
- ``KNOWLEDGEOS_OCR_WORKERS``: parallel OCR threads (default: CPU count,
  capped at 4).
- ``KNOWLEDGEOS_OCR_LANG``: Tesseract language(s), default ``eng``.
- ``KNOWLEDGEOS_OCR_MIN_CHARS``: a PDF page with fewer non-space characters
  than this is treated as scanned and OCR'd (default ``16``).
"""
from __future__ import annotations

import io
import logging
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any

_RAPID_ENGINE = threading.local()
_TESSERACT_CONFIG = "--oem 1 --psm 3"


def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.getenv(name, str(default))))
    except ValueError:
        return default


def ocr_dpi() -> int:
    return max(72, min(400, _env_int("KNOWLEDGEOS_OCR_DPI", 150)))


def ocr_workers() -> int:
    default = max(1, min(4, os.cpu_count() or 1))
    return min(32, _env_int("KNOWLEDGEOS_OCR_WORKERS", default))


def ocr_min_chars() -> int:
    try:
        return max(0, int(os.getenv("KNOWLEDGEOS_OCR_MIN_CHARS", "16")))
    except ValueError:
        return 16


def _tesseract_available() -> bool:
    try:
        import pytesseract  # noqa: F401
        from PIL import Image  # noqa: F401

        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def _rapidocr_available() -> bool:
    try:
        import rapidocr  # noqa: F401
        return True
    except Exception:
        return False


def _requested_engine() -> str:
    return os.getenv("KNOWLEDGEOS_OCR_ENGINE", "auto").strip().lower() or "auto"


def ocr_engine() -> str | None:
    """Return the engine that will be used, or None when OCR is unavailable."""
    requested = _requested_engine()
    if requested == "none":
        return None
    if requested == "tesseract":
        return "tesseract" if _tesseract_available() else None
    if requested == "rapidocr":
        return "rapidocr" if _rapidocr_available() else None
    if _tesseract_available():
        return "tesseract"
    if _rapidocr_available():
        return "rapidocr"
    return None


def _rapid_engine() -> Any:
    engine = getattr(_RAPID_ENGINE, "value", None)
    if engine is None:
        from rapidocr import RapidOCR

        logger = logging.getLogger("RapidOCR")
        logger.setLevel(logging.ERROR)
        for handler in logger.handlers:
            handler.setLevel(logging.ERROR)
        engine = RapidOCR(params={"Global.log_level": "error"})
        _RAPID_ENGINE.value = engine
    return engine


def _ocr_tesseract(image_bytes: bytes) -> str:
    try:
        import pytesseract
        from PIL import Image
    except Exception:
        return ""
    try:
        lang = os.getenv("KNOWLEDGEOS_OCR_LANG", "eng").strip() or "eng"
        with Image.open(io.BytesIO(image_bytes)) as image:
            config = f'{_TESSERACT_CONFIG} -l {lang}'
            return (pytesseract.image_to_string(image, config=config) or "").strip()
    except Exception:
        return ""


def _ocr_rapidocr(image_bytes: bytes) -> str:
    try:
        result = _rapid_engine()(image_bytes)
    except Exception:
        return ""
    lines = getattr(result, "txts", None) or []
    return "\n".join(line.strip() for line in lines if line and line.strip()).strip()


def ocr_image_bytes(image_bytes: bytes) -> str:
    """OCR one encoded image (PNG/JPEG bytes) with the selected engine."""
    engine = ocr_engine()
    if engine == "tesseract":
        return _ocr_tesseract(image_bytes)
    if engine == "rapidocr":
        return _ocr_rapidocr(image_bytes)
    return ""


def ocr_images(images: list[bytes]) -> list[str]:
    """OCR many page images in parallel while preserving their order."""
    if not images:
        return []
    engine = ocr_engine()
    if engine is None:
        return [""] * len(images)
    if engine == "rapidocr":
        # One ONNX engine instance with its own thread pool is faster and uses
        # less memory than several concurrent engines on CPU.
        return [_ocr_rapidocr(data) for data in images]
    workers = min(ocr_workers(), len(images))
    if workers <= 1:
        return [_ocr_tesseract(data) for data in images]
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="ocr") as pool:
        return list(pool.map(_ocr_tesseract, images))


def ocr_file(path: Any) -> str:
    """OCR an image file on disk."""
    try:
        data = path.read_bytes()
    except Exception:
        return ""
    return ocr_image_bytes(data)
