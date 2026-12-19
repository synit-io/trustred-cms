import { parseArgs } from 'node:util'
import { ImportError } from './export-reader'
import { importCourses } from './import'

export function run(verify: boolean) {
  try {
    const { values } = parseArgs({
      options: {
        database: { type: 'string' },
        site: { type: 'string' },
        directory: { type: 'string' },
        source: { type: 'string' },
        checksum: { type: 'string' },
        staff: { type: 'string' },
        apply: { type: 'boolean' },
      },
    })
    const { database, site, directory, source, checksum, staff, apply } = values
    if (!database || !site || !directory || !source || !checksum || !staff || (verify && apply))
      throw new ImportError(
        'Required flags are --database --site --directory --source --checksum --staff. Only import accepts --apply.',
      )
    console.log(
      JSON.stringify(
        importCourses(
          { database, site, directory, source, checksum, staff },
          verify ? 'verify' : apply ? 'apply' : 'check',
        ),
      ),
    )
  } catch (error) {
    console.error(
      error instanceof ImportError
        ? error.message
        : 'Cannot read or validate input. Check options, permissions and export format.',
    )
    process.exitCode = 1
  }
}
