"""Safe PDF validation, extraction, chunking and download."""
from __future__ import annotations

import io
import ipaddress
import logging
import socket
from pathlib import Path
from urllib.parse import urlparse

import fitz  # PyMuPDF
import httpx

from app.config import UPLOAD_DIR, settings
from app.utils.text_cleaner import clean_text, dedupe_keep_order
from app.utils.validators import is_safe_http_url, validate_pdf_bytes

logger = logging.getLogger(__name__)

MAX_PAGES = 120


class PDFExtractionError(RuntimeError):
    pass


class ScannedPDFError(PDFExtractionError):
    pass


def _is_private_host(hostname: str) -> bool:
    try:
        for info in socket.getaddrinfo(hostname, None):
            address = ipaddress.ip_address(info[4][0])
            if address.is_private or address.is_loopback or address.is_link_local or address.is_reserved:
                return True
    except (socket.gaierror, ValueError):
        return True
    return False


def extract_pdf(data: bytes) -> dict:
    validate_pdf_bytes(data, settings.max_pdf_mb)
    try:
        document = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:  # PyMuPDF raises several exception types
        raise PDFExtractionError("This file could not be opened as a PDF.") from exc

    try:
        if document.needs_pass:
            raise PDFExtractionError("This PDF is password-protected. Please upload an unlocked copy.")
        page_count = document.page_count
        if page_count == 0:
            raise PDFExtractionError("The PDF has no pages.")
        if page_count > MAX_PAGES:
            raise PDFExtractionError(f"PDF has {page_count} pages; the limit is {MAX_PAGES}.")

        metadata = document.metadata or {}
        pages: list[str] = []
        for index, page in enumerate(document):
            if index >= MAX_PAGES:
                break
            try:
                pages.append(page.get_text("text") or "")
            except Exception:
                pages.append("")

        raw_text = "\n\n".join(pages)
        text = clean_text(raw_text, max_chars=600_000)
        scanned = len(text) < 120
        if scanned:
            raise ScannedPDFError(
                "This PDF appears to be scanned or image-only. OCR is not enabled, so its text "
                "cannot be extracted. Try an accessible PDF or add OCR support."
            )
        return {
            "text": text,
            "page_count": page_count,
            "metadata": {
                "title": clean_text(metadata.get("title"), 500),
                "author": clean_text(metadata.get("author"), 500),
                "subject": clean_text(metadata.get("subject"), 500),
                "creator": clean_text(metadata.get("creator"), 200),
            },
            "scanned": False,
        }
    finally:
        document.close()


def extract_pdf_pages(data: bytes) -> dict:
    """Extract text page-by-page for page-referenced retrieval.

    Returns ``pages`` as a list of cleaned strings (one entry per PDF page)
    plus the same metadata shape as :func:`extract_pdf`.
    """
    validate_pdf_bytes(data, settings.max_pdf_mb)
    try:
        document = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:  # PyMuPDF raises several exception types
        raise PDFExtractionError("This file could not be opened as a PDF.") from exc

    try:
        if document.needs_pass:
            raise PDFExtractionError("This PDF is password-protected. Please upload an unlocked copy.")
        page_count = document.page_count
        if page_count == 0:
            raise PDFExtractionError("The PDF has no pages.")
        if page_count > MAX_PAGES:
            raise PDFExtractionError(f"PDF has {page_count} pages; the limit is {MAX_PAGES}.")
        metadata = document.metadata or {}
        pages: list[str] = []
        for index, page in enumerate(document):
            if index >= MAX_PAGES:
                break
            try:
                pages.append(clean_text(page.get_text("text") or "", max_chars=120_000))
            except Exception:
                pages.append("")
        text = clean_text("\n\n".join(pages), max_chars=600_000)
        if len(text) < 120:
            raise ScannedPDFError(
                "This PDF appears to be scanned or image-only. OCR is not enabled, so its text "
                "cannot be extracted. Try an accessible PDF or add OCR support."
            )
        return {
            "text": text,
            "pages": pages,
            "page_count": page_count,
            "metadata": {
                "title": clean_text(metadata.get("title"), 500),
                "author": clean_text(metadata.get("author"), 500),
                "subject": clean_text(metadata.get("subject"), 500),
                "creator": clean_text(metadata.get("creator"), 200),
            },
            "scanned": False,
        }
    finally:
        document.close()


