import { RagService } from '#services/rag_service'
import { EmbedFileJob } from '#jobs/embed_file_job'
import KbRatioRegistry from '#models/kb_ratio_registry'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { listDirectoryContents, sanitizeFilename } from '../utils/fs.js'
import { basename } from 'node:path'
import { deleteFileSchema, embedFileSchema, estimateBatchSchema, filePreviewSchema, fileSourceSchema, getJobStatusSchema } from '#validators/rag'
import logger from '@adonisjs/core/services/logger'
import { sanitizeCollectionName } from '../../constants/kb_collections.js'

// Serialize matching uploads in the admin process until the first is queued.
const pendingUploads = new Map<string, Promise<void>>()

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk)
  }
  return hash.digest('hex')
}

async function hasMatchingUpload(directory: string, size: number, digest: string) {
  const entries = await listDirectoryContents(directory).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })

  for (const entry of entries) {
    if (entry.type !== 'file') continue
    try {
      if ((await stat(entry.key)).size === size && (await hashFile(entry.key)) === digest) {
        return true
      }
    } catch (error: any) {
      // A file can be removed while an upload is being checked.
      if (error.code !== 'ENOENT') throw error
    }
  }
  return false
}

@inject()
export default class RagController {
  constructor(private ragService: RagService) { }

  public async upload({ request, response }: HttpContext) {
    const uploadedFile = request.file('file')
    if (!uploadedFile?.tmpPath) {
      return response.status(400).json({ error: 'No file uploaded' })
    }

    const tempPath = uploadedFile.tmpPath
    try {
      const digest = await hashFile(tempPath)
      const previous = pendingUploads.get(digest) ?? Promise.resolve()
      const upload = previous.then(async () => {
        const directory = app.makePath(RagService.UPLOADS_STORAGE_PATH)
        if (await hasMatchingUpload(directory, uploadedFile.size, digest)) {
          return response.ok({ duplicate: true })
        }

        const collection = sanitizeCollectionName(request.input('collection', null))
        const randomSuffix = randomBytes(6).toString('hex')
        const sanitizedName = sanitizeFilename(uploadedFile.clientName)
        const fileName = `${sanitizedName}-${randomSuffix}.${uploadedFile.extname || 'txt'}`
        const fullPath = app.makePath(RagService.UPLOADS_STORAGE_PATH, fileName)

        await uploadedFile.move(directory, { name: fileName })

        const result = await EmbedFileJob.dispatch({
          filePath: fullPath,
          fileName,
          ...(collection ? { collection } : {}),
        }).catch(async (error) => {
          await rm(fullPath, { force: true })
          throw error
        })

        return response.status(202).json({
          message: result.message,
          jobId: result.jobId,
          fileName,
          filePath: `/${RagService.UPLOADS_STORAGE_PATH}/${fileName}`,
          alreadyProcessing: !result.created,
          ...(collection ? { collection } : {}),
        })
      })
      const settled = upload.then(() => {}, () => {})
      pendingUploads.set(digest, settled)
      try {
        return await upload
      } finally {
        if (pendingUploads.get(digest) === settled) pendingUploads.delete(digest)
      }
    } finally {
      await rm(tempPath, { force: true })
    }
  }
  public async getActiveJobs({ response }: HttpContext) {
    const jobs = await EmbedFileJob.listActiveJobs()
    return response.status(200).json(jobs)
  }

  public async getJobStatus({ request, response }: HttpContext) {
    const reqData = await request.validateUsing(getJobStatusSchema)

    const fullPath = app.makePath(RagService.UPLOADS_STORAGE_PATH, reqData.filePath)
    const status = await EmbedFileJob.getStatus(fullPath)

    if (!status.exists) {
      return response.status(404).json({ error: 'Job not found for this file' })
    }

    return response.status(200).json(status)
  }

  public async getStoredFiles({ response }: HttpContext) {
    const files = await this.ragService.getStoredFiles()
    return response.status(200).json({ files })
  }

  public async getKnowledgeCollections({ response }: HttpContext) {
    const collections = await this.ragService.getKnowledgeCollections()
    return response.status(200).json({ collections })
  }

