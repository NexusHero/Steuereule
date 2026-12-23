# Agent Skills & Process Reference (`Documentation/`)

> **Looking for the SteuerEule system architecture, ADRs, or operational docs?**
> The authoritative system documentation is published at **[https://nexushero.github.io/Steuereule/](https://nexushero.github.io/Steuereule/)** and lives in [`docs/`](../docs/index.html) (enforced in CI by `register-check`, `adr-check`, `docs-site-check`, `data-model-doc.test.ts`, and `subsystems-doc.test.ts`).

For **SteuerEule 2.0**, start with the [product walkthrough](../README.md#steuereule-20).
The [roadmap](../docs/roadmap-2.0.html) connects the five workflows to their [GitHub milestone](https://github.com/NexusHero/Steuereule/milestone/3),
[local browser checks](../e2e/harness/README.md#steuereule-20) and [production release requirements](../scripts/ci/CRA-RELEASE.md).

This `Documentation/` folder contains **reusable AI coding-agent playbooks and skill templates** (TDD, bug diagnosis, domain modeling, code review, grilling) referenced by `.agents/skills/` and `.claude/`. It is not the product or architecture documentation of SteuerEule.
