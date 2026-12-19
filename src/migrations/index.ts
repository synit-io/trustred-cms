import * as stabilization from './20261219_160000_stabilization'
import * as migration_20260828_201650_baseline from './20260828_201650_baseline'
import * as migration_20260828_202422_add_form_submission_fingerprint from './20260828_202422_add_form_submission_fingerprint'
import * as migration_20260911_195146_add_site_logo from './20260911_195146_add_site_logo'
import * as migration_20261003_213000_encrypt_smtp_password from './20261003_213000_encrypt_smtp_password'
import * as migration_20261004_092954_upgrade_payload_3_90_2 from './20261004_092954_upgrade_payload_3_90_2'
import * as migration_20261205_123600_add_demo_seed_marker from './20261205_123600_add_demo_seed_marker'
import * as migration_20261205_143000_complete_form_and_post_schema from './20261205_143000_complete_form_and_post_schema'
import * as migration_20261219_100000_add_course_foundation from './20261219_100000_add_course_foundation'
import * as migration_20261219_110000_course_rate_limits from './20261219_110000_course_rate_limits'
import * as migration_20261219_120000_course_worker from './20261219_120000_course_worker'
import * as migration_20261219_130000_course_payments from './20261219_130000_course_payments'
import * as migration_20261219_140000_course_website from './20261219_140000_course_website'
import * as migration_20261219_150000_course_imports from './20261219_150000_course_imports'

export const migrations = [
  {
    up: migration_20260828_201650_baseline.up,
    down: migration_20260828_201650_baseline.down,
    name: '20260828_201650_baseline',
  },
  {
    up: migration_20260828_202422_add_form_submission_fingerprint.up,
    down: migration_20260828_202422_add_form_submission_fingerprint.down,
    name: '20260828_202422_add_form_submission_fingerprint',
  },
  {
    up: migration_20260911_195146_add_site_logo.up,
    down: migration_20260911_195146_add_site_logo.down,
    name: '20260911_195146_add_site_logo',
  },
  {
    up: migration_20261003_213000_encrypt_smtp_password.up,
    down: migration_20261003_213000_encrypt_smtp_password.down,
    name: '20261003_213000_encrypt_smtp_password',
  },
  {
    up: migration_20261004_092954_upgrade_payload_3_90_2.up,
    down: migration_20261004_092954_upgrade_payload_3_90_2.down,
    name: '20261004_092954_upgrade_payload_3_90_2',
  },
  {
    up: migration_20261205_123600_add_demo_seed_marker.up,
    down: migration_20261205_123600_add_demo_seed_marker.down,
    name: '20261205_123600_add_demo_seed_marker',
  },
  {
    up: migration_20261205_143000_complete_form_and_post_schema.up,
    down: migration_20261205_143000_complete_form_and_post_schema.down,
    name: '20261205_143000_complete_form_and_post_schema',
  },
  {
    up: migration_20261219_100000_add_course_foundation.up,
    down: migration_20261219_100000_add_course_foundation.down,
    name: '20261219_100000_add_course_foundation',
  },
  {
    up: migration_20261219_110000_course_rate_limits.up,
    down: migration_20261219_110000_course_rate_limits.down,
    name: '20261219_110000_course_rate_limits',
  },
  {
    up: migration_20261219_120000_course_worker.up,
    down: migration_20261219_120000_course_worker.down,
    name: '20261219_120000_course_worker',
  },
  {
    up: migration_20261219_130000_course_payments.up,
    down: migration_20261219_130000_course_payments.down,
    name: '20261219_130000_course_payments',
  },
  {
    up: migration_20261219_140000_course_website.up,
    down: migration_20261219_140000_course_website.down,
    name: '20261219_140000_course_website',
  },
  {
    up: migration_20261219_150000_course_imports.up,
    down: migration_20261219_150000_course_imports.down,
    name: '20261219_150000_course_imports',
  },
  { up: stabilization.up, down: stabilization.down, name: '20261219_160000_stabilization' },
]