  public async updateFileCollection({ request, response }: HttpContext) {
    const source: string | null = request.input('source', null)
    // sanitizeCollectionName trims/lowercases/caps length, and returns null
    // for empty input — which doubles as "clear back to Uncategorized".
    const collection = sanitizeCollectionName(request.input('collection', null))

    if (!source) {
      return response.status(400).json({ error: 'source is required.' })
    }

    const result = await this.ragService.updateFileCollection(source, collection)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response.status(200).json({ message: result.message })
  }

  public async setFileActive({ request, response }: HttpContext) {
    const source: string | null = request.input('source', null)
    const active: boolean | null = request.input('active', null)

    if (!source || typeof active !== 'boolean') {
      return response.status(400).json({ error: 'source and active are required.' })
    }

    const result = await this.ragService.setFileActive(source, active)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response.status(200).json({ message: result.message })
  }

  /** Bulk active/inactive toggle for every file tagged with a KB collection
   * (the personal-upload `collection` field) -- distinct from the unrelated
   * curated ZIM-pack "collections" feature. `collection: null` targets the
   * "Uncategorized" bucket. */
  public async setKnowledgeCollectionActive({ request, response }: HttpContext) {
    const rawCollection = request.input('collection', undefined)
    const active: boolean | null = request.input('active', null)

    // Validate before sanitising. Form-encoded input can yield an array
    // (`collection[]=a&collection[]=b`), and sanitizeCollectionName would then
    // throw on `.trim()` and surface as an uncaught 500.
    //
    // Requiring `active` to be a real boolean is also load-bearing beyond input
    // hygiene: a cross-site HTML form can only send the string "true", so this
    // check is what keeps a bulk Qdrant write across every point in the index
    // out of reach of a form POST from another origin. Do not "helpfully"
    // coerce it.
    if (rawCollection === undefined || typeof active !== 'boolean') {
      return response.status(400).json({ error: 'collection and active are required.' })
    }

    if (rawCollection !== null && typeof rawCollection !== 'string') {
      return response.status(400).json({ error: 'collection must be a string or null.' })
    }

    const collection = rawCollection === null ? null : sanitizeCollectionName(rawCollection)

    const result = await this.ragService.setKnowledgeCollectionActive(collection, active)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response
      .status(200)
      .json({ message: result.message, affectedCount: result.affectedCount })
  }

  public async renameKnowledgeCollection({ request, response }: HttpContext) {
    const oldName = sanitizeCollectionName(request.input('oldName', null))
    const newName = sanitizeCollectionName(request.input('newName', null))

    if (!oldName || !newName) {
      return response.status(400).json({ error: 'oldName and newName are required.' })
    }

    const result = await this.ragService.renameKnowledgeCollection(oldName, newName)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response.status(200).json({ message: result.message })
  }

  public async deleteKnowledgeCollection({ request, response }: HttpContext) {
    const name = sanitizeCollectionName(request.input('name', null))

    if (!name) {
      return response.status(400).json({ error: 'name is required.' })
    }

    const result = await this.ragService.deleteKnowledgeCollection(name)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response.status(200).json({ message: result.message })
  }

  public async getFileWarnings({ response }: HttpContext) {
    const result = await this.ragService.computeFileWarnings()
    return response.status(200).json(result)
  }

  public async deleteFile({ request, response }: HttpContext) {
    const { source } = await request.validateUsing(deleteFileSchema)
    const result = await this.ragService.deleteFileBySource(source)
    if (!result.success) {
      return response.status(500).json({ error: result.message })
    }
    return response.status(200).json({ message: result.message })
  }

  public async embedFile({ request, response }: HttpContext) {
    const { source, force } = await request.validateUsing(embedFileSchema)
    const result = await this.ragService.embedSingleFile(source, force ?? false)
    if (!result.success) {
      const status = {
        not_found: 404,
        inflight: 409,
        delete_failed: 500,
        dispatch_failed: 500,
      }[result.code]
      return response.status(status).json({ error: result.message, code: result.code })
    }
    return response.status(202).json({ message: result.message })
  }

