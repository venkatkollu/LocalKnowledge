"""Document format parsers and normalized extraction results."""
from __future__ import annotations

import csv
import os
import re
from dataclasses import dataclass, field
from functools import lru_cache
from html import unescape
from pathlib import Path
from typing import Any

from .utils import extension


@dataclass
class ExtractedDocument:
    """Normalized extraction result: text plus the metadata the parser knows."""

    text: str
    pages: int | None = None
    title: str | None = None
    author: str | None = None
    page_spans: list[tuple[int, int, int]] = field(default_factory=list)
    section_path: str = ""  # breadcrumb path: "H1 > H2 > H3"
    chunk_type: str = "text"  # text, heading, table, list, figure
    section_level: int | None = None  # 1-6 for headings
    parser: str = ""  # parser/OCR identity recorded on the document row



class _TextBuilder:
    """Join blocks and keep character spans for page attribution."""

    def __init__(self) -> None:
        self.parts: list[str] = []
        self.spans: list[tuple[int, int, int]] = []
        self.length = 0

    def add(self, block: str, page: int | None = None) -> None:
        block = block.strip()
        if not block:
            return
        if self.parts:
            self.length += 2
        start = self.length
        self.parts.append(block)
        self.length += len(block)
        if page is not None:
            self.spans.append((page, start, self.length))

    def text(self) -> str:
        return "\n\n".join(self.parts)



def _decode_text_file(path: Path) -> str:
    output: list[str] = []
    remaining = int(os.getenv("KNOWLEDGEOS_MAX_EXTRACTED_BYTES", str(64 * 1024 * 1024)))
    with path.open("rb") as handle:
        while remaining > 0:
            block = handle.read(min(1024 * 1024, remaining))
            if not block:
                break
            remaining -= len(block)
            output.append(block.decode("utf-8", errors="replace"))
    return "".join(output)



def _ocr_image(path: Path) -> str:
    """OCR an image with the fastest available engine (see ocr.py)."""
    from .ocr import ocr_file

    return ocr_file(path)


def _pdf_document_pymupdf(path: Path) -> ExtractedDocument:
    """Fast PDF path: PyMuPDF text extraction plus parallel OCR of scanned pages."""
    import pymupdf

    from .ocr import ocr_dpi, ocr_engine, ocr_images, ocr_min_chars

    document = pymupdf.open(str(path))
    try:
        pages_text = [page.get_text("text") or "" for page in document]
        engine = ocr_engine()
        scanned = []
        if engine:
            minimum = ocr_min_chars()
            for number, text in enumerate(pages_text):
                if len("".join(text.split())) < minimum:
                    scanned.append(number)
        parser = "pymupdf-v1"
        if scanned:
            dpi = ocr_dpi()
            images: list[bytes] = []
            for number in scanned:
                pixmap = document[number].get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
                images.append(pixmap.tobytes("png"))
            for number, text in zip(scanned, ocr_images(images)):
                pages_text[number] = text
            parser = f"pymupdf+ocr:{engine}"
        metadata = document.metadata or {}
        page_count = document.page_count
    finally:
        document.close()

    builder = _TextBuilder()
    for number, page_text in enumerate(pages_text, start=1):
        builder.add(page_text, number)

    def meta(key: str) -> str | None:
        value = metadata.get(key) if hasattr(metadata, "get") else None
        return str(value).strip() or None if value else None

    return ExtractedDocument(
        text=builder.text(),
        pages=page_count,
        title=meta("title"),
        author=meta("author"),
        page_spans=builder.spans,
        parser=parser,
    )


def _pdf_document_pypdf(path: Path) -> ExtractedDocument:
    """Fallback when PyMuPDF is not installed."""
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
    except Exception:
        return ExtractedDocument(text="")
    builder = _TextBuilder()
    for number, page in enumerate(reader.pages, start=1):
        try:
            page_text = page.extract_text() or ""
        except Exception:
            page_text = ""
        builder.add(page_text, number)

    metadata = reader.metadata or {}

    def meta(key: str) -> str | None:
        value = metadata.get(key) if hasattr(metadata, "get") else None
        return str(value).strip() or None if value else None

    return ExtractedDocument(
        text=builder.text(),
        pages=len(reader.pages),
        title=meta("/Title"),
        author=meta("/Author"),
        page_spans=builder.spans,
        parser="pypdf-v1",
    )


