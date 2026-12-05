#!/bin/sh
set -eu

# Hugging Face reads offline mode at import time.
if [ -z "${HF_HUB_OFFLINE+x}" ] && [ -f "$HF_HOME/.${DOCLING_MODEL}.ready" ]; then
    export HF_HUB_OFFLINE=1
fi

exec "$@"
