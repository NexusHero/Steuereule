#!/usr/bin/env bash
# The gate before an image runs (migrate job, Cloud Run services): its cosign signature and its SLSA build
# provenance must verify, both for the identity of this repository's deploy.yml. A deploy whose image is unsigned,
# signed by anyone else, or built without provenance from this repository stops here. Arguments: the names of the
# variables that hold the images, pinned by digest.
#
# By hand (any machine with cosign and gh):
#   cosign verify <image>@sha256:<digest> --certificate-oidc-issuer https://token.actions.githubusercontent.com \
#     --certificate-identity-regexp '^https://github.com/<owner>/<repo>/\.github/workflows/deploy\.yml@'
#   gh attestation verify oci://<image>@sha256:<digest> --repo <owner>/<repo> \
#     --signer-workflow <owner>/<repo>/.github/workflows/deploy.yml

set -e

: "${GITHUB_REPOSITORY:?}"
# A reusable workflow signs as itself (job_workflow_ref), also when release.yml calls it.
identity="^https://github.com/${GITHUB_REPOSITORY}/\\.github/workflows/deploy\\.yml@"
for var in "$@"; do
  image="${!var}"
  if [[ "$image" != *@sha256:* ]]; then
    echo "::error::$var is not pinned by digest ($image); only a digest can be verified."
    exit 1
  fi
  if ! cosign verify "$image" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp "$identity" >/dev/null; then
    echo "::error::$image has no valid cosign signature from $GITHUB_REPOSITORY's deploy.yml. Refusing to run it."
    exit 1
  fi
  if ! gh attestation verify "oci://$image" --repo "$GITHUB_REPOSITORY" \
    --signer-workflow "$GITHUB_REPOSITORY/.github/workflows/deploy.yml" >/dev/null; then
    echo "::error::$image has no SLSA build provenance from $GITHUB_REPOSITORY's deploy.yml. Refusing to run it."
    exit 1
  fi
  echo "::notice::Verified signature and build provenance of $image"
done
