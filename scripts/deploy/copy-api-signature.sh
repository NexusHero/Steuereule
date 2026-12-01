#!/usr/bin/env bash
# Production promotes the API image staging ran (provide-api-image.sh). The registry copy carries the image, not its
# cosign signature, which lives under its own tag in the staging registry. Copy the signature next to the promoted
# image, so verify-images.sh can check it before the image runs; the build provenance is found by digest through
# GitHub and needs no copy.

set -e

if [[ "$TARGET_ENV" != production ]]; then
  echo "::error::Only a production deploy promotes an image (this is '$TARGET_ENV')."
  exit 1
fi
source_image="$PROMOTE_FROM_REGISTRY/api@$API_IMAGE_DIGEST"
# The destination is the promoted tag (same digest); with --only=sig only the signature is written.
cosign copy --only=sig --force "$source_image" "$API_IMAGE_NAME:$APP_VERSION"
echo "::notice::Copied the staging signature of $source_image to $API_IMAGE_NAME"
