# Infra

## Active target: Google Cloud Run + Cloud SQL (ADR-0053)

`infra/gcp/` describes one environment in `europe-west4`: Cloud SQL (Postgres 16, private IP only, a separate
keystore instance), a private Cloud Storage bucket for the encrypted receipt files (`receipts.tf`), Memorystore Redis
with AUTH and TLS, Artifact Registry, Secret Manager (empty secrets; the wizard fills them), service accounts, Workload Identity for GitHub Actions, monitoring alerts with an uptime
check, and a budget alert. The Cloud Run services themselves are rolled out by `.github/workflows/deploy.yml`.

What the API needs at runtime is declared once in `apps/api/src/config/production-config.ts`: name, format and
where each value comes from. On a deployment the API refuses to start while any value is missing, malformed or
still a development value published in this repository, and names each one. The unit test
`apps/api/test/config/deployment-wiring.test.ts` compares that list with `deploy.yml`, `infra/gcp/main.tf`, both
Dockerfiles, `docker-compose.prod.yml`, `.env.example` and the wizard, so a value without a path to Cloud Run
fails CI.

### Two environments: staging and production (ADR-0109)

Each environment is its own GCP project with its own OpenTofu state prefix and its own GitHub environment
(`staging`, `production`). The first stack keeps the name `beta` (prefix `steuereule/beta`, resource names
unchanged) and serves as staging.

- **staging** is deployed after every green `Build & E2E` run on `main` once the repository variable
  `DEPLOY_STAGING_AUTO` is `true`, or by hand (Actions, Deploy, Run workflow, from `main`). Until then the automatic run
  skips its jobs; it shows "skipped", not "success", and creates no deployment record. After its smoke test passes,
  staging tags the API image `api:staging-ok-<commit>`.
- **production** is deployed by publishing a GitHub Release for a tag `vX.Y.Z` (ADR-0113). The workflow `Release`
  checks that the tag is on `main` and that CI passed on that commit, then calls `deploy.yml` for the GitHub
  environment `production`, whose required reviewers must approve. The API image is not rebuilt: the one staging
  ran for that commit is copied into the production registry (same digest, checked) and deployed by digest. The
  web and website images are built per environment, because the operator details and the origins are baked in.
  `APP_VERSION` stays the 12-character commit id of the staging build. A deploy runs in two stages of the same
  GitHub environment, `images` (build or promote, sign, attest, verify) and `deploy` (the rollout under the
  per-environment lock); in production the required reviewers approve each. The API goes out as a canary
  (`scripts/deploy/canary-api.sh`): the new revision is smoke-tested on its tag URL, serves 10 % of the traffic for
  10 minutes, and is promoted only if its 5xx ratio stays within 1 % (`scripts/release/canary-decision.mjs`); otherwise
  all traffic goes back to the previous revision and the deploy fails. The deployer reads the request counts with
  `roles/monitoring.viewer`. To deploy a release again, run the `Release`
  workflow from its tag (Actions, Release, Run workflow, choose the tag). A commit must have passed a staging
  deploy, and its image stays promotable for 30 days. The rollout refuses a commit older than the one the service
  runs (its label `commit`), because the images stage holds no lock and a slow build could overtake a newer deploy;
  for a deliberate rollback tick `allow_older`.
- **What the two stacks need for that (ADR-0113, none of it applied yet).** In the production stack nothing extra:
  its workload identity accepts only refs `refs/tags/v*` (derived from `environment = production`). In the
  staging stack set `image_readers = ["serviceAccount:steuereule-deployer@<production project>.iam.gserviceaccount.com"]`
  (`terraform.tfvars.example`) so the production deployer may read the staging registry; apply the production stack
  first, because that service account must exist. In the GitHub environment `production` set
  `GCP_PROMOTE_FROM_REGISTRY=<region>-docker.pkg.dev/<staging project>/steuereule` (the wizard asks for the staging
  project). Then, on GitHub: on the environment `production` required reviewers and a deployment rule for the tag
  pattern `v*` (no branch rule), and a tag ruleset that restricts who may create `v*` tags. A tag run takes
  `release.yml` from the tagged commit, so these settings, not the guard job, are what hold if someone tags a
  commit with a changed workflow.
- **Every deploy variable lives in its GitHub environment, none at repository level.** The deploy lists the
  repository-level ones and refuses to run while any exists, because a repository-level value silently fills
  in for an environment that lacks it. `GCP_ENVIRONMENT` must equal the environment's name. The one
  repository-level variable is the switch `DEPLOY_STAGING_AUTO`.

### First deployment, in order

The wizard does steps 1 to 14; run it from the repo root. It is idempotent: a second run keeps every
secret that already has a value.

```sh
scripts/infra/gcp-setup.sh                         # staging (the "beta" stack)
TF_ENVIRONMENT=production scripts/infra/gcp-setup.sh   # production, in its own project
```

Before you start you need: a Google account with a billing account, `gcloud`, `gh` (logged in as a repository
admin), `tofu` or `terraform`, `openssl`, `curl`, `jq`; a domain whose DNS you control; a Brevo account; a
Stripe account (test mode for staging and the beta); the operator details for the Impressum.

1. Sign in to `gcloud` twice (CLI and Application Default Credentials).
2. Billing account and project; link them.
3. Domain (web on `www.`, API on `api.`), sender address, the address that receives alerts, the monthly budget
   (wizard default 60 EUR for staging, 250 EUR for production; a guideline for Cloud SQL, Redis and Cloud Run together).
4. State bucket (`<project>-tfstate`, versioned, no public access).
5. `tofu apply` with `environment`, `github_environments`, `alert_email`, `api_hostname=api.<domain>` and
   `monthly_budget_eur`. Creates everything listed above. Costs start here.
6. Generated secrets: `GUEST_SESSION_SECRET`, `BETTER_AUTH_SECRET`, `PRISMA_FIELD_ENCRYPTION_KEY`,
   `PRISMA_FIELD_ENCRYPTION_HASH_SALT` (before the first migration, ADR-0109 §12), `KEYSTORE_MASTER_KEY`.