def _pdf_document(path: Path) -> ExtractedDocument:
    try:
        return _pdf_document_pymupdf(path)
    except Exception:
        return _pdf_document_pypdf(path)




def _ocr_embedded_images(blobs: list[bytes]) -> list[str]:
    """OCR unique embedded images, skipping formats no OCR engine can read."""
    import hashlib

    from .ocr import ocr_engine, ocr_images

    if not blobs or ocr_engine() is None:
        return []
    seen: set[str] = set()
    unique: list[bytes] = []
    for blob in blobs:
        if not blob or len(blob) < 256:
            continue
        digest = hashlib.sha1(blob).hexdigest()
        if digest in seen:
            continue
        seen.add(digest)
        unique.append(blob)
    if not unique:
        return []
    return [text.strip() for text in ocr_images(unique) if text and text.strip()]


def _docx_document(path: Path) -> ExtractedDocument:
    try:
        from docx import Document as DocxDocument
        from docx.table import Table
        from docx.text.paragraph import Paragraph
    except Exception:
        return ExtractedDocument(text="")
    try:
        document = DocxDocument(str(path))
        builder = _TextBuilder()
        for child in document.element.body.iterchildren():
            tag = child.tag.rsplit("}", 1)[-1]
            if tag == "p":
                paragraph = Paragraph(child, document)
                value = paragraph.text.strip()
                if not value:
                    continue
                style = (paragraph.style.name or "").lower() if paragraph.style is not None else ""
                if style.startswith("title"):
                    builder.add("# " + value)
                elif style.startswith("heading"):
                    builder.add("## " + value)
                else:
                    builder.add(value)
            elif tag == "tbl":
                table = Table(child, document)
                rows = []
                for row in table.rows:
                    cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
                    if any(cells):
                        rows.append("| " + " | ".join(cells) + " |")
                if rows:
                    builder.add("\n".join(rows))
        # Images in a DOCX (scanned pages, diagram-only notes) carry text that
        # paragraph extraction cannot see. OCR them when an engine exists.
        image_blobs: list[bytes] = []
        for rel in document.part.rels.values():
            if "image" not in (rel.reltype or ""):
                continue
            try:
                image_blobs.append(rel.target_part.blob)
            except Exception:
                continue
        ocr_texts = _ocr_embedded_images(image_blobs)
        for text in ocr_texts:
            builder.add(text)
        properties = document.core_properties
        parser = f"docx+ocr:{len(ocr_texts)}" if ocr_texts else "docx-v1"
        return ExtractedDocument(
            text=builder.text(),
            title=(properties.title or "").strip() or None,
            author=(properties.author or "").strip() or None,
            parser=parser,
        )
    except Exception:
        return ExtractedDocument(text="")



def _xlsx_document(path: Path) -> ExtractedDocument:
    try:
        from openpyxl import load_workbook

        workbook = load_workbook(filename=str(path), read_only=True, data_only=True)
    except Exception:
        return ExtractedDocument(text="")
    builder = _TextBuilder()
    try:
        for sheet in workbook.worksheets:
            rows = []
            for row in sheet.iter_rows(values_only=True):
                cells = ["" if value is None else str(value) for value in row]
                if any(cell.strip() for cell in cells):
                    rows.append("| " + " | ".join(cells) + " |")
            if rows:
                builder.add(f"## Sheet: {sheet.title}\n" + "\n".join(rows))
    finally:
        workbook.close()
    return ExtractedDocument(text=builder.text())



