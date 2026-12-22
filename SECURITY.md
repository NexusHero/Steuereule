# Security

## Reporting a vulnerability

Please report a suspected vulnerability privately, not in a public issue: on GitHub open the **Security** tab of
this repository and choose **Report a vulnerability**. The report is visible only to the maintainers.

Include what you can of: the affected part (API, web app, MCP access, infrastructure), the steps to reproduce,
and what an attacker could reach. Please do not use real personal or tax data in a report.

We read every report and answer in the advisory thread. There is no bug bounty.

## Response times

| Step | Time |
| --- | --- |
| First answer to a report | within 5 working days |
| Assessment (confirmed or not, severity by CVSS 3.1) | within 10 working days of the report |
| Fix deployed, severity critical | within 7 days of the assessment |
| Fix deployed, severity high | within 30 days of the assessment |
| Fix deployed, severity medium or low | within 90 days of the assessment |

These deadlines include third-party dependencies. Review routine library updates weekly with Dependabot.
If a fix takes longer, the reporter hears why in the advisory thread, with a new date.

## Publishing a fixed vulnerability

A confirmed vulnerability is published as a GitHub security advisory of this repository once its fix is
deployed, at the latest 7 days after the deployment. The advisory states:

- a description of the vulnerability,
- the affected part and the commits or releases before the fix,
- the impact: what an attacker could read, change or stop,
- the severity (CVSS 3.1 score and vector), and a CVE where one was requested,
- the remediation: the fixing commit or release, and whether users have to do anything themselves.

The reporter is credited unless they ask not to be. A report that turns out not to be a vulnerability is closed
in its thread without an advisory.

## Scope

Report findings on the current `main` branch and supported releases, including reachable dependencies.
For releases using the CRA guard, see `cra-user-information.md` attached to the relevant release for its
security support end date and contact details. Report missing information through the private channels above.
See the [production evidence procedure](scripts/ci/CRA-RELEASE.md) for signing, release conditions and retention.
An actively exploited vulnerability or severe security incident requires immediate escalation under
[the incident runbook](docs/sre/incident-runbook.html), independently of the routine response targets above.

## What is already checked

Every pull request runs secret scanning (gitleaks), static analysis (Semgrep with rules for NestJS and data
protection, CodeQL, SonarQube Cloud), a dependency audit, container and infrastructure scans (Trivy), and a dynamic scan
of the production containers (OWASP ZAP). `docs/ci-pipeline.html` lists the checks and what each one proves.

### Reading the evidence report

After each monitored workflow finishes, including a failed run, open **Actions → Security report** for that
commit. The latest snapshot updates the PR comment. The summary and the 90-day `security-report` artifact
contain Markdown and machine-readable JSON. Archive a copy with the release record before GitHub retention ends.
The report reads the catalogue and documents on the default branch. The snapshot records that revision
separately from the commit whose checks ran. Changes to this reporting workflow take effect after merge.

The catalogue maps all 22 CRA Annex I entries and a subset of
[OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en). Each ASVS row describes only the
evidence in scope. Use the job link and the test paths under the linked CRA entry to review it. A job result
covers its whole suite. A failing suite needs investigation before attributing the failure to a requirement.
The report makes no ASVS level, legal applicability or conformity determination.

- The policy job checks the retention table against the product and checks the order of remediation deadlines.
  Review the adequacy of the periods and actual deletion records separately.
- The build and report reader check that all three expected CycloneDX inventories contain named, typed
  components. This does not establish completeness of the dependency graph or origin of each package.
- Pending checks, absent artifacts and interrupted evidence collection are visible. A snapshot can be
  provisional. Review the most recent run for the commit after all pipelines finish. A failed collection
  still fails the job and leaves its partial report in Actions.

To reproduce locally with exported check metadata and optional downloaded evidence, run
`node scripts/ci/security-report.mjs --runs runs.json --scans scans --sha COMMIT --repo OWNER/REPO --out report`.
Use a JSON array of check runs with id, name, status, conclusion and completed_at. Omit the scans argument
when no artifacts are available. Never commit raw scan results or private operational records.

## Operations and release evidence

Reports also reach the maintainer at **suhay.sevinc@gmail.com**. Send a short description first, without personal
data, credentials or sensitive attachments. Both web services publish the reporting channels at
`/.well-known/security.txt`. Review the mailbox and renew the expiry in `e2e/cross-origin/security.txt`
before 2027-11-30. Both images ship this file. The deployment checks both responses against the release copy.

