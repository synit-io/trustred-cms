#!/usr/bin/env bash
set -euo pipefail

image=synitio/trustred-cms
[[ "$GITHUB_EVENT_NAME" == workflow_dispatch && "$GITHUB_REF" == refs/heads/main ]] || exit 1
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]] || exit 1
tag="$image:sha-$GITHUB_SHA"
schema=$(awk -F"'" '/^export const courseSchema = / {print $2}' scripts/course-schema.ts)
[[ "$schema" =~ ^[0-9]{8}_[0-9]{6}_[a-z_]+$ ]] || exit 1

check_main() {
  local main
  main=$(git ls-remote --exit-code origin refs/heads/main)
  [[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" && "${main%%[[:space:]]*}" == "$GITHUB_SHA" ]] || exit 1
}

check_digest() {
  local found
  found=$(docker buildx imagetools inspect "$1" | awk '$1 == "Digest:" {print $2}')
  [[ "$found" == "$DIGEST" ]] || exit 1
}

check_main
if [[ "$1" == candidate ]]; then
  docker tag "$image:candidate" "$tag"
  DIGEST=$(docker push "$tag" | awk '$2 == "digest:" {print $3}')
  [[ "$DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
  check_digest "$tag"
  jq -n --arg commit "$GITHUB_SHA" --arg digest "$DIGEST" --arg image "$image" \
    --arg migration "$schema" --arg run "$GITHUB_RUN_ID" --arg attempt "$GITHUB_RUN_ATTEMPT" \
    '{commit:$commit, image:$image, digest:$digest, migration:$migration, transferFormat:1,
      candidateRun:$run, attempt:$attempt, livePayments:false, workerSmoke:"passed", importSmoke:"passed"}' > candidate.json
  echo "Candidate $tag → $image@$DIGEST" >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

[[ "$CANDIDATE_RUN" =~ ^[1-9][0-9]*$ && "$DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
[[ "$ACCEPTANCE" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$ ]] || exit 1
if [[ "$1" == verify ]]; then
  attempt=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$CANDIDATE_RUN" |
    jq -er --arg commit "$GITHUB_SHA" 'select(.path == ".github/workflows/ci-main.yml"
      and .event == "workflow_dispatch" and .head_branch == "main" and .head_sha == $commit
      and .conclusion == "success") | .run_attempt')
  [[ "$attempt" =~ ^[1-9][0-9]*$ ]] || exit 1
  gh run download "$CANDIDATE_RUN" --name "candidate-$CANDIDATE_RUN-$attempt" --dir "$RUNNER_TEMP/verified"
  jq -e --arg digest "$DIGEST" --arg commit "$GITHUB_SHA" --arg schema "$schema" \
    --arg image "$image" --arg run "$CANDIDATE_RUN" --arg attempt "$attempt" \
    'select(.commit == $commit and .image == $image and .digest == $digest and .migration == $schema
      and .candidateRun == $run and .attempt == $attempt and .transferFormat == 1
      and .livePayments == false and .workerSmoke == "passed" and .importSmoke == "passed")' \
    "$RUNNER_TEMP/verified/candidate.json" > verified.json
elif [[ "$1" == promote ]]; then
  jq -e --arg digest "$DIGEST" --arg commit "$GITHUB_SHA" --arg run "$CANDIDATE_RUN" \
    '.digest == $digest and .commit == $commit and .candidateRun == $run' verified.json >/dev/null
  # Finish installer packaging before mutating the production alias.
  jq --arg evidence "$ACCEPTANCE" --arg promotion "$GITHUB_RUN_ID" \
    '. + {acceptance:$evidence, promotionRun:$promotion, alias:"latest"}' verified.json > pending.json
  node deploy/package.ts pending.json
  test -s Start-TrustRed.html
  check_main
  check_digest "$tag"
  # Copy the existing manifest by digest. Never rebuild or wrap a single-platform image.
  docker buildx imagetools create --prefer-index=false --tag "$image:latest" "$image@$DIGEST"
  check_digest "$image:latest"
  jq '. + {promotedAt:(now|todateiso8601)}' pending.json > release.json
  echo "Verified $image:latest → $image@$DIGEST" >> "$GITHUB_STEP_SUMMARY"
else
  exit 1
fi
