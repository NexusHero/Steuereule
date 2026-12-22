# Production release evidence

The [CRA](https://eur-lex.europa.eu/eli/reg/2024/2847/oj) report on each commit is an inventory. Only the release guard evaluates the signed product decision. An approval means the internal release policy passed. It cannot certify compliance or establish that a referenced external record is truthful.

## Before the first tag

1. Limit creation and modification of release tags and changes to the workflows and public keys. Require separate reviewers for production and app stores. Keep the existing cloud identity restrictions. A tag runs the workflow stored on that commit. Prohibit deployments from legacy tags lacking this guard through environment and cloud policy. Rebuild historical fixes on current main.
2. The release authority and an independent reviewer each keep their own Ed25519 signing key outside GitHub. Put their distinct SPKI PEM public keys in repository variables `CRA_RELEASE_PUBLIC_KEY` and `CRA_INDEPENDENT_PUBLIC_KEY`. Verify custody and fingerprints out of band. On revocation replace the affected key, cancel active releases, review prior approvals and repeat the complete workflow. Different keys alone do not prove organizational independence.
3. Record the 22 operational controls per [SECURITY.md](../../SECURITY.md) in `scripts/ci/security-evidence.json` through review. Use opaque IDs only. Keep source records in the restricted evidence archive. A first release needs rehearsals on staging and an independent assessment. Failed, absent and stale records block production. Never record a future exercise as completed.
4. Decide the scope of each distribution, including native apps and required remote services. Record the manufacturer, risk assessment, expected useful life, supported versions and update policy. Use [the Annex II and VII inventory](../../docs/security/cra-documentation.html). Review each open item against the actual version, including controls that only exist in infrastructure code. Document applicability, reasons, mitigations, verification results and any required conformity assessment. An unresolved applicable requirement cannot be approved.

## Prepare a draft release

Use the tagged tree on main. The following commands only create files locally. Store the working directory outside the checkout.

```bash
export GITHUB_REPOSITORY=NexusHero/Steuereule
export GITHUB_REF_NAME="$(git describe --tags --exact-match HEAD)"
export GITHUB_SHA="$(git rev-parse HEAD)"
out="$(mktemp -d)"
node scripts/ci/cra-release.mjs --template > "$out/cra-approval.json"
```

Complete all fields before signing. Files on a public release are public. Use the approved business imprint, the designated CSIRT identifier, role aliases and opaque archive references. Never attach raw incidents, tax data, private audit reports or keys.

- Set `scope` to `inside` with classification `standard`, `important-I`, `important-II` or `critical`, the procedure and HTTPS declaration location. For `outside` supply a substantive scopeReason and an archived opinion. Both routes require every control. For non-applicable items review the reason and cite its record.
- Each of the 22 Annex I entries and nine additional decisions requires separate owner and reviewer aliases, a record ID, the lowercase SHA-256 digest of the archived evidence, review date and exclusive expiry date. Set approved only after inspecting the original and verifying its digest. Both signers attest to the whole manifest, including the operations digest. The runner cannot inspect the private originals.
- All dates use UTC. Approval is valid from issued until expires, at most seven days. Internal minima from the release check are five years for support and ten years for retention, or longer when support extends further. Provide margin for deployment. Assess expected lifetime and legal obligations separately. Publish the end date before purchase and make security updates available for the required duration. Do not shorten existing commitments on a new release.
- Record two completed exercises within the last 90 days under drills. Use UTC timestamps with seconds, for example `2026-01-01T10:00:00Z`. The exercises concern separate scenarios. Simulate reporting to a test recipient only. Review on-call delivery, escalation, applicable user notifications, follow-up actions and retests. Keep the primary evidence under reporting.

Generate and review the German guide. Each signer uses their own signing system on exactly the same bytes. With OpenSSL 3 each signer runs the signing command independently, using role release or independent.

```bash
node scripts/ci/cra-release.mjs --notice < "$out/cra-approval.json" > "$out/cra-user-information.md"
openssl pkeyutl -sign -rawin -inkey "$SIGNING_KEY" -in "$out/cra-approval.json" -out "$out/cra-$ROLE.sig"
```

Attach the JSON, guide, `cra-release.sig` and `cra-independent.sig` to the draft. Check that the signed details match the actual imprint and store listings. Publishing a GitHub Release starts verification and makes its metadata public. Do not include binaries in the draft. Public store distribution still requires the separate store review.

## Decisions and recovery

The collector reads the latest main push runs of CI, Quality, Security, CodeQL and Load for that SHA. Every mapped job must have succeeded within seven days. Both Trivy results must have zero HIGH or CRITICAL findings including entries without a fix. Neither ignore files nor signatures override this rule. Missing inventories, missing scan inputs, open serious Dependabot alerts, high ZAP findings, blocking or expired dependency decisions, and incomplete collection also block. Correct the source issue and produce new evidence.

An automatic retry can repeat a failed job when a different job had no runner. Keep every failure of a mapped job from the selected main runs in the investigation record. A subsequent pass still requires an entry in `retests`, keyed by the failed job ID, with the same fields as an approved review and the numeric `passedJob` ID of the successful retest. Review no earlier than the day of the retest. Current failures and outstanding scan blockers cannot be signed away. Carry unresolved issues from earlier commits and pull requests forward in the supply review, including the original alerts and remediation records.

The guard writes JSON and Markdown even on a failed collection. Production images, rollout, store builds and OTA recheck the same run's receipt, tag, signatures and dates after approval. Receipts expire after 24 hours. Rerun the whole release, including the guard, after failure or expiry. A deliberate rollback still needs current evidence. Automatic rollback inside an ongoing deployment retains its emergency behavior. Staging remains available for rehearsals.

After deployment the release contains a public summary keyed by run and attempt plus SBOMs. Before the 90-day workflow artifact expires, archive the complete receipt, original documents, signatures, key history, inventory, test results, release assets and proof of actual delivery under restricted access. Verify retrieval and integrity through retainUntil. Retain the technical file and declaration for at least ten years after placement on the market or the support period if longer (Article 13). Archive the actual release date and extend retention when necessary.

## Incident response

Follow the [runbook](../../docs/sre/incident-runbook.html) immediately. `node scripts/ci/cra-incident.mjs incident < private-timeline.json` or `vulnerability` calculates UTC deadlines using the drill fields. It exits unsuccessfully for incomplete or late timelines. Report without undue delay and escalate before the displayed limits. The tool neither submits reports nor monitors live incidents. Confirm the competent coordinator and use the [Single Reporting Platform](https://digital-strategy.ec.europa.eu/en/policies/cra-reporting). Keep receipts outside GitHub. Calendar calculations are operational aids and require review for the applicable jurisdiction.
