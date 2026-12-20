#!/usr/bin/env bash
set -euo pipefail

file=Start-TrustRed.html
digest=
release="$RUNNER_TEMP/installer-release"
actual=$(docker buildx imagetools inspect synitio/trustred-cms:latest | awk '$1 == "Digest:" {print $2}')
[[ "$actual" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1

# Documentation edits must not change the installer. Preserve the verified public
# copy even after the original Actions artifact expires. Bootstrap from a promotion
# when the site has never been deployed.
if [[ "${GITHUB_EVENT_NAME:-}" == push ]]; then
  base=https://synit-io.github.io/trustred-cms
  status=$(curl -sS --retry 3 -o "$RUNNER_TEMP/checksums" -w '%{http_code}' "$base/SHA256SUMS")
  case "$status" in
    200)
      mkdir "$release"
      curl -fsS --retry 3 "$base/$file" -o "$release/$file"
      expected=$(awk '$2=="Start-TrustRed.html" {print $1}' "$RUNNER_TEMP/checksums")
      [[ "$expected" =~ ^[a-f0-9]{64}$ ]] || exit 1
      echo "$expected  $release/$file" | shasum -a 256 -c -
      digest=$actual
      ;;
    404)
      PROMOTION_RUN=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/promote.yml/runs?branch=main&status=success&per_page=1" --jq '.workflow_runs[0].id')
      ;;
    *) echo "Unexpected Pages response: $status" >&2; exit 1 ;;
  esac
fi

if [[ -z "$digest" ]]; then
  [[ "$PROMOTION_RUN" =~ ^[1-9][0-9]*$ ]] || exit 1
  # A direct dispatch may retry publication but cannot select a different image.
  run=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$PROMOTION_RUN")
  commit=$(jq -er '
    select(.path == ".github/workflows/promote.yml" and .event == "workflow_dispatch"
      and .head_branch == "main")
    | .head_sha' <<<"$run")
  # A Pages-only rerun may have a different attempt number from the promotion.
  attempt=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$PROMOTION_RUN/jobs?filter=all" |
    jq -er '[.jobs[] | select(.name == "promote" and .conclusion == "success") | .run_attempt] | max')
  [[ "$commit" =~ ^[0-9a-f]{40}$ && "$attempt" =~ ^[1-9][0-9]*$ ]] || exit 1

  gh run download "$PROMOTION_RUN" --name "release-$commit-$attempt" --dir "$release"
  digest=$(jq -er --arg commit "$commit" --arg run "$PROMOTION_RUN" '
    select(.commit == $commit and .promotionRun == $run and .alias == "latest"
      and .image == "synitio/trustred-cms" and .workerSmoke == "passed" and .importSmoke == "passed")
    | .digest' "$release/release.json")
fi
[[ "$actual" == "$digest" ]] || { echo 'Promotion does not match latest.' >&2; exit 1; }
[[ -f "$release/$file" && ! -L "$release/$file" ]]
grep -Fq "synitio/trustred-cms@$digest" "$release/$file"
test -f out/pages/index.html
cp "$release/$file" out/pages/
cd out/pages
zip -q Start-TrustRed.zip "$file"
shasum -a 256 "$file" Start-TrustRed.zip > SHA256SUMS
