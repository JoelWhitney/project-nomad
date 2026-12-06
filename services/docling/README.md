# Granite Docling PDF indexing

Project N.O.M.A.D. can use Granite Docling V2 to extract Markdown from local PDFs
before indexing them. Docling runs on CPU, processes one PDF at a time and keeps
PDF traffic on the Compose network.

## Enable on an existing Compose installation

Place the patched source checkout at `/opt/project-nomad/source` and copy
`source/install/docling.override.yaml` into the install directory as
`compose.override.yaml`. If you already have a Compose override, merge the
Docling override into it. For a checkout elsewhere, edit both `build.context`
paths in the override. Keep your installed `compose.yml` with its existing
passwords, ports and storage paths.

From the install directory, run:

```sh
docker compose up -d --build
```

The override builds the patched admin image and Docling service, enables Docling
PDF indexing, and falls back to standard extraction if Docling fails. Docling
downloads the 2B model on first startup. After the model loads successfully,
subsequent starts use the `docling-models` volume in offline mode.
Wait for `docker compose ps docling` to show the service as healthy
before indexing a PDF. Use `docker compose logs -f docling` to follow startup.

If you previously added Docling settings directly to `compose.yml` or `.env`,
the override supplies those settings. Explicit `-f compose.yml` invocations,
including NOMAD's built-in updater, skip the override. Run Compose without
`-f` from the install directory to apply it again after an update.

## Optional settings

Set `DOCLING_MODEL: granite_docling_v2_500m` in the override's
`docling.environment` to use the smaller model. Each model needs internet
access the first time it downloads. To repair a previously initialized cache
with missing files, temporarily set `HF_HUB_OFFLINE: "0"` there and recreate
the service with `docker compose up -d docling`.

New or reindexed PDFs use Docling. It accepts PDFs up to 256 MiB and 500 pages.
Conversion requests wait in order when the service is busy. NOMAD's processing
queue shows when a PDF is waiting for Docling and the actual page count once
Docling reports progress. To surface
Docling failures in indexing jobs, set `DOCLING_FALLBACK: "false"` under
`admin.environment`.

To disable Docling, run `docker compose stop docling`, remove the Docling
override settings, and run `docker compose up -d admin`. The model cache stays
available for future use.
