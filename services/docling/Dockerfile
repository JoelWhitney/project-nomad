FROM python:3.12-slim

WORKDIR /app
ENV HF_HOME=/models \
    HF_HUB_DISABLE_TELEMETRY=1 \
    DOCLING_MODEL=granite_docling_v2_2b \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.10.0 torchvision==0.25.0 \
    && pip install --no-cache-dir -r requirements.txt

COPY server.py entrypoint.sh .
# PyTorch resolves the runtime UID to a username when setting up its cache.
RUN groupadd --gid 10001 docling \
    && useradd --uid 10001 --gid 10001 --create-home docling \
    && mkdir /models \
    && chown 10001:10001 /models
USER 10001:10001
EXPOSE 8000
ENTRYPOINT ["sh", "/app/entrypoint.sh"]
CMD ["python", "-m", "uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
