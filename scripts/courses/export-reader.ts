import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { families, type Data } from './mapping'

export class ImportError extends Error {}
export function requireImport(test: unknown, message: string): asserts test {
  if (!test) throw new ImportError(message)
}
export function digest(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex')
}
function object(text: string) {
  const value: unknown = JSON.parse(text)
  requireImport(value && typeof value === 'object' && !Array.isArray(value), 'Malformed export')
  return value as Record<string, unknown>
}
export function readExport(directory: string, source: string, checksum: string) {
  const files = new Set<string>()
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    requireImport(entry.isFile(), 'Unexpected directory or symbolic link')
    files.add(entry.name)
  }
  requireImport(files.delete('manifest.json'), 'Missing manifest')
  const raw = readFileSync(join(directory, 'manifest.json'))
  requireImport(digest(raw) === checksum, 'Unexpected manifest checksum')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const manifest = object(decoder.decode(raw))
  const label = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/
  const { revision, capturedAt, consistency } = manifest
  requireImport(
    manifest.version === 1 &&
      label.test(source) &&
      manifest.sourceId === source &&
      typeof revision === 'string' &&
      label.test(revision) &&
      typeof capturedAt === 'string' &&
      Number.isFinite(Date.parse(capturedAt)) &&
      new Date(capturedAt).toISOString() === capturedAt &&
      (consistency === 'backup' || consistency === 'frozen') &&
      Array.isArray(manifest.families),
    'Expected a version 1 backup or frozen snapshot from the approved source',
  )
  const data: Data = Object.fromEntries(families.authoritative.map((name) => [name, []]))
  const counts: Record<string, number> = {}
  for (const item of manifest.families) {
    const { family, disposition, count, bytes, sha256 } = item
    requireImport(
      typeof family === 'string' &&
        !Object.hasOwn(counts, family) &&
        Object.entries(families).some(
          ([kind, names]) => kind === disposition && names.includes(family),
        ) &&
        Number.isSafeInteger(count) &&
        count > 0,
      'Unknown, duplicated or misclassified export family',
    )
    counts[family] = count
    if (disposition !== 'authoritative') {
      requireImport(bytes === 0 && sha256 === null, 'Unexpected file metadata for omitted records')
      continue
    }
    const filename = family + '.jsonl'
    requireImport(files.delete(filename), 'Missing family file')
    const body = readFileSync(join(directory, filename))
    requireImport(
      bytes === body.length && sha256 === digest(body) && body.at(-1) === 10,
      'Invalid export length or checksum',
    )
    const lines = decoder.decode(body).slice(0, -1).split('\n')
    requireImport(lines.length === count, 'Family count mismatch')
    const unique = new Set<string>()
    for (const line of lines) {
      requireImport(Buffer.byteLength(line) <= 1024 * 1024, 'Oversized KV record')
      const { key, value, versionstamp } = object(line)
      requireImport(
        Array.isArray(key) &&
          key.length > 1 &&
          key[0] === family &&
          key.every((part) => typeof part === 'string' || Number.isSafeInteger(part)) &&
          value !== undefined &&
          typeof versionstamp === 'string' &&
          /^[a-f0-9]{20}$/i.test(versionstamp) &&
          !unique.has(JSON.stringify(key)),
        'Invalid or duplicate KV record in ' + family,
      )
      unique.add(JSON.stringify(key))
      data[family].push({ key, value })
    }
  }
  requireImport(
    !files.size && Object.values(data).some((group) => group.length),
    'Unexpected files or empty export',
  )
  return { data, counts, capturedAt }
}
