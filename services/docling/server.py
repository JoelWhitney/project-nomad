import asyncio
import logging
import os
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

from docling.datamodel.accelerator_options import AcceleratorOptions
from docling.datamodel.base_models import ConversionStatus, InputFormat
from docling.datamodel.pipeline_options import VlmConvertOptions, VlmPipelineOptions
from docling.datamodel.progress import PageCompletedProgress
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling.pipeline.vlm_pipeline import VlmPipeline
from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool

MODEL = os.getenv("DOCLING_MODEL", "granite_docling_v2_2b")
MAX_BYTES = 256 * 1024 * 1024
MAX_PAGES = 500
CONVERSION_TIMEOUT = 25 * 60
# Leave time for Docling to return a normal conversion error before recycling it.
# The admin request allows time for one queued conversion and its own conversion.
WORKER_TIMEOUT = CONVERSION_TIMEOUT + 60
logger = logging.getLogger("uvicorn.error")
conversion_slot = asyncio.Lock()
conversion_progress = {}


@lru_cache(maxsize=1)
def get_converter():
    if MODEL not in {"granite_docling_v2_500m", "granite_docling_v2_2b"}:
        raise ValueError(f"Unsupported Docling model: {MODEL}")
    vlm = VlmConvertOptions.from_preset(MODEL)
    if MODEL == "granite_docling_v2_500m":
        vlm.model_spec.extra_generation_config["extra_processor_kwargs"] = {
            "fine_route": "auto"
        }
    options = VlmPipelineOptions(
        vlm_options=vlm,
        accelerator_options=AcceleratorOptions(device="cpu", num_threads=4),
        document_timeout=CONVERSION_TIMEOUT,
    )
    converter = DocumentConverter(
        allowed_formats=[InputFormat.PDF],
        format_options={
            InputFormat.PDF: PdfFormatOption(
                pipeline_cls=VlmPipeline, pipeline_options=options
            )
        },
    )
    converter.initialize_pipeline(InputFormat.PDF)
    return converter


@asynccontextmanager
async def lifespan(app: FastAPI):
    await run_in_threadpool(get_converter)
    if cache := os.getenv("HF_HOME"):
        (Path(cache) / f".{MODEL}.ready").touch()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL}


def convert_pdf(path: Path, include_document: bool, progress_callback=None):
    result = get_converter().convert(
        path, raises_on_error=False, max_num_pages=MAX_PAGES, max_file_size=MAX_BYTES,
        progress_callback=progress_callback,
    )
    if result.status != ConversionStatus.SUCCESS:
        raise HTTPException(422, "Docling did not complete PDF conversion")

    document = result.document
    pages = [
        {
            "num": page,
            "text": document.export_to_markdown(page_no=page, image_placeholder="").strip(),
        }
        for page in sorted(document.pages)
    ]
    if not any(page["text"] for page in pages):
        raise HTTPException(422, "No text found in PDF")

    response = {"model": MODEL, "pages": pages}
    if include_document:
        response["markdown"] = document.export_to_markdown(image_placeholder="")
        response["document"] = document.export_to_dict()
    return response


@app.get("/progress/{conversion_id}")
async def get_progress(conversion_id: UUID):
    if conversion_id not in conversion_progress:
        raise HTTPException(404, "Conversion is no longer active")
    return conversion_progress[conversion_id]


@app.post("/convert")
async def convert(request: Request, include_document: bool = False, conversion_id: UUID | None = None):
    if request.headers.get("content-type") != "application/pdf":
        raise HTTPException(415, "Expected application/pdf")
    if conversion_id in conversion_progress:
        raise HTTPException(409, "Conversion ID is already active")
    progress = {"phase": "queued"}
    if conversion_id is not None:
        conversion_progress[conversion_id] = progress
    try:
        return await convert_request(request, include_document, progress)
    finally:
        if conversion_id is not None:
            conversion_progress.pop(conversion_id, None)


async def convert_request(request: Request, include_document: bool, progress: dict):
    if conversion_slot.locked():
        logger.info("PDF conversion queued; waiting for the active conversion")

    async with conversion_slot:
        progress["phase"] = "converting"
        loop = asyncio.get_running_loop()

        def report_page(event):
            if isinstance(event, PageCompletedProgress):
                loop.call_soon_threadsafe(
                    progress.update,
                    {"completedPages": event.completed_pages, "totalPages": event.total_pages},
                )

        with TemporaryDirectory() as directory:
            path = Path(directory) / "document.pdf"
            size = 0
            with path.open("wb") as output:
                async for data in request.stream():
                    size += len(data)
                    if size > MAX_BYTES:
                        raise HTTPException(413, "PDF exceeds 256 MiB")
                    output.write(data)
            with path.open("rb") as source:
                if b"%PDF-" not in source.read(1024):
                    raise HTTPException(422, "Invalid PDF header")

            try:
                logger.info("Starting PDF conversion (%d bytes, model %s)", size, MODEL)
                async with asyncio.timeout(WORKER_TIMEOUT):
                    result = await run_in_threadpool(convert_pdf, path, include_document, report_page)
                logger.info("Converted PDF successfully (%d pages)", len(result["pages"]))
                return result
            except TimeoutError:
                # Cancelling the await cannot stop native inference in the thread.
                # Exit so Compose can restart Docling and clear the occupied slot.
                logger.critical("PDF conversion exceeded %d seconds; restarting Docling", WORKER_TIMEOUT)
                os._exit(1)
            except HTTPException:
                raise
            except Exception as error:
                logger.exception("PDF conversion failed")
                raise HTTPException(500, "PDF conversion failed") from error