Run `node scripts/ci/security-operations.mjs` locally or open the Quality or weekly Pipeline health job summary.
The dashboard covers 22 operational measures, separate from the CRA catalogue. Use
`node scripts/ci/security-operations.mjs --require-current` for the full readiness review. It exits nonzero
for any missing, failed or expired record. Ordinary CI validates the register even while evidence is pending.
The dashboard does not authorize deployments, establish independence or certify compliance.

### How to record a review

Keep the original record in restricted storage. Include scope, environment, commit or release, UTC times, operator,
reviewer, observed result, deviations, corrective owner, deadline and retest. Use only role aliases and opaque
references in the public repository. Submit the latest result (including failures) by reviewed PR in
`scripts/ci/security-evidence.json`. Git history preserves earlier results. Example format only:

```json
{
  "access": {
    "date": "2026-12-01",
    "owner": "iam-lead",
    "reviewer": "ops-review",
    "reference": "OPS-123",
    "result": "pass"
  }
}
```

The reviewer must inspect the original record, verify a different person performed the work and confirm the
scope still matches the release. Replace a superseded result immediately after a material change. Never rely on
the renewal date alone. Review the dashboard monthly, assign missing items to named people privately and
escalate overdue work to the operator. Close P0 before handling real tax data. A high rating requires current
records for the whole area and human sign-off on their substance.

### Recovery exercise

1. SRE and the operator agree on maximum downtime (RTO) and maximum data loss (RPO) **before** the exercise.
   Record the objectives and start time. Use an isolated staging project with synthetic accounts, a known
   encrypted field, a receipt with a recorded checksum, a deleted account and a retained record. Disable outbound
   delivery. Record the last committed marker and intended recovery timestamp.