  public async getFailedJobs({ response }: HttpContext) {
    const jobs = await EmbedFileJob.listFailedJobs()
    return response.status(200).json(jobs)
  }

  public async cleanupFailedJobs({ response }: HttpContext) {
    const result = await EmbedFileJob.cleanupFailedJobs()
    return response.status(200).json({
      message: `Cleaned up ${result.cleaned} failed job${result.cleaned !== 1 ? 's' : ''}${result.filesDeleted > 0 ? `, deleted ${result.filesDeleted} file${result.filesDeleted !== 1 ? 's' : ''}` : ''}.`,
      ...result,
    })
  }

  public async cancelAllJobs({ response }: HttpContext) {
    const result = await EmbedFileJob.cancelAllJobs()
    return response.status(200).json({
      message: `Cancelled ${result.cancelled} job${result.cancelled !== 1 ? 's' : ''}${result.filesDeleted > 0 ? `, deleted ${result.filesDeleted} file${result.filesDeleted !== 1 ? 's' : ''}` : ''}.`,
      ...result,
    })
  }

  public async policyPromptState({ response }: HttpContext) {
    const result = await this.ragService.getPolicyPromptState()
    return response.status(200).json(result)
  }

  public async scanAndSync({ response }: HttpContext) {
    try {
      const syncResult = await this.ragService.scanAndSyncStorage()
      return response.status(200).json(syncResult)
    } catch (error) {
      logger.error({ err: error }, '[RagController] Error scanning and syncing storage')
      return response.status(500).json({ error: 'Error scanning and syncing storage' })
    }
  }

  public async reembedAll({ response }: HttpContext) {
    try {
      const result = await this.ragService.reembedAll()
      return response.status(200).json(result)
    } catch (error) {
      logger.error({ err: error }, '[RagController] Error during re-embed all')
      return response.status(500).json({ error: 'Error during re-embed all' })
    }
  }

  public async resetAndRebuild({ response }: HttpContext) {
    try {
      const result = await this.ragService.resetAndRebuild()
      return response.status(200).json(result)
    } catch (error) {
      logger.error({ err: error }, '[RagController] Error during reset and rebuild')
      return response.status(500).json({ error: 'Error during reset and rebuild' })
    }
  }

  public async health({ response }: HttpContext) {
    const result = await this.ragService.checkQdrantHealth()
    return response.status(200).json(result)
  }

  public async estimateBatch({ request, response }: HttpContext) {
    const { files } = await request.validateUsing(estimateBatchSchema)
    // The registry matches on basename prefixes; if a caller passes a full path
    // (e.g. /app/storage/zim/wikipedia_en_simple_…), strip directories first so
    // patterns like `wikipedia_en_simple_` still match.
    const normalized = files.map((f) => ({
      filename: basename(f.filename),
      sizeBytes: f.sizeBytes,
    }))
    const result = await KbRatioRegistry.estimateBatch(normalized)
    return response.status(200).json(result)
  }

  public async getFileContent({ request, response }: HttpContext) {
    const { source } = await request.validateUsing(fileSourceSchema)
    const result = await this.ragService.readFileContent(source)
    if (!result) {
      return response.status(404).json({ error: 'File not found or not viewable' })
    }
    return response.status(200).json(result)
  }

  public async getFilePreview({ request, response }: HttpContext) {
    const { source, page } = await request.validateUsing(filePreviewSchema)
    const preview = await this.ragService.renderSourcePreview(source, page)
    if (!preview) {
      return response.status(404).json({ error: 'Source preview unavailable' })
    }
    response.header('Content-Type', 'image/png')
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cache-Control', 'private, no-store')
    return response.send(preview)
  }

  public async downloadFile({ request, response }: HttpContext) {
    const { source } = await request.validateUsing(fileSourceSchema)
    const filePath = await this.ragService.resolveDownloadPath(source)
    if (!filePath) {
      return response.status(404).json({ error: 'File not found' })
    }
    const fileName = filePath.split(/[/\\]/).at(-1) ?? 'download'
    return response.attachment(filePath, fileName)
  }
}