def _pptx_iter_shapes(shapes: Any) -> Any:
    """Walk shapes recursively so grouped pictures and text are not skipped."""
    try:
        from pptx.enum.shapes import MSO_SHAPE_TYPE
    except Exception:
        MSO_SHAPE_TYPE = None  # type: ignore[assignment]
    for shape in shapes:
        if MSO_SHAPE_TYPE is not None and getattr(shape, "shape_type", None) == MSO_SHAPE_TYPE.GROUP:
            try:
                yield from _pptx_iter_shapes(shape.shapes)
                continue
            except Exception:
                pass
        yield shape


def _pptx_shape_image(shape: Any) -> bytes | None:
    """Return the picture bytes of a picture shape or picture-filled shape."""
    try:
        if getattr(shape, "shape_type", None) == 13:  # MSO_SHAPE_TYPE.PICTURE
            return shape.image.blob
    except Exception:
        pass
    try:
        from pptx.enum.dml import MSO_FILL

        fill = getattr(shape, "fill", None)
        if fill is not None and fill.type == MSO_FILL.PICTURE:
            return fill.picture.image.blob
    except Exception:
        pass
    # Placeholders holding an image are exposed via the picture API too.
    try:
        image = getattr(shape, "image", None)
        if image is not None:
            return image.blob
    except Exception:
        return None
    return None


def _pptx_alt_text(shape: Any) -> str | None:
    try:
        element = shape._element
        candidates = element.xpath(".//p:cNvPr/@descr") if hasattr(element, "xpath") else []
        for value in candidates:
            cleaned = str(value).strip()
            if cleaned:
                return cleaned
    except Exception:
        pass
    return None


def _pptx_document(path: Path) -> ExtractedDocument:
    try:
        from pptx import Presentation

        presentation = Presentation(str(path))
    except Exception:
        return ExtractedDocument(text="")
    builder = _TextBuilder()
    ocr_blocks = 0
    seen_images: set[str] = set()
    for number, slide in enumerate(presentation.slides, start=1):
        blocks: list[str] = []
        image_blobs: list[bytes] = []
        for shape in _pptx_iter_shapes(slide.shapes):
            if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                value = shape.text_frame.text.strip()
                if value:
                    blocks.append(value)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    cells = [cell.text.strip() for cell in row.cells]
                    if any(cells):
                        blocks.append("| " + " | ".join(cells) + " |")
            blob = _pptx_shape_image(shape)
            if blob:
                import hashlib

                digest = hashlib.sha1(blob).hexdigest()
                if digest not in seen_images:
                    seen_images.add(digest)
                    image_blobs.append(blob)
            alt = _pptx_alt_text(shape)
            if alt and re.fullmatch(r"[\w.\- ]+\.(?:png|jpe?g|gif|bmp|tiff?|emf|wmf|svg)", alt, re.I):
                alt = None
            if alt and not (getattr(shape, "has_text_frame", False) and shape.has_text_frame and shape.text_frame.text.strip()):
                blocks.append(alt)
        # Slides that are just a picture (a common way to build PPTs from
        # scans or exported pages) only yield text through OCR.
        if image_blobs:
            for text in _ocr_embedded_images(image_blobs):
                blocks.append(text)
                ocr_blocks += 1
        try:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                blocks.append("Notes: " + notes)
        except Exception:
            pass
        if blocks:
            builder.add("\n\n".join(blocks), number)
    properties = presentation.core_properties
    parser = f"pptx+ocr:{ocr_blocks}" if ocr_blocks else "pptx-v1"
    return ExtractedDocument(
        text=builder.text(),
        pages=len(presentation.slides),
        title=(properties.title or "").strip() or None,
        author=(properties.author or "").strip() or None,
        page_spans=builder.spans,
        parser=parser,
    )



def _csv_document(path: Path) -> ExtractedDocument:
    builder = _TextBuilder()
    rows = []
    with path.open(newline="", encoding="utf-8", errors="replace") as handle:
        for row in csv.reader(handle):
            cells = [cell.strip() for cell in row]
            if any(cells):
                rows.append("| " + " | ".join(cells) + " |")
    builder.add("\n".join(rows))
    return ExtractedDocument(text=builder.text())