2. Follow the [backup drill](docs/sre/incident-runbook.html#backup-drill) for the application database. Provision
   staging per [infrastructure setup](infra/README.md) with the drill enabled. After a successful manual run, set
   repository variable `STAGING_BACKUP_DRILL=enabled` for monthly staging restores. Review comparison, duration
   and cleanup. Production remains a separately approved quarterly exercise. Record the monthly run as `restore`.
3. Separately rehearse loss of the project. Build a fresh isolated environment from the reviewed infrastructure,
   restore the application database to the agreed time, recover the corresponding keystore and receipt objects,
   and bring up the matching application version. Use the common recoverable window. The seven-day database
   window alone cannot promise seven days of usable receipt keys. Stop if the required material is unavailable.
4. Before reopening service, reconcile deletions since the restore point and preserve applicable holds. Confirm the
   synthetic account reads its original field and receipt through the app, the checksum matches, the deleted
   account remains deleted and the retained record has the expected disposition. Measure elapsed time through
   successful application validation and data loss from the last committed marker to the latest recovered one.
5. Remove temporary resources, verify removal and record exceptions. For `recovery` add numeric `rtoMinutes`,
   `elapsedMinutes`, `rpoMinutes`, `lossMinutes` and a `checks` object with boolean results for `freshProject`,
   `pointInTime`, `keys`, `fields`, `receipts`, `deletion`, `application` and `cleanup`. Record a failed
   attempt even if metrics are unavailable. A database-only restore cannot satisfy this review.

### Operating controls and acceptance criteria

| Record | Work and evidence required |
| --- | --- |
| staging | Apply reviewed staging configuration. Compare the deployed services, ingress, egress, alert recipients and Cloud Armor enforcement with the approved plan. Record differences and approvals. |
| release | Rehearse staged promotion and rollback. Retain the successful release run, image digests, signature verification, provenance, attached SBOMs and post-deploy results. Record production confirmation separately. |
| mfa | Require MFA for human administrators at the GitHub organization, cloud identity provider and other privileged consoles. Have a second administrator verify policy coverage and recovery arrangements. Record exceptions as failures. Consumer passkeys do not prove this control. |
| access | Each quarter reconcile human access, service identities and environment reviewers with assignments. Remove obsolete grants, review emergency access and record approvals and closure dates. |
| dpia | Resolve each operator decision in the [assessment](docs/legal/dpia-app.html), document residual risks and obtain dated privacy and operator approval for the deployed scope. Reopen for changed processing. |
| monitoring | Route Cloud Monitoring policies in infra/gcp/monitoring.tf to the staffed channel. Deliver a synthetic alert, record acknowledgment and exercise escalation to the backup contact. |
| incident | Simulate unavailable receipts following a deployment. Assign incident lead, operations, privacy and communications. Log detection, acknowledgment, impact decision, recovery, communication decision and closure. Compare timestamps with agreed targets. Rehearse missed acknowledgment and track actions to retest. |
| contact | Verify both deployed security.txt responses and confirm a synthetic email is received and assigned. Check private GitHub reporting and mailbox coverage. |
| passkey | With a test account, enroll in account security, sign out, sign in on a supported browser and confirm cancellation leaves the password option usable. Check a browser without WebAuthn. |
| notice | For a security release add an approved entry with unique id and de/en text in apps/mobile-web/src/screens/shared/security-notices.json. State affected versions, fixed version and user action. Verify login and account security in both languages on the released build. Remove only after review. Arrange separate communication for users who cannot open the updated app. |
| retention | Reconcile deletion jobs and storage settings with [RETENTION](packages/core/src/common/product-limits.ts). Use the retention schedule below. Sample synthetic records on both sides of each applicable cutoff. Review holds before release and reapply deletions after restores. |
| keys | Name a custodian and deputy for each key class. Track version, purpose, creation, planned rotation and retirement without key material. Rehearse rotation, restore and rollback on synthetic records. Retire only after dependency and retention review. Confirm deletion remains effective. |
| vendors | Review hosting, model, email and monitoring providers every six months and on changes. Record data categories, regions, subprocessors, terms, retention, incident contact, deletion confirmation and exit plan. |
| sdlc | Before design approval update the threat model and data inventory. Require peer review and relevant automated tests. Sample a release quarterly from change request through reviewed commit, CI, signed artifact, rollback plan and post-release review. |
| training | At onboarding and annually run an exercise on synthetic data handling, private reporting, alert escalation and recovery. Record attendance privately and repeat missed or unsuccessful exercises. |
| ai | Inventory model inputs, destinations, consent and retention for each feature. Treat model output as untrusted. Keep tool permissions scoped to the granted account and purpose. Require explicit human approval for consequential actions. Review revocation, provider changes and data minimization with synthetic cases against the [assistant assessment](docs/legal/agent-access-dpia-stberg.html). |

### Retention schedule

The ASVS policy check compares these periods and units with the product constants. The application's
retention tests separately check enforcement. The receipt bucket has a seven-day soft-delete window.

| Product setting | Amount | Unit | Starting point or scope |
| --- | --- | --- | --- |
| `guestDataDays` | 30 | days | Last guest write |
| `guestCookieDays` | 180 | days | Guest cookie lifetime |
| `sessionIdleDays` | 7 | days | Last session use |
| `sessionAbsoluteDays` | 30 | days | Sign-in |
| `databaseBackups` | 7 | backups | Application database |
| `databasePitrDays` | 7 | days | Database recovery logs |
| `keystoreBackups` | 2 | backups | Receipt key store |
| `keystorePitrDays` | 1 | days | Key store recovery logs |
| `legalHoldPaymentYears` | 8 | years | End of payment year |
| `legalHoldFilingVersionYears` | 4 | years | End of submission year |
| `auditLogYears` | 3 | years | Access event |
| `endedLoginRecordDays` | 30 | days | End of login record |
| `unverifiedAccountDays` | 30 | days | Registration, minimum |
| `unverifiedWarningDays` | 7 | days | Warning, additional minimum condition |

### Independent confirmation

* **external** — Before go-live commission an independent professional assessment. Agree on written authorization,
  scope, test environment, synthetic data, stop conditions and confidential handling. Require a signed report,
  remediation decisions and independent retest. Keep reports outside GitHub. Do not mark unresolved material
  issues as passed.
* **annual** — Every year and after material scope changes obtain a separate independent review of the deployed
  product, operating controls and recovery evidence. Document reviewer independence, limitations and follow-up.
* **isms** — Maintain the assessment scope, asset owners, risk register, control applicability decisions, supplier
  records, internal audit, corrective actions and management review. Have an independent reviewer assess readiness.
  Record certification only after receiving an actual certificate covering the stated scope.
