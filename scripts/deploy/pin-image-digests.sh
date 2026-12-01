#!/usr/bin/env bash
# Pin images of this deploy by digest. Arguments: the names of the variables that hold the images, e.g.
# `pin-image-digests.sh WEB_IMAGE WEBSITE_IMAGE`. A variable that holds a tag is rewritten to
# <registry>/<name>@sha256:<digest> (looked up in Artifact Registry); one that is already pinned (API_IMAGE, see
# provide-api-image.sh) stays. For each, <VAR>_NAME (repository without tag or digest) and <VAR>_DIGEST are exported
# for the signature, the attestations and the check before the deploy (verify-images.sh).

set -e

digest_of() {
  gcloud artifacts docker images describe "$1" --format='value(image_summary.digest)'
}

for var in "$@"; do
  image="${!var}"
  if [[ -z "$image" ]]; then
    echo "::error::$var is empty."
    exit 1
  fi
  if [[ "$image" == *@sha256:* ]]; then
    name="${image%%@*}"
    digest="${image##*@}"
  else
    digest="$(digest_of "$image")"
    if [[ "$digest" != sha256:* ]]; then
      echo "::error::No digest for $image in Artifact Registry: was it pushed?"
      exit 1
    fi
    name="${image%:*}"
  fi
  {
    echo "$var=$name@$digest"
    echo "${var}_NAME=$name"
    echo "${var}_DIGEST=$digest"
  } >> "$GITHUB_ENV"
done
