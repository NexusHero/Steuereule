#!/usr/bin/env bash
# One command for the two generated files that go stale when an API route, DTO or description changes:
# apps/api/openapi.json (from the NestJS controllers) and packages/api-client/src/generated (from that file, with
# orval). CI checks both ("OpenAPI spec freshness" and "API client freshness" in quality.yml) and fails on any
# difference; run this from anywhere in the checkout, then commit the result:
#   scripts/ci/regenerate-api-contract.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
pnpm --filter @steuereule/api openapi:spec
pnpm --filter @steuereule/api-client run generate
git status --short -- apps/api/openapi.json packages/api-client/src/generated
