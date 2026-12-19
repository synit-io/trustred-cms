import { maintainDemo } from '../src/lib/trustred/courses/demo-reset'

const command = process.argv[2]
if (command !== 'seed' && command !== 'add' && command !== 'reset')
  throw new Error('Expected seed, add or reset.')
maintainDemo(command)
  .then((changed) => console.log(changed ? 'Demo data prepared.' : 'Demo already seeded.'))
  .catch(() => {
    console.error(
      'Demo operation refused or failed. Check isolated environment, migration and demo ownership.',
    )
    process.exitCode = 1
  })
