#!/usr/bin/env bash
# Sign the three images of this deploy with cosign, keyless: the certificate comes from Sigstore's Fulcio for the
# GitHub OIDC token of this job, so there is no signing key to keep, and the signature is recorded in the Rekor
# transparency log. The signature is stored in Artifact Registry next to the image. Every signature is verified
# right away against the identity of this workflow, so a deploy whose signature cannot be checked fails here.
#
# Verify by hand (any machine with cosign):
#   cosign verify <registry>/api@sha256:<digest> \
#     --certificate-oidc-issuer https://token.actions.githubusercontent.com \
#     --certificate-identity-regexp '^https://github.com/<owner>/<repo>/\.github/workflows/deploy\.yml@'

set -e

# A reusable workflow signs as itself (job_workflow_ref), also when release.yml calls it.
identity="^https://github.com/${GITHUB_REPOSITORY}/\\.github/workflows/deploy\\.yml@"
for image in "$API_IMAGE" "$WEB_IMAGE" "$WEBSITE_IMAGE"; do
  if [[ "$image" != *@sha256:* ]]; then
    echo "::error::$image is not pinned by digest; refusing to sign a tag."
    exit 1
  fi
  cosign sign --yes "$image"
  cosign verify "$image" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp "$identity" >/dev/null
  echo "::notice::Signed and verified $image"
done
