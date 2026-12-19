#!/usr/bin/env bash
# Run from the CMS checkout against a local candidate image. Only synthetic CMS fixtures are used.
set -euo pipefail
: "${CANDIDATE_IMAGE:?Select the downloaded candidate by digest}"
[[ "$CANDIDATE_IMAGE" =~ (^|@)sha256:[0-9a-f]{64}$ ]] || exit 1
work=$(mktemp -d "${TMPDIR:-/tmp}/course-transfer.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
node --input-type=module -e '
  import { writeTransferFixture } from "./tests/fixtures/course-export.ts"
  writeTransferFixture(process.argv[1])
' "$work/export"
# Only synthetic data and the probe enter the disposable container. No host volumes.
cp tests/docker/course-transfer.ts "$work/probe.ts"
COPYFILE_DISABLE=1 tar --format=ustar -cf - -C "$work" export probe.ts |
  docker run --pull=never --rm -i --network none --no-healthcheck \
    -e DATABASE_URL=file:./data/transfer.db -e TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000 \
    -e PAYLOAD_SECRET=synthetic-local-transfer-fixture-only -e SETUP_TOKEN=isolated-test-only \
    "$CANDIDATE_IMAGE" sh -ec 'tar -xf - && node scripts/run-migrations.js && node probe.ts'