7. Database users (row-level security, P11). Three secrets, two logins on the tax-data instance:
   - `MIGRATE_DATABASE_URL`: the user `steuereule`, created with `gcloud sql users create`. It owns the tables
     and runs migrations, backfills and `rotate:field-key`. Only the migrate job reads this secret; it runs as
     its own service account (`steuereule-migrate`), and the API's account has no access to it.
   - `DATABASE_URL`: the user `steuereule_api`, what the API connects as. The wizard only generates its password
     and stores the URL; the migrate job creates the login from it on every run (`RUNTIME_DATABASE_URL` in the
     job, `apps/api/scripts/runtime-database-login.mjs`): no SUPERUSER, BYPASSRLS, CREATEROLE or CREATEDB,
     owner of nothing, member of `steuereule_app` and of nothing else. Do not create it with `gcloud sql users
     create`: such a user is a member of `cloudsqlsuperuser`, and the API refuses to start as it.
   - `KEYSTORE_DATABASE_URL`: the keystore instance keeps one user for now (see "Residuals" in ADR-0111).
   The migration `…_p11_row_level_security` creates the role `steuereule_app` (no login) that holds the table
   rights; the policies bind it. In production the API checks its login at boot and refuses to start as the
   owner, as a role with one of the attributes above, or as a member of any other role.
   To rotate the API's password: store a new version of `DATABASE_URL` with a new password and deploy; the
   migrate job sets it before the new revision starts. A setup from before this split (where `DATABASE_URL`
   held the owner) is converted by running the wizard again: it gives the owner a new password, which only
   `MIGRATE_DATABASE_URL` holds, and destroys the earlier versions of `DATABASE_URL`, which the API's service
   account could read. The migrate job must run (deploy) before the API starts again: until then the API has
   no valid login. In the local production-shaped stack the keystore shares the server and gets a login of its
   own (`KEYSTORE_RUNTIME_DATABASE_URL` of the migrate service); the API refuses to start if its keystore login
   there is a superuser or can become the owner of the tax-data tables.
8. Brevo: authenticate the sender domain by DNS, store `BREVO_API_KEY`.
9. Stripe (required on a deployment, so the printout never ends in "payment not set up"):
   - two products with a one-time price each, the standard printout and the printout with self-employment;
     store `STRIPE_PRICE_ID` and `STRIPE_PRICE_ID_SELBSTSTAENDIG`;
   - in Settings, Public details, the terms URL `https://www.<domain>/rechtliches/agb` (Checkout asks for
     consent to the terms and refuses without it);
   - `STRIPE_SECRET_KEY` (`sk_test_…` for the beta);
   - a webhook endpoint `https://api.<domain>/v1/zahlung/stripe/webhook` with the events
     `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `charge.refunded`,
     `charge.dispute.created` and `charge.dispute.closed` (refunds and disputes revoke the unlock); store its
     `STRIPE_WEBHOOK_SECRET`.
10. Optional: Google login (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirect URI
    `https://api.<domain>/api/auth/callback/google`).
11. Operator details: `EXPO_PUBLIC_BETREIBER_NAME`, `_ANSCHRIFT`, `_EMAIL` (required), `_VERTRETEN`, `_USTID`.
12. GitHub environment: the wizard creates it with deployments from `main` only, and for production with you as
    required reviewer. **If that call fails** (missing admin rights, or a private repository on a plan without
    environment reviewers), do it by hand before the first deploy: Settings, Environments, New environment;
    Deployment branches and tags: Selected, `main` (staging) or the tag pattern `v*` (production); for production:
    Required reviewers.
13. GitHub environment variables: `GCP_ENVIRONMENT`, `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WIF_PROVIDER`,
    `GCP_DEPLOYER_SA`, `GCP_RUNTIME_SA`, `GCP_MIGRATE_SA`, `GCP_WEB_SA`, `GCP_SQL_INSTANCE`, `GCP_KEYSTORE_SQL_INSTANCE`,
    `GCP_RECEIPT_BUCKET`, `GCP_VPC_NETWORK`, `GCP_VPC_SUBNET`, `APP_DOMAIN`, `EMAIL_FROM`, `TRUSTED_PROXIES` and the operator details, and the
    optional `GCP_VPC_EGRESS` (unset: `private-ranges-only`) and `GCP_RUN_INGRESS` (unset: `all`; the wizard sets it only
    when it has no value yet, so a later run does not undo the cut-over to the load balancer).
    `APP_LINKS_APPLE_TEAM_ID` and `APP_LINKS_ANDROID_FINGERPRINTS` (optional) name the native app the web host serves
    under `/.well-known` for its sign-in link; `scripts/setup/app-stores-wizard.sh` sets them (ADR-0122).
14. First deploy of staging (`gh workflow run deploy.yml --ref main`, which the wizard offers): builds the three
    images, backs up the database, runs the migrate job (hash phase), deploys API and web, smoke-tests them.
    For staging the wizard then offers to set `DEPLOY_STAGING_AUTO=true`. Production has no first-deploy command:
    deploy the commit to staging, then publish a release for it.
15. Domain: verify it in Search Console, create the Cloud Run domain mappings for `www.` (service `steuereule-web`,
    the app), `api.` (`steuereule-api`) and the bare domain (`steuereule-website`, the marketing site, whose links
    go to `www.`), set the DNS records the wizard prints, wait for the certificates (up to about an hour).
16. Check on the real system (OPS-5; none of this has been run against a deployment yet):
    - `https://api.<domain>/v1/health/ready` answers, the web app loads, sign-up mail arrives;
    - the API log shows no rate-limiter degradation warning (Redis over TLS with `REDIS_TLS_CA` works);
    - a receipt upload goes through (upload admission over real HTTP);
    - a test purchase with a Stripe test card unlocks the printout, and the webhook shows as delivered in Stripe;
    - a deliberate error appears as an alert (the log filter `Unhandled error` in `monitoring.tf` matches);
    - the uptime check is green in Cloud Monitoring.
