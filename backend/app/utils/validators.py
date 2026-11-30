"""Validation helpers for files and URLs."""
from __future__ import annotations

import re
from urllib.parse import urlparse

from fastapi import HTTPException, status

PDF_MAGIC = b"%PDF-"


def validate_pdf_bytes(data: bytes, max_mb: int) -> None:
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The uploaded file is empty.")
    if len(data) > max_mb * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"PDF is too large. Maximum allowed size is {max_mb} MB.",
        )
    if not data.startswith(PDF_MAGIC):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file signature. Please upload a real PDF document.",
        )


def validate_pdf_filename(filename: str | None) -> str:
    name = (filename or "paper.pdf").strip()
    if not name.lower().endswith(".pdf"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only .pdf files are accepted.")
    if len(name) > 180:
        name = name[:170] + ".pdf"
    return re.sub(r"[^A-Za-z0-9._ -]", "_", name)


def is_safe_http_url(url: str | None) -> bool:
    if not url:
        return False
    try:
        parsed = urlparse(url)
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)
    except ValueError:
        return False