def _html_document(path: Path) -> ExtractedDocument:
    raw = _decode_text_file(path)
    title_match = re.search(r"<title[^>]*>(.*?)</title>", raw, re.IGNORECASE | re.DOTALL)
    title = unescape(title_match.group(1)).strip() if title_match else None
    body = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", raw)
    body = re.sub(
        r"(?i)<h([1-6])[^>]*>",
        lambda match: "\n\n" + "#" * int(match.group(1)) + " ",
        body,
    )
    body = re.sub(r"(?i)</h[1-6]>|<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", body)
    body = re.sub(r"(?i)<td[^>]*>", " | ", body)
    body = re.sub(r"<[^>]+>", " ", body)
    text = unescape(body)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return ExtractedDocument(text=text, title=title or None)



def _image_document(path: Path) -> ExtractedDocument:
    from .ocr import ocr_engine

    engine = ocr_engine()
    return ExtractedDocument(
        text=_ocr_image(path),
        parser=f"ocr:{engine}" if engine else "image-v1",
    )



def _convert_legacy_office(path: Path, target: str) -> Path | None:
    """Convert legacy .ppt/.doc/.xls with LibreOffice when it is installed."""
    import shutil
    import subprocess
    import tempfile

    binary = shutil.which("soffice") or shutil.which("libreoffice")
    if not binary:
        return None
    outdir = Path(tempfile.mkdtemp(prefix="knowledgeos-office-"))
    try:
        subprocess.run(
            [binary, "--headless", "--convert-to", target, "--outdir", str(outdir), str(path)],
            check=True,
            capture_output=True,
            timeout=180,
        )
    except (OSError, subprocess.SubprocessError):
        shutil.rmtree(outdir, ignore_errors=True)
        return None
    matches = sorted(outdir.glob(f"*.{target}"))
    if not matches:
        shutil.rmtree(outdir, ignore_errors=True)
        return None
    return matches[0]


def extract_document(path: Path, name: str) -> ExtractedDocument:
    """Extract normalized text and available metadata for a supported format."""
    ext = extension(name)
    if ext in {"ppt", "doc", "xls"}:
        target = {"ppt": "pptx", "doc": "docx", "xls": "xlsx"}[ext]
        converted = _convert_legacy_office(path, target)
        if converted is None:
            raise RuntimeError(
                f"Cannot read legacy .{ext} file: install LibreOffice (soffice) so it can be converted to .{target}"
            )
        try:
            parser = {"pptx": _pptx_document, "docx": _docx_document, "xlsx": _xlsx_document}[target]
            result = parser(converted)
            result.parser = f"{result.parser or target}-converted-{ext}"
            return result
        finally:
            import shutil

            shutil.rmtree(converted.parent, ignore_errors=True)
    if ext == "pdf":
        return _pdf_document(path)
    if ext == "docx":
        return _docx_document(path)
    if ext == "xlsx":
        return _xlsx_document(path)
    if ext == "pptx":
        return _pptx_document(path)
    if ext == "csv":
        return _csv_document(path)
    if ext in {"html", "htm"}:
        return _html_document(path)
    if ext in {"png", "jpg", "jpeg", "tif", "tiff", "webp", "bmp", "gif"}:
        return _image_document(path)
    return ExtractedDocument(text=_decode_text_file(path))



@lru_cache(maxsize=64)
def _read_document_text_cached(path: str, name: str, mtime_ns: int, size: int) -> str:
    return extract_document(Path(path), name).text


def read_document_text(path: Path, name: str) -> str:
    """Read extracted text, reusing recent parses until the file changes.

    PDF/DOCX extraction (and OCR) is expensive and the document endpoint is
    called for every folder question scan and inspector open.
    """
    try:
        stat = path.stat()
    except OSError:
        return extract_document(path, name).text
    return _read_document_text_cached(str(path), name, stat.st_mtime_ns, stat.st_size)
