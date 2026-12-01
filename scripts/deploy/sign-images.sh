#!/usr/bin/env bash
# Sign images of this deploy with cosign, keyless: the certificate comes from Sigstore's Fulcio for the GitHub OIDC
# token of this job, so there is no signing key to keep, and the signature is recorded in the Rekor transparency log.
# The signature is stored in Artifact Registry next to the image. Arguments: the names of the variables that hold
# the images, pinned by digest (pin-image-digests.sh). verify-images.sh checks the signature before the image runs.

set -e

for var in "$@"; do
  image="${!var}"
  if [[ "$image" != *@sha256:* ]]; then
    echo "::error::$var is not pinned by digest ($image); refusing to sign a tag."
    exit 1
  fi
  cosign sign --yes "$image"
  echo "::notice::Signed $image"
done
