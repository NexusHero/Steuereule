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

The supported version is the current `main` branch. Findings in third-party dependencies are welcome when they
are reachable through this application.

## What is already checked

Every pull request runs secret scanning (gitleaks), static analysis (Semgrep with rules for NestJS and data
protection, SonarQube Cloud), a dependency audit, container and infrastructure scans (Trivy), and a dynamic scan
of the production containers (OWASP ZAP). `docs/ci-pipeline.html` lists the checks and what each one proves.

After the pipelines of a commit have finished, `security-report.yml` holds their results against Annex I of the
Cyber Resilience Act and says which requirements passing checks back, which are only documented and which are
open (`scripts/ci/cra-catalogue.json`). The report is evidence, not a conformity assessment.
