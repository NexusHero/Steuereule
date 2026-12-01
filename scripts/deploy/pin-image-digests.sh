#!/usr/bin/env bash
# Pin the web and website images of this deploy by digest, as provide-api-image.sh does for the API image. From
# here on WEB_IMAGE and WEBSITE_IMAGE are <registry>/<name>@sha256:<digest>: Cloud Run deploys exactly these
# bytes, and the signature and the provenance attestation refer to the same digest. For each of the three images
# <NAME>_IMAGE_NAME (repository without tag or digest) and <NAME>_IMAGE_DIGEST are exported for the attestations.

set -e

digest_of() {
  gcloud artifacts docker images describe "$1" --format='value(image_summary.digest)'
}

for var in WEB_IMAGE WEBSITE_IMAGE; do
  image="${!var}"
  digest="$(digest_of "$image")"
  if [[ "$digest" != sha256:* ]]; then
    echo "::error::No digest for $image in Artifact Registry: was it pushed?"
    exit 1
  fi
  name="${image%%@*}"
  name="${name%:*}"
  {
    echo "$var=$name@$digest"
    echo "${var}_NAME=$name"
    echo "${var}_DIGEST=$digest"
  } >> "$GITHUB_ENV"
done

if [[ "$API_IMAGE" != *@sha256:* ]]; then
  echo "::error::API_IMAGE is not pinned by digest ($API_IMAGE): provide-api-image.sh must run first."
  exit 1
fi
{
  echo "API_IMAGE_NAME=${API_IMAGE%%@*}"
  echo "API_IMAGE_DIGEST=${API_IMAGE##*@}"
} >> "$GITHUB_ENV"