def save_upload(data: bytes, filename: str) -> Path:
    validate_pdf_bytes(data, settings.max_pdf_mb)
    safe_name = Path(filename).name
    target = UPLOAD_DIR / safe_name
    if target.exists():
        target = UPLOAD_DIR / f"{target.stem}_{__import__('uuid').uuid4().hex[:8]}.pdf"
    target.write_bytes(data)
    return target


def chunk_text(text: str, size: int = 6000, overlap: int = 350, max_chunks: int = 8) -> list[str]:
    text = clean_text(text, max_chars=400_000)
    if not text:
        return []
    if len(text) <= size:
        return [text]
    chunks: list[str] = []
    start = 0
    while start < len(text) and len(chunks) < max_chunks:
        end = min(start + size, len(text))
        if end < len(text):
            boundary = text.rfind(". ", start + int(size * 0.6), end)
            if boundary != -1:
                end = boundary + 1
        chunks.append(text[start:end].strip())
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return dedupe_keep_order(chunks)


def select_chunks_for_analysis(chunks: list[str], limit: int = 3) -> list[str]:
    """Use the beginning and end of a long paper, never the whole document."""
    if len(chunks) <= limit:
        return chunks
    head = chunks[: limit - 1]
    tail = chunks[-1]
    return head + [tail]


async def download_pdf(url: str, max_mb: int | None = None) -> bytes:
    if not is_safe_http_url(url):
        raise PDFExtractionError("The paper does not expose a safe downloadable PDF URL.")
    hostname = urlparse(url).hostname or ""
    if not hostname or _is_private_host(hostname):
        raise PDFExtractionError("The PDF host is not allowed.")
    max_bytes = (max_mb or min(settings.max_pdf_mb, 20)) * 1024 * 1024

    try:
        async with httpx.AsyncClient(
            timeout=30,
            follow_redirects=True,
            headers={"User-Agent": "ResearchPilotAI/1.0 (PDF fetcher)"},
        ) as client:
            async with client.stream("GET", url) as response:
                if response.status_code >= 400:
                    raise PDFExtractionError(f"Publisher returned HTTP {response.status_code} for the PDF.")
                content_type = (response.headers.get("content-type") or "").lower()
                buffer = bytearray()
                async for chunk in response.aiter_bytes():
                    buffer.extend(chunk)
                    if len(buffer) > max_bytes:
                        raise PDFExtractionError("The PDF exceeds the safe download size limit.")
        data = bytes(buffer)
        if not data.startswith(b"%PDF-"):
            if "pdf" not in content_type:
                raise PDFExtractionError("The link did not return a PDF (possibly a paywall or landing page).")
            raise PDFExtractionError("The downloaded file is not a valid PDF.")
        return data
    except httpx.HTTPError as exc:
        raise PDFExtractionError(f"Could not download the PDF ({exc.__class__.__name__}).") from exc


def extract_text_from_bytes(data: bytes) -> tuple[str, dict]:
    result = extract_pdf(data)
    return result["text"], result


def pdf_bytes_from_path(path: str | Path) -> bytes:
    file_path = Path(path)
    if not file_path.exists():
        raise PDFExtractionError("The stored PDF file is no longer available.")
    return file_path.read_bytes()


def ensure_pdf_directory() -> None:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


__all__ = [
    "PDFExtractionError",
    "ScannedPDFError",
    "extract_pdf",
    "extract_pdf_pages",
    "extract_text_from_bytes",
    "save_upload",
    "chunk_text",
    "select_chunks_for_analysis",
    "download_pdf",
    "pdf_bytes_from_path",
    "ensure_pdf_directory",
    "io",
]