17. `TRUSTED_PROXIES`: read the peer address of a request in the Cloud Run logs. With direct ingress it is in
    `169.254.0.0/16`, which the wizard sets. Change it only if traffic goes through an external load balancer
    (then use the OpenTofu output `trusted_proxies`, which adds the load balancer's own address; see Edge below), and
    deploy again.
18. After the release, run the encryption phase of the identity backfill in the image:
    `node --import tsx scripts/backfill-identity.ts` (ADR-0109 §12).
19. Ask a repository admin to add the four missing required checks (`docs/ci-pipeline.html`, Required checks).

### Rotating the field key (ADR-0008, REQ-003)

`PRISMA_FIELD_ENCRYPTION_KEY` encrypts every column the schema marks `/// @encrypted`. The API writes with it
and reads with it and with every key in `PRISMA_FIELD_DECRYPTION_KEYS`. A new key alone moves a value only when
the app next writes it, so the old key may be dropped only after `rotate:field-key` has re-encrypted the rest.
It takes the columns from the schema annotations, rewrites only values under a retired key, leaves `updatedAt`
and the e-mail hash alone, and is idempotent and resumable.

1. Generate a key (`k1.aesgcm256.$(openssl rand -base64 32)`). Add the current key to
   `PRISMA_FIELD_DECRYPTION_KEYS` (comma-separated, keep earlier ones that are still in use), then make the new
   key the new version of `PRISMA_FIELD_ENCRYPTION_KEY`.
2. Deploy. API and migrate job both carry the decryption keys; new writes use the new key.
3. Re-encrypt the rest in the migrate job, which connects as the migration login (the tables' owner). The API's
   login cannot rewrite the book's append-only rows (the trigger lets only the owner of the table through);
   this job can, and only their encrypted columns:
   `gcloud run jobs execute steuereule-migrate --region <region> --wait --args="-c,cd /repo/apps/api && node --import tsx scripts/rotate-field-encryption-key.ts"`
4. Check: the same command with `rotate-field-encryption-key.ts --check` must end with "every encrypted value
   is under the current key". It exits 1 while values remain under a retired key, or when a value is under a
   key that is not configured (fix that before going on: such a value is unreadable to the API too).
5. Remove the old key from `PRISMA_FIELD_DECRYPTION_KEYS` (or disable the secret's version when it held only
   that key) and deploy again.

Backups taken before step 3 still hold values under the old key: keep the old key offline until the last such
backup has expired. Receipt files and `HouseholdPerson.sealed` use the keystore keys, not this one
(`KEYSTORE_MASTER_KEY_PREVIOUS`); they are not part of this procedure.

### Decisions behind the deploy

- **The deploy merges, it does not replace (OPS-12).** The API service is updated with `--update-env-vars` and
  `--update-secrets`. The values the workflow sets are rewritten on every deploy; anything set by hand
  (`AI_KILL_SWITCH`, model choice, daily limits) survives. Remove a hand-set value with
  `gcloud run services update steuereule-api --container api --remove-env-vars NAME`. Moving every runtime value into OpenTofu
  was the alternative; it would mean managing the Cloud Run service in OpenTofu too, which today belongs to the
  workflow.
- **Redis is required on a deployment (OPS-7).** Without it every rate limit and the daily AI cost cap would count
  per instance, up to ten times the limit. The API refuses to start without a `rediss://` `REDIS_URL`.
  `enable_redis = false` is still possible, with the URL of another Redis in the secret.
- **`TRUSTED_PROXIES` (OPS-8).** No default in the workflow: the wizard writes `169.254.0.0/16` into the
  environment, which is right for Cloud Run direct ingress (domain mappings, `*.run.app`). Behind an external
  load balancer every user would share one rate-limit bucket until the LB ranges are added.
- **`NODE_ENV` (OPS-9).** Must be `production`, `development` or `test`; any other value refuses to start. The
  image sets `production`.
- **Street data is in the image, geo-IP is not (OPS-15).** The API image fetches the pinned street extract
  (ODbL, checksum in `apps/api/scripts/fetch-street-data.ts`) and sets `STREET_DATA_PATH`. No geo-IP source is
  pinned (ADR-0024: its licence must be read by a person first), so the device list shows the region as
  unknown. To enable it, pick a source, fetch it with `apps/api/scripts/fetch-geoip-database.ts`, and mount the file
  (for example a Cloud Storage volume) with `GEOIP_DATABASE_PATH`.
- **Payment on a deployment (OPS-6).** Stripe is required, so the dead end "payment not set up on this
  environment" cannot occur on a deployment; it remains only on a local stack without Stripe.

### Values set by hand

Each of these has a default in code and is set, when needed, with
`gcloud run services update steuereule-api --container api --update-env-vars NAME=value`; the deploy keeps it (OPS-12). The
format and the production rule of each are in `apps/api/src/config/production-config.ts` (source `operator`),
and the API refuses to start with a value it would otherwise ignore.

- Model choice and limits: `AI_ADVISOR_PROVIDER`, `AI_ADVISOR_MODEL`, `AI_VISION_PROVIDER`, `AI_VISION_MODEL`,
  `AI_FALLBACK_PROVIDER`, `AI_FALLBACK_MODEL`, `AI_GUARD_PROVIDER`, `AI_GUARD_MODEL`, `AI_BASE_URL`,
  `OPENAI_BASE_URL` (both local stack only: refused on a deployment, ADR-0111 decision 4), `AI_KILL_SWITCH`, `AI_DAILY_CALL_LIMIT`, `AI_PAID_RESERVE_PERCENT`, `AI_DAILY_MESSAGE_LIMIT`,
  `AI_TURN_TIMEOUT_MS`, `AI_MAX_TOOL_ROUNDS`, `AI_GUARD_TIMEOUT_MS`, `AI_TEMPERATURE`, `AI_ADVISOR_REASONING`,
  `AI_ADVISOR_REASONING_BUDGET`, `AI_ADVISOR_THINKING_LEVEL`. The keys of the model slots are optional secrets.
- The owl's voice (ADR-0115): `AI_SPEECH_PROVIDER` (`google-genai` or `mistral`; unset: no server voice,
  the app reads with the device's voice), `AI_SPEECH_MODEL`, `AI_SPEECH_TRANSCRIBE_MODEL`, `AI_SPEECH_VOICE`, `AI_SPEECH_VOICE_EN`,
  `AI_SPEECH_DAILY_CALL_LIMIT`. The speech provider is independent of the chat model; `mistral` reads the optional
  secret `MISTRAL_API_KEY`. Naming a provider sends the text of
  answers a user has read aloud to that provider; it belongs in the privacy notice before it is switched on.
- Upload and parse limits: `PARSE_DAILY_LIMIT`, `UPLOAD_MAX_IN_FLIGHT`, `GUEST_UPLOAD_BYTES_PER_DAY`,
  `GUEST_UPLOAD_BYTES_PER_DAY_TOTAL`.
- Sign-in and e-mail: `APPLE_SIGN_IN_ENABLED` (with the secrets `APPLE_CLIENT_ID` and either `APPLE_CLIENT_SECRET` or,
  preferred, `APPLE_SIGN_IN_TEAM_ID`, `APPLE_SIGN_IN_KEY_ID` and the secret `APPLE_SIGN_IN_PRIVATE_KEY`: the API then signs
  the client secret itself and renews it every 30 days, since Apple accepts a static one for six months at most; both at once is refused),
  `EMAIL_DELIVERY` (`smtp`; unset sends through Brevo), `SMTP_URL` (`smtps` for implicit TLS or `smtp` for
  STARTTLS; the mails carry login links, so the API sends none without TLS and a verified server certificate, on
  every run), `SMTP_CA_CERT` (path to the PEM of a private CA that signed the SMTP server certificate; not needed
  for a provider with a publicly trusted certificate; when set, only this CA is trusted), `EMAIL_FROM_NAME`.
- Production requires a revision by default (ADR-0131). Reserve 2.0.1 as the first revision-capable
  native release. Previously built 2.0.0 versions cannot be distinguished by build number.
  Publish compatible web and native builds first. Verify both stores serve 2.0.1 or later and that
  a signed-in save includes `X-Case-Revision`. Check Apple sign-in on an installed build and the
  return from Mail to the original Safari tab. Record the platform and build with the release.
  Set `MIN_APP_VERSION=2.0.1` (or the higher first available compatible version) before deploying
  the API. The production floor also applies if the setting is absent or too low. Confirm 426 for
  2.0.0 before input, 428 for writes missing the revision on a supported build and normal web access.
  Keep the minimum version on rollback, including a temporary revision override. Remove any override that sets `REQUIRE_WRITE_REVISION` to `false`.
  Clients must send the observed `X-Case-Revision` or the master data revision in the body.
  On HTTP 428, copy unsaved input, update the app or reload the page and review before saving.
  Watch `legacy_master_put` and `unversioned_case_write` across replicas. An emergency rollback
  to `false` allows unversioned overwrites. Development and tests opt in with `true`.
- Self-employment (ADR-0101): `SELBSTSTAENDIGE_ENABLED`, `ELSTER_SUPPLIED_LINES_DIR`,
  `ELSTER_TRANSMISSION_ENABLED`, `ELSTER_ERIC_CLI`, `ELSTER_CERT_PATH`, `ELSTER_HERSTELLER_ID` (the PIN is the
  secret `ELSTER_CERT_PIN`).
- Electronic filing of the income tax return (ADR-0127): `ELSTER_EST_TRANSMISSION_ENABLED`, off by default. On
  alone offers nothing: this build has no ERiC adapter, so the app keeps filing on paper.
- Electronic retrieval of the Steuerbescheid (ADR-0128): `ELSTER_NOTICE_RETRIEVAL_ENABLED`, off by default. On
  alone retrieves nothing: this build has no ERiC adapter, so the Bescheid is typed or scanned as before.
- Belegabruf (ADR-0121): `BELEGABRUF_FAKE` serves synthetic reports for development. It is ignored under
  `NODE_ENV=production` and must not be set on a deployment; until the ERiC adapter exists the Belegabruf is off there.
- Native apps (ADR-0122), each channel off while its values are unset: `APPLE_BUNDLE_ID`, `MIN_APP_VERSION`
  (older app versions get HTTP 426), iOS push `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_SANDBOX` (secret `APNS_PRIVATE_KEY`),
  Android push `FCM_PROJECT_ID` (secret `FCM_SERVICE_ACCOUNT_JSON`), browser push `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`
  (secret `VAPID_PRIVATE_KEY`), in-app purchase `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID` (secret `APPLE_IAP_PRIVATE_KEY`),
  `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT` (secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`),
  `STORE_ALLOW_TEST_PURCHASES` (closed beta only). The App Store Server Notification URL is
  `<API origin>/v1/zahlung/apple/notifications`; the Pub/Sub push endpoint is `<API origin>/v1/zahlung/google/notifications`.
  `scripts/setup/app-stores-wizard.sh` walks the owner through the store accounts and sets all of these, plus the
  GitHub environment `app-stores` that the release workflow builds and uploads the apps with. It also generates the
  key pair that signs the over-the-air updates: the private key goes only to the GitHub secret
  EXPO_UPDATES_PRIVATE_KEY of `app-stores`, the certificate to `apps/mobile-web/certs/certificate.pem`, which the owner
  commits. The binaries embed the certificate and accept only signed updates; without the certificate the release
  builds no app, and without the key it publishes no update. The certificate is valid for 10 years. A new pair cuts
  installed apps off from updates until the store version built with the new certificate replaces them, so the wizard
  keeps an existing pair.
- Device list: `GEOIP_DATABASE_PATH` (OPS-15, above).
- Leave `BANK_CERTIFICATES_ENABLED` unset for the first production rollout. Set it to `true` only after
  every writer, print worker and rollback revision reads the bank register. Once a register exists, never
  roll back to an annual-only writer. Turning off this flag blocks new edits and retains the stored list.
- Leave `TAX_MONEY_STORAGE` unset for the first release. Enable `minor-v1` only once all readers and rollback
  versions accept both formats. Follow [the tax money rollout](../apps/api/TAX-MONEY.md) before migrating existing records.
- Cookies and field keys: `COOKIE_SAME_SITE` (`lax` or `none`; unset: `lax` when API and web app share an
  origin, else `none`), `FIELD_ENCRYPTION_PER_USER` (ADR-0110 stage: `off`, `read` (default) or `write`; see
  "Per-user field keys" below).
- Receipt files (ADR-0123): `RECEIPT_STORAGE_GCS_PROJECT_ID` (unset: the project Cloud Run runs in). Only for the
  S3 driver of a self-hosted deployment, unused on Cloud Run: `RECEIPT_STORAGE_S3_ENDPOINT` (unset: AWS),
  `RECEIPT_STORAGE_S3_REGION` (unset: `eu-central-1`), `RECEIPT_STORAGE_S3_FORCE_PATH_STYLE` (unset: `false`); its
  login is in the optional secrets `RECEIPT_STORAGE_S3_ACCESS_KEY_ID` and `RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY`.
- Malware scan (ADR-0124): `MALWARE_SCAN_CLAMD_HOST` (unset: `127.0.0.1`, the clamav sidecar; a deployment refuses
  any host but the loopback) and `MALWARE_SCAN_CLAMD_PORT` (unset: `3310`). Neither is needed on Cloud Run.

### Per-user field keys (ADR-0110)

The stages, each reversible to the one before without losing a row:

1. `FIELD_ENCRYPTION_PER_USER=read` (the default): every instance reads the global-key scheme (`v1`) and the
   per-user scheme (`v2`); writes stay `v1`. Deploy this everywhere first.
2. `FIELD_ENCRYPTION_PER_USER=write`: a value whose row owner is in the query is written under that owner's
   keystore key (`v2`). Requires the regional keystore instance (`infra/gcp/main.tf`, ADR-0110 decision 2).
3. Backfill: `pnpm --filter @steuereule/api rotate:field-key --per-user --check`, then without `--check`
   (optionally `--owner=<id>,…` user by user). It moves every `v1` value, and every `v2` value of a row that
   changed owner, to the row owner's key, read from the row's own `userId`. Run it as the migration login.
4. Not done yet: removing the global key and the library (ADR-0110 step 4) needs a backfill that reports zero
   values left, and the book's append-only tables re-keyed under the rotation flag.

Going back from `write` to `read` is safe: reads stay dual. Going to `off` is only safe while no `v2` value
exists (`rotate:field-key --per-user --check` before step 2).

### Network and database size (ADR-0109)

**Private Cloud SQL.** Both instances (tax data and keystore) have a private address only, through
private services access on the VPC `vpc_network` (default `default`; it must exist). Cloud Run reaches
them with Direct VPC egress (`--network`, `--subnet`, `--vpc-egress private-ranges-only`), which has no
connector instances to pay for; the Cloud SQL socket path in `DATABASE_URL` and `KEYSTORE_DATABASE_URL`
(`host=/cloudsql/<connection name>`) and `--add-cloudsql-instances` stay as they are, so no secret
changes. Redis lives in the same VPC. The VPC is now a required part of the stack: the deploy refuses to run
without the GitHub variables `GCP_VPC_NETWORK` and `GCP_VPC_SUBNET` (`gcp-setup.sh` sets them from the
outputs `vpc_network` and `vpc_subnet`). Cost of that: the subnet needs one address per running Cloud
Run instance, and the project needs the `compute` and `servicenetworking` APIs (enabled by this stack).
The pre-deploy backup step (`gcloud sql backups create`) uses the Cloud SQL admin API, not the network, and is unaffected.

**Size.** `db_tier` unset means `db-f1-micro` for beta and staging and `db-custom-1-3840` for production;
`db_high_availability` unset means regional (standby in a second zone) for production only. PITR is already
on for both instances, which is what regional needs. `max_connections` is set to 60 (shared core) or 100;
the arithmetic is in the comment in `main.tf`. Approximate list prices, europe-west4, not a quote: two
`db-f1-micro` about 20 EUR a month, two `db-custom-1-3840` zonal about 100 EUR, regional about 200 EUR
(plus storage). Raise `monthly_budget_eur` for production accordingly.

**Moving an existing stack (beta/staging) to private IP.** Removing the public address cuts off every
client that used it; the API and the migrate job are the only ones, and they need the VPC first. In this order:

1. Make sure the network exists and note its name and subnet in `europe-west4`
   (`gcloud compute networks subnets list --network default --filter region:europe-west4`).
2. `tofu apply -var db_keep_public_ipv4=true ...` (plus the usual variables). This creates the address
   range and the peering and adds the private address next to the public one. Adding a private address
   restarts each instance: expect an outage of the API's database access for a few minutes (it is not measured here).
   Do it in a quiet window.
3. Set the GitHub variables `GCP_VPC_NETWORK` and `GCP_VPC_SUBNET` (outputs `vpc_network`, `vpc_subnet`) and run
   the Deploy workflow. The migrate job and the API revision now carry the VPC. No downtime beyond the normal rollout.
4. Check that the API is healthy (`/v1/health/ready`) and the migrate job succeeded.
5. `tofu apply` again without `db_keep_public_ipv4` (default false). The public address is removed; the instances
   restart again, same short outage as in step 2. After it, a connection through the VPC is the only path.
6. Run the Deploy workflow once more (or hit `/v1/health/ready`) to prove the API still connects.

Rollback of step 5: `tofu apply -var db_keep_public_ipv4=true`. The sequence cannot be rehearsed without a real
project; whether the Cloud Run socket prefers the private address while both exist is not verified here, which is
why step 5 is the real proof. A new stack needs none of this: one `apply`, one deploy.

### Backup drill (`backup-drill.tf`)

Off by default (`enable_backup_drill = false`): the service account can restore any backup of the project into a new
instance, so it exists only where the drill is wanted, and only the workflow file `backup-drill.yml` can impersonate it
(token claim `job_workflow_ref`, mapped to `attribute.workflow` in `main.tf`). The drill has never run on a GCP project:
that binding of the service account to `backup-drill.yml` is only checked by `tofu validate`, not against a real pool.
A rehearsal needs a staging project, which the operator sets up with `scripts/infra/gcp-setup.sh` (`TF_ENVIRONMENT=staging`); none exists yet. The workflow `Backup drill` (`.github/workflows/backup-drill.yml`, started by hand) restores the latest successful
backup of the tax-data instance into a throwaway instance `steuereule-drill-<run id>`, compares it with the
migrations and deletes it. It impersonates `steuereule-backup-drill`, whose custom roles allow reading backups and
instances and creating an instance, and, under an IAM condition on the name prefix `steuereule-drill-`, restoring
into, connecting to, setting a password on and deleting such an instance. Set the GitHub environment variable
`GCP_BACKUP_DRILL_SA` from the output `backup_drill_service_account` (the wizard does when it has a value). Procedure and what it does
not cover: [docs/sre/incident-runbook.html#backup-drill](../docs/sre/incident-runbook.html#backup-drill).

### Receipt files in Cloud Storage (`receipts.tf`, ADR-0123)

Receipt files are no longer stored in Cloud SQL. The API encrypts each file per user (ADR-0059) and writes only the
ciphertext to the bucket `<project id>-receipts`, under the key `{userId}/{receiptId}/{write}`, new for every write; the metadata (name, type,
size, which receipt it belongs to) stays in the table `BelegDatei`. The keys that decrypt a file stay in the keystore
instance, so deleting a user's key still makes their files unreadable everywhere, soft-deleted copies included.

- **Bucket:** `europe-west4`, uniform bucket-level access, public access prevention `enforced`, versioning off,
  `force_destroy = false` (a `tofu destroy` refuses a bucket that still holds files). A lifecycle rule removes the
  parts of a multipart upload left unfinished for a day.
- **Access:** only the API's service account (`steuereule-api`) has a role on it, `roles/storage.objectUser` on this
  bucket: read, write, delete and list objects, nothing on the bucket's settings or IAM policy. It authenticates with
  its own Cloud Run identity; no key exists. The deploy sets `RECEIPT_STORAGE_DRIVER=gcs` and
  `RECEIPT_STORAGE_BUCKET` from the GitHub environment variable `GCP_RECEIPT_BUCKET` (output `receipt_bucket`,
  set by the wizard). No secret is involved.
- **Egress allowlist:** `storage.googleapis.com` is in `egress_allowed_fqdns`, so the API keeps reaching the bucket
  once `enable_egress_allowlist` is on.
- **Backups and restore:** soft delete keeps a deleted or overwritten object for 7 days, the same window as the
  point-in-time recovery of the tax-data instance (`transaction_log_retention_days = 7`). There are no other copies:
  Cloud SQL backups do not contain the files, and versioning is off. Restoring the database to an earlier point brings
  back `BelegDatei` rows whose objects may have been deleted since. Objects deleted at most 7 days before the restore
  can be restored from soft delete (`gcloud storage objects list gs://<bucket>/<userId>/ --soft-deleted`, then
  `gcloud storage restore`); for an object deleted earlier the row stays, and the API answers `404
  BELEG_DATEI_NOT_FOUND` when the file is requested. A file deleted by account deletion should stay deleted:
  restore only the objects the incident lost.
- **Locally, in CI and in E2E** the same API code runs the S3 driver against MinIO (`docker-compose.yml`, services
  `minio` and `minio-init`); CI starts it with `.github/actions/start-receipt-services`. The S3 driver also serves a
  self-hosted deployment with any S3 provider, with its keys in the environment.

### Signed images and attestations

The deploy signs each image with cosign (keyless) and stores SLSA build provenance and SBOM attestations with the
repository (`actions/attest-build-provenance`, `actions/attest-sbom`); `scripts/deploy/verify-images.sh` refuses an
image without both. Artifact attestations are available for public repositories on every GitHub plan, and for private
or internal repositories only on GitHub Enterprise Cloud
([GitHub docs](https://docs.github.com/en/actions/concepts/security/artifact-attestations)). Making the repository
private on another plan would make the attest steps, and with them every deploy, fail: decide that before changing the
visibility.

### Edge: Cloud Armor in front of Cloud Run (`edge.tf`)

Off by default (`enable_edge = false`); none of it has ever run on a GCP project. Applying it needs the
operator's GCP credentials (the same `tofu apply` as above). A rehearsal needs a staging project, which the operator sets up with `scripts/infra/gcp-setup.sh` (`TF_ENVIRONMENT=staging`); none exists yet. With `enable_edge = true` and `app_domain` set, the stack
creates a global external Application Load Balancer (one IP, TLS 1.2+ with the `RESTRICTED` profile, port 80
redirecting to 443) with a Certificate Manager certificate for `api.`, `www.` and the bare domain, serverless network
endpoint groups for the three Cloud Run services, and the Cloud Armor policy `steuereule-edge`:

- the OWASP Core Rule Set as preconfigured WAF rules (SQLi, XSS, LFI, RFI, RCE, scanner detection, protocol attack,
  session fixation) at sensitivity 1, in **preview** while `waf_preview = true` (logged, not blocked). Method
  enforcement is left out: it allows only GET, HEAD, POST and OPTIONS, and the API uses PUT, PATCH and DELETE. Read
  the Cloud Armor logs for false positives first, then set `waf_preview = false`;
- a rate-based ban per client address: `auth_rate_limit_per_minute` (default 60) on the credential endpoints of
  `/api/auth/` (sign-in, sign-up, password reset, second-factor checks; not get-session, JWKS or OAuth token traffic)
  and `site_rate_limit_per_minute` (default 1200) everywhere, each banning for 10 minutes, in **preview** while
  `rate_limit_preview = true`. Check the logs for offices or mobile carriers that share one address before enforcing;
  the API's own Redis limits stay;
- Adaptive Protection (layer-7 DDoS detection). Layer-3/4 volumetric protection comes with the load balancer.

Switching over, in this order, so there is no window without a certificate and no window with the wrong client address:

1. Apply with `enable_edge = true`.
2. Create the CNAME records of the output `edge_dns_authorization_records`. Certificate Manager validates the domains
   through them, not through traffic, so the certificate can become `ACTIVE` before any A record moves.
3. Wait until `gcloud certificate-manager certificates describe steuereule-edge` shows `ACTIVE` for all three domains.
4. Set the GitHub variable `TRUSTED_PROXIES` to the output `trusted_proxies` (`169.254.0.0/16` plus the load
   balancer's address: the load balancer appends `CLIENT_IP,LOAD_BALANCER_IP` to `X-Forwarded-For`) and deploy. Check
   on staging with one request that the API logs the client's address, not the load balancer's; otherwise every user
   shares one rate-limit bucket.
5. Point the A records of the three hostnames at the output `edge_ip_address` and remove the domain mappings.
6. Set the GitHub variable `GCP_RUN_INGRESS` to `internal-and-cloud-load-balancing` (output `run_ingress`) and deploy,
   so `*.run.app` no longer bypasses the policy. From then on the post-deploy smoke test goes through the public
   origins, and the canary's own smoke test on its tag URL (a `run.app` address) is skipped; its request counts decide.

The uptime check (`api_hostname`) keeps working through the load balancer.

### Egress allowlist (`egress.tf`)

Off by default (`enable_egress_allowlist = false`); it has never run on a GCP project. A rehearsal needs a staging project, which the operator sets up with `scripts/infra/gcp-setup.sh` (`TF_ENVIRONMENT=staging`); none exists yet. Direct VPC egress is
`private-ranges-only` today, so connections to the internet leave through Cloud Run's default path and no rule sees
them. With the allowlist on, the stack creates Cloud NAT for the subnet and a network firewall policy on the VPC:
private ranges allowed (Cloud SQL, Redis), HTTPS to the hosts in `egress_allowed_fqdns` allowed (default: Brevo,
Stripe, the breached-password API, the Google and Apple sign-in endpoints, the AI providers, the Cloud SQL Admin API),
everything else denied and logged. FQDN rules are a Cloud NGFW Standard feature and are billed per GB inspected.
Then set the GitHub variable `GCP_VPC_EGRESS` to `all-traffic` (output `vpc_egress`; the wizard sets it from the
output) and deploy. Check the API log and the firewall logs for denied connections the list misses (a provider the
operator added, an SMTP relay on port 465 or 587 when `EMAIL_DELIVERY=smtp`) before relying on it.

Alarme (`monitoring.tf`) entstehen mit `alert_email`; was sie bedeuten: [docs/sre/incident-runbook.html](../docs/sre/incident-runbook.html).

Datenbank zwischen Testrunden anhalten und wieder starten:

```sh
gcloud sql instances patch steuereule-<environment> --activation-policy=NEVER
gcloud sql instances patch steuereule-<environment> --activation-policy=ALWAYS
```

## Später: k3s auf Hetzner (nicht aktiv)

Alles unterhalb dieser Zeile beschreibt das Zielbild aus Produkt-ADR-049. Es wird nicht
deployt, bis Last oder Verfügbarkeit es verlangen (ADR-0053).

### k3s auf Hetzner, managed EU-Postgres, Redis (Track 06 / #292)

**Slice 1: IaC-Skelett + Feinschnitt + Credential-Blöcke.** Dieses Verzeichnis ist das
Skelett der echten Infrastruktur aus `docs/roadmap-1.0.html` (Infra-Track, D7) und den
Research-ADRs [Produkt-ADR-047](../finanzo-funke-design-system/project/research/adr/047-prisma-postgres-redis.md)
(Datenschicht) und [Produkt-ADR-049](../finanzo-funke-design-system/project/research/adr/049-deployment-k3s-hetzner.md)
(Deployment). Es schließt die in
[ADR-0026](../docs/adr/0026-local-production-shaped-compose-stack.html) offen benannte #292-Lücke:
der lokale `docker-compose.prod.yml`-Stack ist der *lokale Test*-Gegenpart, **nicht** das
Cloud-Deployment — dieses Verzeichnis ist der Anfang davon.

**Was Slice 1 liefert und was bewusst nicht:** Das Skelett ist lauffähig **ohne
Credentials** (`tofu validate`, `kubectl apply -k --dry-run=client`), damit jede
Entscheidung vor der Credential-Grenze geprüft werden kann. Es **provisioniert nichts**,
**erstellt keine externen Accounts** und **checkt keine Secrets ein**. Alles stoppt hart an
der Credential-Grenze — das ist gewollt und unten als Blocker benannt. Der Feinschnitt des
Rest-Tracks liegt unter `.scratch/roadmap-1.0/issues/track-06/`.

## 1. Werkzeug-Entscheidungen (begründet, zur ADR-Erhebung durch Musti in 06.1)

| Aufgabe | Werkzeug | Warum |
|---|---|---|
| Cloud-Provisioning (Nodes, Netz, Firewall, LB) | **OpenTofu** (HCL, `hetznercloud/hcloud`) | Produkt-ADR-049 wählt Hetzner; der first-party Provider ist reif. OpenTofu = MPL-2.0, drop-in zu Terraform (das lokal bereits installiert ist) — kein BUSL-Lizenzrisiko für ein Produkt, reversibel, da identisches HCL. Kein Pulumi/Crossplane: für „provisioniere ein Cluster" ist deklaratives HCL der Standard, keine volle GitOps-Plattform. |
| k3s-Bootstrap | **cloud-init** (`user_data`) | k3s liefert ein offizielles Install-Script; cloud-init ist der Provider-native Weg, es einmal beim Boot zu starten. Kein Ansible/Salt — keine zweite Config-Management-Schicht für ein derzeit kleines Cluster. |
| Eigene App-Manifeste (API/Web/Redis/Ingress) | **Kustomize** (base + staging/prod overlays) | In `kubectl` eingebaut, kein Server-Teil; base+overlay bildet „Staging und Prod als getrennte Umgebungen" direkt ab (nur Image-Tag + Origins + Hosts differieren). |
| Cluster-Add-ons (ingress-nginx, cert-manager, sealed-secrets, Prometheus) | **Helm-Charts** (Upstream) | Die Upstream-Projekte liefern offizielle Charts; „kein Eigenbau" heißt, die zu nutzen statt selbst zu schreiben. Kustomize für *unsere* Manifeste, Helm für *deren* Charts — keine eigenen Charts. |
| Secrets | **Sealed Secrets** (Bitnami) | GitOps-freundlich: versiegelt gegen den Cluster-Controller-Key, der verschlüsselte Blob darf ins Repo, kein externes KMS nötig für ein Single-Cluster. Alternative **SOPS** (age/KMS) erst, wenn Multi-Cluster/key-verwaltete Rotation nötig wird. REQ-003-Key-Rotation ist *zusätzlich* eine Daten-Migration (ADR-0008), keine reine Secret-Rotation — siehe Sub-Ticket 06.3. |

Alle vier Entscheidungen sind **Vorschläge zur ADR-Erhebung** (DoD: „ADR bei
Architektur-Entscheidung") — Musti reviewt sie in Sub-Ticket 06.1, bevor das erste echte
`apply` läuft.

## 2. Verzeichnisstruktur

```
infra/
  README.md                      # diese Betriebsanleitung + Credential-Checkliste
  .gitignore                     # tfstate/.terraform/*.tfvars/*.kubeconfig — nie ins Repo
  terraform/
    versions.tf                  # Provider-/Versions-Pins (OpenTofu-kompatibel)
    backend.tf                   # Remote-State (Hetzner Object Storage) — auskommentiert bis 06.1
    variables.tf                 # jede Skeleton-vs-real-Abweichung ist eine Variable
    main.tf                      # Netz, Firewall, k3s-Node(s) via cloud-init
    outputs.tf                   # IPs + Kubeconfig-Hinweis (Kubeconfig NIE als Output)
    terraform.tfvars.example     # Template — echte Werte in git-ignoriertes terraform.tfvars
  k3s/
    cloud-init.yaml              # k3s-Server-Bootstrap (first boot)
  manifests/
    base/                        # Ziel-Topologie: API:3000, Web:8080, Redis, Ingress
      kustomization.yaml
      configmap.yaml             # Origins/Port/TRUSTED_PROXIES (nicht-secret)
      api-deployment.yaml        # inkl. migrate-InitContainer (compose-Pendant)
      api-service.yaml           # ClusterIP — nur über Proxy erreichbar
      web-deployment.yaml        # Expo-Export auf :8080 (Build-zeit-Origin!)
      web-service.yaml
      redis-deployment.yaml      # BullMQ-Queues + Cache (ADR-047)
      redis-service.yaml
      ingress.yaml               # nginx + cert-manager, TLS, API nur via Proxy
      secrets.example.yaml       # Secret-Form (NICHT anwenden) — 06.3 versiegelt
    overlays/
      staging/kustomization.yaml
      prod/kustomization.yaml
```

## 3. Abbildung der Ziel-Topologie (`docker-compose.prod.yml` → k3s)

| compose-Dienst | k3s-Pendant | Anmerkung |
|---|---|---|
| `postgres` | **managed EU-Postgres** (extern) | ADR-047/049: kein StatefulSet; `DATABASE_URL` im Secret. |
| `migrate` (one-shot) | **initContainer** in `api` | Gleiches Bild, gleiche Rolle (`prisma migrate deploy`), ein Dockerfile. |
| `api` (:3000) | `api` Deployment + ClusterIP Service | Nur via Ingress/Proxy erreichbar (REQ-010-Eigenschaft). |
| `web` (:8080) | `web` Deployment + ClusterIP Service | `EXPO_PUBLIC_API_BASE_URL` ist **Build-zeit** eingebacken → pro Umgebung ein Image. |
| Chromium-PDF | **im `api`-Image** (kein Dienst) | Siehe `apps/api/Dockerfile`; Memory-Limits bewusst gesetzt. |
| Redis | `redis` Deployment + Service | Bleibt auf dem Cluster (Produkt-ADR-049); Postgres ist das Einzige, das managed wird. |

## 4. Betriebsanleitung (stoppt an der Credential-Grenze)

**Ohne Credentials — was heute läuft (nur Validierung, kein Effekt auf echte Infra):**

```sh
# HCL syntaktisch/strukturell prüfen (lädt den Provider; reicht ohne Token):
cd infra/terraform && tofu init && tofu validate      # oder: terraform init && terraform validate

# Manifeste lokal auf gültiges YAML/Struktur prüfen (kein Cluster nötig):
kubectl apply -k infra/manifests/base --dry-run=client
kubectl apply -k infra/manifests/overlays/staging --dry-run=client
```

**Ab der Credential-Grenze (Blocker — siehe Checkliste unten) gilt: hier stoppt Slice 1.**
Die echten Schritte (`tofu plan`/`apply` gegen ein Hetzner-Projekt, `kubectl` gegen den
echten Cluster, `kubeseal`, `kubectl apply -k` ohne `--dry-run`, GHCR-Push) sind Sub-Ticket
06.1 ff. und beginnen erst, wenn die Credentials vorliegen.

## 5. Credential-/DNS-Checkliste — nur für das inaktive k3s-Ziel

Dieser Abschnitt gehört zum k3s-Zielbild und ist kein Schritt für das aktive Cloud-Run-Deployment; dessen
Schritte stehen oben unter „First deployment, in order“.

Jeder Punkt ist ein **harter Blocker** für den weiteren Track. Ohne ihn kann kein Sub-Ticket
von „Skelett" zu „echt" übergehen. Nichts davon gehört ins Repo.

1. **Hetzner Cloud API-Token** (Project, read/write) — für `hcloud_token` (Terraform).
2. **Domain + DNS-Verwaltung** — z. B. `steuereule.example`; A-Records für `api.` und `www.`
   (und `*.staging.`). Hetzner-DNS-API-Token, falls DNS via Hetzner läuft.
3. **EU-Region-Entscheidung** (ADR-020, DSGVO-relevant) — `fsn1`/`nbg1` (DE) oder `hel1`
   (FI); festhalten, nicht stillschweigend defaulten.
4. **Container-Registry** — GHCR (Produkt-ADR-049): Org/Namespace `ghcr.io/steuereule/*` + Token mit
   `packages:write` für `deploy.yml`.
5. **Managed-Postgres-Credentials** — Host, User, Passwort, Datenbankname; EU-Region, PITR
   aktiv (ADR-047: Backups/PITR/Verschlüsselung „nicht von Hand tragen").
6. **Redis-Credentials** — Passwort für den Cluster-Redis (falls später managed Redis:
   dessen Endpoint).
7. **App-Secrets** (acht Werte aus `.env.example`/`secrets.example.yaml`):
   `GUEST_SESSION_SECRET`, `PRISMA_FIELD_ENCRYPTION_KEY` (REQ-003), `BETTER_AUTH_SECRET`,
   `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (echt, erst mit #170), `DATABASE_URL`,
   `REDIS_URL`/`REDIS_PASSWORD`.
8. **Let's-Encrypt-Konto/E-Mail** + `cert-manager` ClusterIssuer-Ziel (HTTP-01 oder DNS-01).
9. **`TRUSTED_PROXIES`-CIDR** — der echte ingress-nginx-Pod/Service-CIDR (Sub-Ticket 06.8);
   ohne ihn bleibt REQ-010 unbeweisbar.
10. **SSH-Public-Key(s)** für Node-Zugriff (`ssh_public_keys`).

## 6. arm64-Befund (Slice 1, gemessen — nicht vermutet)

Der README-Abschnitt „Apple Silicon (arm64) — genuinely unverified" wird durch diesen
Befund abgelöst. Gemessen auf Apple Silicon (Docker via colima, Builder `linux/arm64`):

```
docker buildx build --platform linux/arm64 --load -t steuereule-api:arm64-test \
  -f apps/api/Dockerfile .                     # EXIT_CODE=0
docker image inspect steuereule-api:arm64-test --format '{{.Architecture}}/{{.Os}}'
                                               # arm64/linux
docker run --rm --platform linux/arm64 --entrypoint node \
  steuereule-api:arm64-test -e 'console.log(process.arch, process.platform)'
                                               # arch=arm64 platform=linux
```

Der im Dockerfile benannte echte Risikopunkt — Prisma löst sein Engine-Binary unter
`"native"` pro Architektur — ist damit **auf arm64 gemessen grün**: `prisma generate`
(v6.19.3) lief im arm64-Builder durch, und Playwright zog die arm64-Binaries
(`chromium-linux-arm64.zip`, `ffmpeg-linux-arm64.zip`, `chromium-headless-shell-linux-arm64.zip`).
Das `web`-Image und ein vollständiger Boot-Smoke gegen Postgres+Migrate sind **06.7** (der
README-Abschnitt wird dort vollständig ersetzt; bis dahin gilt der Befund hier für das
API-Image: Build + Prozess-Boot, noch nicht der komplette App-Stack).

## 7. Was dieses Skelett bewusst NICHT tut (→ Sub-Tickets)

- Kein echtes `apply`, kein Cluster, keine Accounts (Credential-Blocker oben).
- Kein managed Postgres/Redis provisioniert (06.2), keine Secrets versiegelt (06.3),
  keine Pipeline (06.4), keine Observability (06.5), keine Backups/DR (06.6),
  kein `web`-arm64-Bild (06.7), kein TRUSTED_PROXIES-Abschluss (06.8).
- Die Tool-Entscheidungen sind noch **keine** ADR — das ist Sub-Ticket 06.1.
