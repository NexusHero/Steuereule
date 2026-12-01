#!/usr/bin/env bash
# The network settings of the Cloud Run services and the migrate job, in every stage that needs them. Both GitHub
# environment variables are optional: unset, they keep what the deploy did before the edge and the egress allowlist
# existed (GCP_VPC_EGRESS=private-ranges-only, GCP_RUN_INGRESS=all), so turning those on is a deliberate step.
# A value that is set must be one of the two allowed ones. The result goes to GITHUB_ENV for the later steps.

set -e

egress="${VPC_EGRESS:-private-ranges-only}"
ingress="${RUN_INGRESS:-all}"
case "$egress" in private-ranges-only|all-traffic) ;; *)
  echo "::error::GCP_VPC_EGRESS is '$egress'; it must be private-ranges-only or all-traffic (or unset)."
  exit 1 ;;
esac
case "$ingress" in all|internal-and-cloud-load-balancing) ;; *)
  echo "::error::GCP_RUN_INGRESS is '$ingress'; it must be all or internal-and-cloud-load-balancing (or unset)."
  exit 1 ;;
esac
{
  echo "VPC_EGRESS=$egress"
  echo "RUN_INGRESS=$ingress"
} >> "$GITHUB_ENV"
echo "::notice::Cloud Run egress: $egress, ingress: $ingress"
