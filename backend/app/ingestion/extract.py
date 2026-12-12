import re
from dataclasses import dataclass
from pathlib import Path

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.errors import Problem

MAX_BYTES = 15 * 1024 * 1024
MAX_PAGES = 100
MAX_CHUNKS = 4_000
MAX_CHARS = 540


@dataclass(frozen=True)
class Extract:
    locator: str
    text: str


def normalize(text: str) -> str:
    return " ".join(text.split())


def text_paragraphs(text: str) -> list[str]:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return [part.strip() for part in re.split(r"\n[ \t]*\n", text) if part.strip()]


def extract(path: Path, kind: str) -> tuple[list[Extract], int | None, str | None]:
    if kind == "txt":
        try:
            text = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            raise Problem("invalid_text") from None
        if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text):
            raise Problem("invalid_text")
        sections = text_paragraphs(text)
        if not sections:
            raise Problem("empty_file")
        return [Extract(f"Paragraph {i}", text) for i, text in enumerate(sections, 1)], None, None

    try:
        with path.open("rb") as file:
            pdf = PdfReader(file)
            if pdf.is_encrypted:
                raise Problem("encrypted_pdf")
            pages = len(pdf.pages)
            if pages > MAX_PAGES:
                raise Problem("too_many_pages")
            sections = []
            char_count = 0
            for number, page in enumerate(pdf.pages, 1):
                text = page.extract_text().strip()
                if text:
                    char_count += len(text)
                    if char_count > MAX_CHUNKS * MAX_CHARS:
                        raise Problem("too_large")
                    sections.append(Extract(f"Page {number}", text))
    except (PdfReadError, ValueError, TypeError, KeyError, IndexError, OverflowError, RecursionError):
        raise Problem("invalid_pdf") from None
    if not sections:
        raise Problem("scanned_pdf")
    warning = None
    if len(sections) != pages:
        warning = f"Extracted text from {len(sections)} of {pages} pages."
    return sections, pages, warning


def chunks(section: Extract):
    text = section.text
    start = 0
    while start < len(text):
        end = min(start + MAX_CHARS, len(text))
        if end < len(text):
            window = text[start:end]
            boundaries = list(re.finditer(r"[.!?]\s+|\n+", window))
            boundary = boundaries[-1].end() if boundaries else 0
            if boundary < MAX_CHARS // 2:
                boundary = max(window.rfind(" "), window.rfind("\t"))
            if boundary >= MAX_CHARS // 2:
                end = start + boundary
        exact = text[start:end].strip()
        if exact:
            yield Extract(section.locator, exact)
        if end == len(text):
            break
        overlap_start = max(start, end - 85)
        next_word = re.search(r"\s+\S", text[overlap_start:end])
        start = overlap_start + next_word.end() - 1 if next_word else end


def embed_passages(model, batch: list[Extract]):
    try:
        vectors = model.embed([normalize(chunk.text) for chunk in batch])
    except Problem as error:
        if error.code != "embedding_input":
            raise
        if len(batch) > 1:
            mid = len(batch) // 2
            yield from embed_passages(model, batch[:mid])
            yield from embed_passages(model, batch[mid:])
            return
        chunk = batch[0]
        if len(chunk.text) < 80:
            raise
        mid = len(chunk.text) // 2
        split = chunk.text.rfind(" ", mid // 2, mid)
        split = split if split > 0 else mid
        yield from embed_passages(model, [Extract(chunk.locator, chunk.text[:split].strip())])
        yield from embed_passages(model, [Extract(chunk.locator, chunk.text[split:].strip())])
        return
    if len(vectors) != len(batch):
        raise Problem("invalid_embedding")
    yield from zip(batch, vectors, strict=True)
