import { createReadStream } from 'node:fs'
import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { type AttachmentType, FILE_ATTACHMENT_TYPE, type MediaAttachmentType } from '../shared/domain.ts'

export type AttachmentFiles = ReturnType<typeof createAttachmentFiles>

const matches = (bytes: Uint8Array, signature: number[] | string, offset = 0) =>
  [...signature].every(
    (expected, index) => bytes[offset + index] === (typeof expected === 'string' ? expected.charCodeAt(0) : expected),
  )

/**
 * Identifies a screenshot or screen recording from the file contents (the type a client declares isn't trusted); any
 * other file is a plain download.
 */
export function detectAttachmentType(bytes: Uint8Array): AttachmentType {
  return detectMediaType(bytes) ?? FILE_ATTACHMENT_TYPE
}

function detectMediaType(bytes: Uint8Array): MediaAttachmentType | null {
  if (matches(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (matches(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (matches(bytes, 'GIF87a') || matches(bytes, 'GIF89a')) return 'image/gif'
  if (matches(bytes, 'RIFF') && matches(bytes, 'WEBP', 8)) return 'image/webp'
  if (matches(bytes, 'ftyp', 4)) return 'video/mp4'
  if (matches(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm'
  return null
}

const EXTENSIONS: Record<AttachmentType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  [FILE_ATTACHMENT_TYPE]: 'bin',
}

/** A display-safe file name: no directories or control characters, with a fallback for unnamed uploads. */
export function attachmentFilename(name: string, type: AttachmentType) {
  const printable = [...basename(name.replaceAll('\\', '/'))].filter((char) => {
    const code = char.charCodeAt(0)
    return code > 0x1f && code !== 0x7f
  })
  const cleaned = printable.join('').trim().slice(0, 200)
  return cleaned || `attachment.${EXTENSIONS[type]}`
}

/** Attachment contents on disk, one file per attachment id. Metadata lives in the database. */
export function createAttachmentFiles(directory: string) {
  const pathOf = (id: string) => join(directory, id)
  // Ids whose file is written but whose attachment row isn't committed yet: a sweep must not take them for orphans.
  const uploading = new Set<string>()

  return {
    async write(id: string, bytes: Uint8Array) {
      await mkdir(directory, { recursive: true })
      await writeFile(pathOf(id), bytes)
    },

    /**
     * Writes an upload's file, then runs `commit` (which inserts its attachment row). The file is removed if `commit`
     * throws, and no sweep deletes it in between.
     */
    async store<T>(id: string, bytes: Uint8Array, commit: () => T | Promise<T>): Promise<T> {
      uploading.add(id)
      try {
        await this.write(id, bytes)
        try {
          return await commit()
        } catch (error) {
          await rm(pathOf(id), { force: true })
          throw error
        }
      } finally {
        uploading.delete(id)
      }
    },

    /** The file's contents, or `null` if it is missing on disk. */
    async open(id: string) {
      const path = pathOf(id)
      const exists = await access(path).then(
        () => true,
        () => false,
      )
      return exists ? (Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>) : null
    },

    remove: (id: string) => rm(pathOf(id), { force: true }),

    /**
     * Deletes files whose attachment no longer exists, e.g. after deleting tickets, columns or boards. The live ids
     * are read after the directory, so a file written meanwhile is either in the directory listing with its row
     * committed, or still marked as uploading.
     */
    async sweep(liveIds: () => Set<string>) {
      const files = await readdir(directory).catch(() => [])
      const existing = liveIds()
      const orphans = files.filter((id) => !existing.has(id) && !uploading.has(id))
      await Promise.all(orphans.map((id) => rm(pathOf(id), { force: true })))
    },
  }
}
