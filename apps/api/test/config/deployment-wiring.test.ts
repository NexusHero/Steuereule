import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { STRIPE_WEBHOOK_EVENTS } from '../../src/unlock/stripe-payment-provider.js'
import { API_PRODUCTION_SETTINGS, DEPLOY_VARIABLES, WEB_BUILD_ARGS } from '../../src/config/production-config.js'

/**
 * The lock of beta package P1: a production value that has no way to reach the runtime fails here, in the unit
 * tier, instead of on the first real deployment. Compares the declared list (src/config/production-config.ts)
 * with every stage a value passes: GitHub variables and deploy.yml, OpenTofu (Secret Manager, IAM), the
 * Dockerfiles, the local production-shaped compose stack and its .env.example, the setup wizard.
 */

const repoFile = (path: string) => fileURLToPath(new URL(`../../../../${path}`, import.meta.url))
const read = (path: string) => readFileSync(repoFile(path), 'utf8')

/**
 * The deploy as it runs: deploy.yml with every `run: scripts/deploy/<step>.sh` line replaced by the script's own
 * lines (ADR-0112 moved the long shell of the steps into those files). Every assertion below is about the
 * commands the deploy executes, so it reads them where they now live, in the order they ran inline before.
 */
const inlineDeployScripts = (workflow: string) =>
  workflow.replace(/^( *)run: (scripts\/deploy\/[\w-]+\.sh)$/gm, (_line, indent: string, script: string) => {
    const body = read(script).split('\n')
    // the shebang is not part of what the step runs
    return [`${indent}run: |`, ...body.slice(1).map((line) => (line === '' ? '' : `${indent}  ${line}`))].join('\n')
  })

const deployYml = inlineDeployScripts(read('.github/workflows/deploy.yml'))
const mainTf = read('infra/gcp/main.tf')
const variablesTf = read('infra/gcp/variables.tf')
const apiDockerfile = read('apps/api/Dockerfile')
const webDockerfile = read('apps/mobile-web/Dockerfile')
const composeProd = read('docker-compose.prod.yml')
const envExample = read('.env.example')
const wizard = read('scripts/infra/gcp-setup.sh')

/** The words of a YAML folded scalar `KEY: >-` (every occurrence in the file, joined). */
function foldedList(yaml: string, key: string): string[] {
  const words: string[] = []
  const lines = yaml.split('\n')
  lines.forEach((line, index) => {
    const match = new RegExp(`^(\\s*)${key}: >-\\s*$`).exec(line)
    if (!match) return
    const indent = (match[1] ?? '').length
    for (let next = index + 1; next < lines.length; next += 1) {
      const continuation = lines[next] ?? ''
      if (continuation.trim() === '' || continuation.search(/\S/) <= indent) break
      words.push(...continuation.trim().split(/\s+/))
    }
  })
  return words
}

/** The quoted strings of an HCL list `name = [ ... ]`. */
function hclList(hcl: string, name: string): string[] {
  const body = new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\n\\s*\\]`).exec(hcl)?.[1] ?? ''
  return [...body.matchAll(/^\s*"([A-Z0-9_]+)",?/gm)].map((match) => match[1] ?? '')
}

function sorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort()
}

/**
 * The workflow names under `workflow_run: workflows:` of one workflow file, in inline (`[a, b]`) or block (`- a`)
 * form. Comment lines and other keys may stand between `workflow_run:` and `workflows:`.
 */
function workflowRunNames(yaml: string): string[] {
  const lines = yaml.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'))
  const indentOf = (line: string | undefined) => (line ?? '').search(/\S/)
  const start = lines.findIndex((line) => /^\s+workflow_run:\s*$/.test(line))
  if (start < 0) return []
  const names: string[] = []
  for (let index = start + 1; index < lines.length && indentOf(lines[index]) > indentOf(lines[start]); index += 1) {
    const key = /^(\s+)workflows:\s*(.*)$/.exec(lines[index] ?? '')
    if (!key) continue
    const inline = /^\[(.*)\]/.exec(key[2] ?? '')
    if (inline) {
      const entries = [...(inline[1] ?? '').matchAll(/'([^']*)'|"([^"]*)"|([^,\s][^,]*)/g)]
      names.push(...entries.map((entry) => (entry[1] ?? entry[2] ?? entry[3] ?? '').trim()))
      continue
    }
    for (let item = index + 1; item < lines.length && indentOf(lines[item]) > (key[1] ?? '').length; item += 1) {
      const entry = /^\s+-\s+(?:'([^']*)'|"([^"]*)"|([^#]+))/.exec(lines[item] ?? '')
      if (entry) names.push((entry[1] ?? entry[2] ?? entry[3] ?? '').trim())
    }
  }
  return names
}

/**
 * What `gcloud --update-env-vars "^<sep>^K=V<sep>K=V"` sets: gcloud splits the list on the separator named between
 * the carets, then each pair on its first "=". Throws for a piece without "=", as gcloud does.
 */
function gcloudEnvPairs(flagValue: string): Record<string, string> {
  const custom = /^\^([^^]+)\^([\s\S]*)$/.exec(flagValue)
  const pieces = (custom ? (custom[2] ?? '') : flagValue).split(custom ? (custom[1] ?? ',') : ',')
  return Object.fromEntries(
    pieces.map((piece) => {
      if (!piece.includes('=')) throw new Error(`"${piece}" is not KEY=VALUE`)
      return [piece.slice(0, piece.indexOf('=')), piece.slice(piece.indexOf('=') + 1)]
    }),
  )
}

/** The value of the API deploy's --update-env-vars flag, as written in the workflow. */
const apiEnvFlag = /gcloud run deploy steuereule-api[\s\S]*?--update-env-vars "([^"]+)"/.exec(deployYml)?.[1] ?? ''
/** From `start` to the next step of the workflow: one step's text, whatever comes after it in the file. */
const stepFrom = (start: string) => {
  const at = deployYml.indexOf(start)
  const next = deployYml.indexOf('\n      - ', at + start.length)
  return at === -1 ? '' : deployYml.slice(at, next === -1 ? undefined : next)
}

const secretSettings = API_PRODUCTION_SETTINGS.filter((setting) => setting.source === 'secret-manager')
/** Needed on every deployment: always/deployment, plus the self-employment price (the switch is on by default). */
const requiredOnDeployment = (name: string) =>
  name === 'STRIPE_PRICE_ID_SELBSTSTAENDIG' || API_PRODUCTION_SETTINGS.find((setting) => setting.name === name)?.need !== 'optional'

describe('deployment wiring: every production value reaches the runtime (beta P1)', () => {
  it('OPS-2: every workflow_run trigger names a workflow that exists', () => {
    const files = readdirSync(repoFile('.github/workflows')).filter((name) => /\.ya?ml$/.test(name))
    const texts = new Map(files.map((name) => [name, read(`.github/workflows/${name}`)]))
    const names = new Set([...texts.values()].map((text) => /^name:\s*['"]?(.+?)['"]?\s*$/m.exec(text)?.[1] ?? ''))
    const waiting = [...texts].filter(([, text]) => /^\s+workflow_run:/m.test(text))
    expect(waiting.map(([file]) => file)).toContain('deploy.yml')
    for (const [file, text] of waiting) {
      const referenced = workflowRunNames(text)
      // A trigger this test cannot read is a failure, not a pass: that is how deploy.yml went unchecked.
      expect(referenced.length, `${file}: workflow_run without readable workflows`).toBeGreaterThan(0)
      for (const name of referenced) expect(names, `${file} waits for "${name}"`).toContain(name)
    }
    expect(workflowRunNames(texts.get('deploy.yml') ?? '')).toEqual(['Build & E2E'])
  })

  it('OPS-2: the trigger reader sees inline lists, block lists and comments between the keys', () => {
    expect(workflowRunNames("on:\n  workflow_run:\n    # why\n    workflows: ['A & B', \"C\"]\n    types: [completed]\n")).toEqual(['A & B', 'C'])
    expect(workflowRunNames('on:\n  workflow_run:\n    types: [completed]\n    workflows:\n      - A\n      - "B, C" # note\n  push:\n')).toEqual(['A', 'B, C'])
    expect(workflowRunNames('on:\n  workflow_run:\n    types: [completed]\n  push:\n    workflows: [X]\n')).toEqual([])
  })

  it('OPS-10: Secret Manager, the deploy and the declared list name the same secrets, with the same required ones', () => {
    const declared = sorted(secretSettings.map((setting) => setting.name))
    const tfRequired = hclList(mainTf, 'required_secrets')
    const tfOptional = hclList(mainTf, 'optional_secrets')
    const deployRequired = foldedList(deployYml, 'REQUIRED_SECRETS')
    const deployOptional = foldedList(deployYml, 'OPTIONAL_SECRETS')
    expect(sorted([...tfRequired, ...tfOptional])).toEqual(declared)
    expect(sorted([...deployRequired, ...deployOptional])).toEqual(declared)
    expect(sorted(tfRequired)).toEqual(sorted(deployRequired))
    expect(sorted(deployRequired)).toEqual(sorted(declared.filter(requiredOnDeployment)))
  })

  it('OPS-10: every value the deploy sets is declared, and every declared deploy value is set', () => {
    const setByDeploy = sorted(Object.keys(gcloudEnvPairs(apiEnvFlag)))
    const declared = API_PRODUCTION_SETTINGS.filter((setting) => setting.source === 'deploy-env').map((setting) => setting.name)
    expect(setByDeploy).toEqual(sorted([...declared, 'NODE_ENV']))
  })

  it('the deploy sets each value whole: an address with "@", proxies with ",", origins with ":" survive the list', () => {
    // What the values really look like. With "@" as the separator, EMAIL_FROM was cut at its "@" and the rest had
    // no "=", so gcloud refused the deploy after the migration had already run.
    const samples: Record<string, string> = {
      API_ORIGIN: 'https://api.example.org',
      WEB_ORIGIN: 'https://www.example.org',
      TRUSTED_PROXIES: '169.254.0.0/16,35.191.0.0/16,2600:1901::/48',
      EMAIL_FROM: 'SteuerEule <noreply@example.org>',
      REMINDER_SCHEDULER_SA: 'steuereule-reminders@project.iam.gserviceaccount.com',
      RECEIPT_STORAGE_BUCKET: 'steuereule-staging-1234-receipts',
    }
    const expanded = apiEnvFlag.replace(/\$([A-Z_]+)/g, (_match, name: string) => {
      expect(samples, `sample for $${name}`).toHaveProperty(name)
      return samples[name] ?? ''
    })
    expect(gcloudEnvPairs(expanded)).toEqual({
      NODE_ENV: 'production',
      BETTER_AUTH_URL: samples.API_ORIGIN,
      CORS_ALLOWED_ORIGINS: samples.WEB_ORIGIN,
      WEB_APP_URL: samples.WEB_ORIGIN,
      TRUSTED_PROXIES: samples.TRUSTED_PROXIES,
      EMAIL_FROM: samples.EMAIL_FROM,
      REMINDER_SCHEDULER_SERVICE_ACCOUNT: samples.REMINDER_SCHEDULER_SA,
      RECEIPT_STORAGE_DRIVER: 'gcs',
      RECEIPT_STORAGE_BUCKET: samples.RECEIPT_STORAGE_BUCKET,
    })
    // The step refuses a value that holds the separator before gcloud runs.
    const separator = /^\^([^^]+)\^/.exec(apiEnvFlag)?.[1] ?? ''
    const deployStep = deployYml.slice(deployYml.indexOf('- name: Deploy API'), deployYml.indexOf('gcloud run deploy steuereule-api'))
    expect(deployStep).toContain(`*'${separator}'*) echo "::error::`)
    for (const name of Object.keys(samples)) expect(deployStep, name).toContain(`"$${name}"`)
  })

  it('OPS-12: the API service is updated, never replaced, so hand-set values survive a deploy', () => {
    const apiDeploy = stepFrom('gcloud run deploy steuereule-api')
    expect(apiDeploy).toMatch(/--update-secrets "\$API_SECRETS"/)
    expect(apiDeploy).toMatch(/--update-env-vars/)
    expect(apiDeploy).not.toMatch(/--set-env-vars|--set-secrets/)
  })

  it('OPS-12: every value set by hand is listed in infra/README.md, and the list names nothing else', () => {
    const infraReadme = read('infra/README.md')
    const section = infraReadme.slice(infraReadme.indexOf('### Values set by hand'), infraReadme.indexOf('### Network and database size'))
    const operatorSettings = API_PRODUCTION_SETTINGS.filter((setting) => setting.source === 'operator').map((setting) => setting.name)
    expect(operatorSettings.length).toBeGreaterThan(0)
    const secretNames = new Set(secretSettings.map((setting) => setting.name))
    const listed = [...section.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((match) => match[1] ?? '').filter((name) => !secretNames.has(name))
    expect(sorted(listed)).toEqual(sorted(operatorSettings))
  })

  it('the image carries what is baked into it (NODE_ENV, APP_VERSION from the commit, the street data)', () => {
    for (const setting of API_PRODUCTION_SETTINGS.filter((candidate) => candidate.source === 'image')) {
      expect(apiDockerfile, setting.name).toMatch(new RegExp(`^ENV ${setting.name}=`, 'm'))
    }
    expect(apiDockerfile).toMatch(/^ARG APP_VERSION/m)
    expect(deployYml).toMatch(/docker build -f apps\/api\/Dockerfile --build-arg "APP_VERSION=\$APP_VERSION"/)
    expect(apiDockerfile).toMatch(/STREET_DATA_PATH=\/repo\/apps\/api\/data\/streets\.csv pnpm --filter @steuereule\/api streets:fetch/)
  })

  it('the local production-shaped stack sets every value a production run always needs', () => {
    const apiEnv = composeProd.slice(composeProd.indexOf('x-api-env'), composeProd.indexOf('\nservices:'))
    for (const setting of API_PRODUCTION_SETTINGS.filter((candidate) => candidate.need === 'always' && candidate.source !== 'image')) {
      expect(apiEnv, setting.name).toMatch(new RegExp(`^\\s+${setting.name}:`, 'm'))
    }
    const interpolated = [...composeProd.matchAll(/\$\{([A-Z_]+)\}/g)].map((match) => match[1] ?? '')
    for (const name of sorted(interpolated)) expect(envExample, `${name} used by docker-compose.prod.yml`).toMatch(new RegExp(`^${name}=`, 'm'))
  })

  describe('P11: the API never holds the login that owns the tables', () => {
    const migrateOnly = hclList(mainTf, 'migrate_only_secrets')
    const migrateSecrets = /migrate="([^"]+)"/.exec(deployYml)?.[1] ?? ''
    const migrateDeploy = deployYml.slice(deployYml.indexOf('gcloud run jobs deploy steuereule-migrate'), deployYml.indexOf('--execute-now'))
    const apiDeploy = stepFrom('gcloud run deploy steuereule-api')

    it('the owner URL is a secret of its own that the deploy requires and never mounts into the API', () => {
      expect(migrateOnly).toEqual(['MIGRATE_DATABASE_URL'])
      expect(foldedList(deployYml, 'MIGRATE_ONLY_SECRETS')).toEqual(migrateOnly)
      for (const name of migrateOnly) {
        expect([...foldedList(deployYml, 'REQUIRED_SECRETS'), ...foldedList(deployYml, 'OPTIONAL_SECRETS')], `${name} would be mounted into the API`).not.toContain(name)
        expect(API_PRODUCTION_SETTINGS.map((setting) => setting.name)).not.toContain(name)
        expect(apiDeploy).not.toContain(name)
      }
      // The API mounts exactly the secrets collected from the two API lists.
      expect(deployYml).toMatch(/for name in \$REQUIRED_SECRETS \$OPTIONAL_SECRETS; do/)
      expect(deployYml).toMatch(/for required in \$MIGRATE_ONLY_SECRETS; do/)
    })

    it('the migrate job connects as the owner and is told which login to create for the API', () => {
      expect(migrateSecrets).toContain('DATABASE_URL=MIGRATE_DATABASE_URL:latest')
      expect(migrateSecrets).toContain('RUNTIME_DATABASE_URL=DATABASE_URL:latest')
      expect(migrateDeploy).toMatch(/--service-account "\$MIGRATE_SA"/)
      expect(migrateDeploy).toMatch(/--set-secrets "\$MIGRATE_SECRETS"/)
      expect(apiDeploy).toMatch(/--service-account "\$API_SA"/)
      expect(deployYml).toMatch(/MIGRATE_SA: \$\{\{ vars\.GCP_MIGRATE_SA \}\}/)
    })

    it('Secret Manager lets only the migrate job read the owner URL, and the job read what it mounts', () => {
      expect(mainTf).toMatch(/resource "google_secret_manager_secret_iam_member" "api_reads_secrets" \{\n\s+for_each\s+= \{ for name, secret in google_secret_manager_secret\.app : name => secret if !contains\(local\.migrate_only_secrets, name\) \}/)
      expect(mainTf).toMatch(/resource "google_secret_manager_secret_iam_member" "migrate_reads_secrets" \{\n\s+for_each\s+= toset\(local\.migrate_job_secrets\)[\s\S]*?member\s+= "serviceAccount:\$\{google_service_account\.migrate\.email\}"/)
      const mounted = sorted(migrateSecrets.split(',').map((pair) => pair.slice(pair.indexOf('=') + 1).replace(':latest', '')))
      const optional = [...deployYml.matchAll(/migrate="\$migrate,[A-Z_]+=([A-Z_]+):latest"/g)].map((match) => match[1] ?? '')
      expect(sorted([...mounted, ...optional])).toEqual(sorted(hclList(mainTf, 'migrate_job_secrets')))
      expect(mainTf).toMatch(/migrate = google_service_account\.migrate\.name/)
      expect(read('infra/gcp/outputs.tf')).toMatch(/output "migrate_service_account"/)
    })

    it('the wizard creates the owner with gcloud and leaves the API login to the migrate job', () => {
      expect(wizard).toMatch(/gcloud sql users create steuereule --instance/)
      expect(wizard).not.toMatch(/gcloud sql users create steuereule_api/)
      expect(wizard).toMatch(/put_secret MIGRATE_DATABASE_URL "postgresql:\/\/steuereule:/)
      expect(wizard).toMatch(/put_secret DATABASE_URL "postgresql:\/\/steuereule_api:/)
      expect(wizard).not.toMatch(/put_secret DATABASE_URL "postgresql:\/\/steuereule:/)
      // Converting a single-login setup: the owner gets a new password, and the API's account can no longer read
      // the owner's old one in an earlier version of DATABASE_URL.
      const conversion = wizard.slice(wizard.indexOf('elif secret_has_value DATABASE_URL; then'), wizard.indexOf('\nelse\n', wizard.indexOf('elif secret_has_value DATABASE_URL; then')))
      expect(conversion).toMatch(/gcloud sql users set-password "\$OWNER_DB_USER"/)
      expect(conversion).not.toMatch(/put_secret MIGRATE_DATABASE_URL "\$\(gcloud secrets versions access/)
      expect(conversion).toMatch(/gcloud secrets versions destroy "\$\{version##\*\/\}" --secret DATABASE_URL/)
    })

    it('the local production-shaped stack runs the same two logins', () => {
      const apiEnv = composeProd.slice(composeProd.indexOf('x-api-env'), composeProd.indexOf('\nservices:'))
      const migrate = composeProd.slice(composeProd.indexOf('\n  migrate:'), composeProd.indexOf('\n  api:'))
      expect(apiEnv).toMatch(/^\s+DATABASE_URL: postgresql:\/\/\$\{POSTGRES_APP_USER\}:\$\{POSTGRES_APP_PASSWORD\}@/m)
      expect(apiEnv).not.toMatch(/RUNTIME_DATABASE_URL/)
      expect(migrate).toMatch(/^\s+DATABASE_URL: postgresql:\/\/\$\{POSTGRES_USER\}:\$\{POSTGRES_PASSWORD\}@/m)
      expect(migrate).toMatch(/^\s+RUNTIME_DATABASE_URL: postgresql:\/\/\$\{POSTGRES_APP_USER\}:\$\{POSTGRES_APP_PASSWORD\}@/m)
      // The keystore shares this server: the API reaches it with a login of its own, never the superuser.
      expect(apiEnv).toMatch(/^\s+KEYSTORE_DATABASE_URL: postgresql:\/\/\$\{POSTGRES_KEYSTORE_USER\}:\$\{POSTGRES_KEYSTORE_PASSWORD\}@/m)
      expect(migrate).toMatch(/^\s+KEYSTORE_RUNTIME_DATABASE_URL: postgresql:\/\/\$\{POSTGRES_KEYSTORE_USER\}:\$\{POSTGRES_KEYSTORE_PASSWORD\}@/m)
      expect(migrate).toMatch(/^\s+KEYSTORE_DATABASE_URL: postgresql:\/\/\$\{POSTGRES_USER\}:\$\{POSTGRES_PASSWORD\}@/m)
    })

    it('the image carries every script the migrate job and infra/README.md run', () => {
      const readme = read('infra/README.md')
      const scripts = sorted([...`${deployYml}\n${readme}\n${composeProd}`.matchAll(/node (?:--import tsx )?scripts\/([\w.-]+\.(?:mjs|ts))/g)].map((match) => match[1] ?? ''))
      expect(scripts).toEqual(expect.arrayContaining(['migrate-deploy.mjs', 'rotate-field-encryption-key.ts', 'backfill-identity.ts']))
      const copied = /^COPY ((?:apps\/api\/scripts\/\S+ )+)\.\/apps\/api\/scripts\/$/m.exec(apiDockerfile)?.[1] ?? ''
      for (const script of [...scripts, 'runtime-database-login.mjs', 'backfill-profile-name-encryption.ts']) {
        expect(copied, `apps/api/Dockerfile copies scripts/${script}`).toContain(`apps/api/scripts/${script} `)
      }
    })
  })

  it('passes a dedicated fallback key to the API even when the general Anthropic key is also set', () => {
    const apiEnv = composeProd.slice(composeProd.indexOf('x-api-env'), composeProd.indexOf('\nservices:'))
    expect(apiEnv).toContain('AI_FALLBACK_API_KEY: ${AI_FALLBACK_API_KEY:-}')
    expect(apiEnv).toContain('ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY:-}')
  })

  it('WEB-2: every web build arg reaches expo export from the deploy, the compose stack and .env.example', () => {
    const buildStage = webDockerfile.slice(0, webDockerfile.indexOf('RUN pnpm --filter @steuereule/mobile-web exec expo export'))
    const webArgs = composeProd.slice(composeProd.indexOf('dockerfile: apps/mobile-web/Dockerfile'))
    for (const name of WEB_BUILD_ARGS) {
      expect(buildStage, `ARG ${name}`).toMatch(new RegExp(`^ARG ${name}\\b`, 'm'))
      expect(buildStage, `ENV ${name}`).toMatch(new RegExp(`\\b${name}=\\$\\{${name}\\}`))
      expect(deployYml, `--build-arg ${name}`).toMatch(new RegExp(`--build-arg "${name}=`))
      expect(webArgs, `compose arg ${name}`).toMatch(new RegExp(`^\\s+${name}:`, 'm'))
      if (name !== 'EXPO_PUBLIC_API_BASE_URL') expect(envExample, `.env.example ${name}`).toMatch(new RegExp(`^#? ?${name}=`, 'm'))
    }
  })

  it('SITE-1: the marketing site is built with the app origin, served with a CSP, and deployed', () => {
    const websiteDockerfile = read('apps/website/Dockerfile')
    expect(websiteDockerfile).toMatch(/ARG WEBSITE_APP_ORIGIN/)
    expect(websiteDockerfile).toMatch(/ARG API_ORIGIN/)
    expect(websiteDockerfile).toMatch(/static-server\.mjs/)
    expect(deployYml).toMatch(/-f apps\/website\/Dockerfile/)
    expect(deployYml).toMatch(/--build-arg "WEBSITE_APP_ORIGIN=\$WEB_ORIGIN"/)
    expect(deployYml).toMatch(/--build-arg "API_ORIGIN=\$API_ORIGIN"/)
    expect(deployYml).toMatch(/gcloud run deploy steuereule-website/)
    // Deployed is not reachable: the wizard maps the bare domain to it, and the smoke test asks it for its CSP.
    expect(wizard).toContain('"$APP_DOMAIN:steuereule-website"')
    expect(deployYml).toMatch(/gcloud run services describe steuereule-website/)
  })

  it('OPS-13: every deploy variable is read in the environment-bound job, required ones are gated, none has a fallback', () => {
    const scoped = foldedList(deployYml, 'DEPLOY_VARIABLES')
    const required = foldedList(deployYml, 'REQUIRED_VARIABLES')
    expect(sorted(scoped)).toEqual(sorted(DEPLOY_VARIABLES.map((variable) => variable.name)))
    expect(sorted(required)).toEqual(sorted(DEPLOY_VARIABLES.filter((variable) => variable.need === 'required').map((variable) => variable.name)))
    expect(deployYml).not.toMatch(/vars\.[A-Z_]+\s*\|\|/)
    const workflowLevel = deployYml.slice(0, deployYml.indexOf('\njobs:'))
    expect(workflowLevel).not.toMatch(/vars\./)
    // The deploy runs in stages (images, rollout); each is bound to the GitHub environment, so a variable may be read
    // in any of them, but never in a job without the environment.
    const jobBlocks = deployYml.slice(deployYml.indexOf('\njobs:')).split(/\n(?=  [\w-]+:\n)/)
    const environmentJobs = jobBlocks.filter((block) => /\n {4}environment: /.test(block)).join('\n')
    expect(environmentJobs.length).toBeGreaterThan(0)
    for (const variable of DEPLOY_VARIABLES.filter((candidate) => candidate.name !== 'GCP_ENVIRONMENT')) {
      expect(environmentJobs, variable.name).toMatch(new RegExp(`\\$\\{\\{ vars\\.${variable.name} \\}\\}`))
    }
  })

  it('OPS-3: an unconfigured automatic run skips its jobs instead of succeeding, and a configured one never skips silently', () => {
    const jobConditions = [...deployYml.matchAll(/\n {4}if: >-\n((?: {6}.*\n)+)/g)].map((match) => match[1] ?? '')
    // variable-scope and both stages of the deploy: each job that runs states the condition itself.
    expect(jobConditions).toHaveLength(3)
    for (const condition of jobConditions) expect(condition).toMatch(/vars\.DEPLOY_STAGING_AUTO == 'true'/)
    expect(deployYml).not.toMatch(/ready=false|steps\.gate\.outputs\.ready/)
    expect(wizard).toMatch(/gh variable set DEPLOY_STAGING_AUTO --body true/)
  })

  it('OPS-11: the deployer may create the Cloud SQL backup the deploy takes before migrating, and no more', () => {
    expect(deployYml).toMatch(/gcloud sql backups create/)
    const role = /resource "google_project_iam_custom_role" "pre_deploy_backup" \{([\s\S]*?)\n\}/.exec(mainTf)?.[1] ?? ''
    expect(role).toMatch(/"cloudsql\.backupRuns\.create"/)
    expect(role).not.toMatch(/instances\.(update|delete|restart)/)
    expect(mainTf).toMatch(/role\s+=\s+google_project_iam_custom_role\.pre_deploy_backup\.id\n\s+member\s+=\s+"serviceAccount:\$\{google_service_account\.deployer\.email\}"/)
  })

  it('OPS-14, H2-4, H2-31: the wizard sets every deploy variable, every secret and every OpenTofu input that matters', () => {
    for (const variable of DEPLOY_VARIABLES) expect(wizard, `set_var ${variable.name}`).toMatch(new RegExp(`set_var ${variable.name} `))
    for (const name of ['STRIPE_PRICE_ID', 'STRIPE_PRICE_ID_SELBSTSTAENDIG', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'BREVO_API_KEY']) {
      expect(wizard, `stores ${name}`).toMatch(new RegExp(`(put_secret|ask_stored_secret) ${name} `))
    }
    const inputs = [...variablesTf.matchAll(/variable "([a-z_]+)"/g)].map((match) => match[1])
    for (const name of ['alert_email', 'api_hostname', 'monthly_budget_eur', 'environment', 'github_environments', 'project_id', 'billing_account_id', 'region']) {
      expect(inputs).toContain(name)
      expect(wizard, `-var ${name}`).toMatch(new RegExp(`-var "${name}=`))
    }
    // Every event the webhook handles is one the operator is told to subscribe to, in each place that says so.
    for (const event of STRIPE_WEBHOOK_EVENTS) {
      for (const [name, text] of [['the wizard', wizard], ['infra/README.md', read('infra/README.md')], ['ADR-0111', read('docs/adr/0111-beta-readiness.html')]] as const) {
        expect(text, `${name} names ${event}`).toContain(event)
      }
    }
    expect(wizard).toMatch(/rechtliches\/agb/)
    expect(wizard).toMatch(/repos\/\$GITHUB_REPOSITORY\/environments\/\$GH_ENVIRONMENT/)
  })

  it('H2-32: every check docs/ci-pipeline.html lists as required is a job that reports under exactly that name', () => {
    const doc = read('docs/ci-pipeline.html')
    // The page is HTML (ADR-0116): the section runs from its heading to the next one, and a required check is
    // the code in the first cell of a row.
    const section = doc.slice(doc.indexOf('<h2 id="required-checks-ruleset-main">'), doc.indexOf('<h2 id="categories">'))
    const decode = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')
    const listed = [...section.matchAll(/<tr>\n<td><code>([^<]+)<\/code><\/td>/g)].map((match) => decode(match[1] ?? ''))
    const scenarioTitles = [...read('.github/workflows/ci.yml').matchAll(/^ {12}title: '([^']+)'$/gm)].map((match) => match[1] ?? '')
    expect(scenarioTitles.length).toBe(4)
    const jobNames = readdirSync(repoFile('.github/workflows'))
      .filter((name) => name.endsWith('.yml'))
      .flatMap((name) => [...read(`.github/workflows/${name}`).matchAll(/^ {4}name: '?(.+?)'?$/gm)].map((match) => match[1] ?? ''))
      // The scenario jobs report one name per matrix title (ci.yml e2e-scenarios, e2e/scenarios/scenario-groups.mjs).
      .flatMap((name) => (name.includes('${{ matrix.title }}') ? scenarioTitles.map((title) => name.replace('${{ matrix.title }}', title)) : [name]))
    expect(listed.length).toBeGreaterThanOrEqual(24)
    for (const check of listed.filter((name) => name !== 'SonarCloud Code Analysis')) expect(jobNames, check).toContain(check)
    expect(read('.github/workflows/ci-overview.yml')).not.toMatch(/pre-rename/)
  })

  describe('ADR-0113: production is deployed by a release, with the image staging ran', () => {
    const rawDeploy = read('.github/workflows/deploy.yml')
    const release = read('.github/workflows/release.yml')
    const provideImage = read('scripts/deploy/provide-api-image.sh')
    const triggers = (yaml: string) => yaml.slice(yaml.indexOf('\non:'), yaml.indexOf('\npermissions:'))

    it('deploy.yml runs on workflow_run, by hand and when called, never on a pull request', () => {
      const on = triggers(rawDeploy)
      expect(on).toMatch(/^ {2}workflow_run:/m)
      expect(on).toMatch(/^ {2}workflow_dispatch:\s*$/m)
      expect(on).toMatch(/^ {2}workflow_call:/m)
      expect(on).not.toMatch(/pull_request/)
      // A manual run can only deploy staging: there is no environment to choose.
      expect(on).not.toMatch(/- production/)
      expect(rawDeploy).not.toMatch(/^ {2}validate:/m)
    })

    it('"static: opentofu validate" is a job of quality.yml, which runs on every pull request', () => {
      const quality = read('.github/workflows/quality.yml')
      expect(quality).toMatch(/^ {4}name: 'static: opentofu validate'$/m)
      expect(triggers(quality)).toMatch(/pull_request:/)
    })

    it('release.yml publishes to production only through a guard job, by calling deploy.yml', () => {
      expect(triggers(release)).toMatch(/release:\n\s+types: \[published\]/)
      expect(triggers(release)).toMatch(/workflow_dispatch:/)
      expect(release).toMatch(/^ {2}guard:/m)
      const deployJob = release.slice(release.indexOf('\n  deploy:'))
      expect(deployJob).toMatch(/needs: guard/)
      expect(deployJob).toMatch(/uses: \.\/\.github\/workflows\/deploy\.yml/)
      expect(deployJob).toMatch(/environment: production/)
      expect(deployJob).toMatch(/id-token: write/)
      // The guard never gets a cloud identity or a write token.
      const guardJob = release.slice(release.indexOf('\n  guard:'), release.indexOf('\n  deploy:'))
      expect(guardJob).not.toMatch(/id-token|environment:|contents: write/)
      expect(guardJob).toMatch(/fetch-depth: 0/)
      // Nothing of the release (name, body, tag text) is written into a script.
      expect(release).not.toMatch(/\$\{\{ *github\.event\.release/)
    })

    it('the configuration gate lets staging run from main and production from a v* tag only', () => {
      expect(deployYml).toMatch(/refs\/tags\/v\*\) ;;/)
      expect(deployYml).toMatch(/\[ "\$GITHUB_REF" != "refs\/heads\/main" \]/)
      expect(deployYml).toMatch(/TARGET_ENV: \$\{\{ inputs\.environment \|\| 'staging' \}\}/)
      expect(deployYml).toMatch(/environment: \$\{\{ inputs\.environment \|\| 'staging' \}\}/)
      expect(deployYml).toMatch(/concurrency:\n\s+group: deploy-\$\{\{ inputs\.environment \|\| 'staging' \}\}\n\s+cancel-in-progress: false/)
    })

    it('production builds no API image: it promotes staging-ok-<commit>, compares digests and pins the digest', () => {
      const promote = provideImage.slice(provideImage.indexOf('if [[ "$TARGET_ENV" == production ]]'), provideImage.indexOf('\nelse\n'))
      const build = provideImage.slice(provideImage.indexOf('\nelse\n'))
      expect(promote.length).toBeGreaterThan(0)
      expect(promote).not.toMatch(/docker build\s/)
      expect(promote).toMatch(/\$PROMOTE_FROM_REGISTRY\/api:staging-ok-\$APP_VERSION/)
      expect(promote).toMatch(/this commit never passed a staging deploy/)
      expect(promote).toMatch(/\[\[ "\$destination_digest" != "\$source_digest" \]\][\s\S]*?exit 1/)
      expect(build).toMatch(/docker build -f apps\/api\/Dockerfile --build-arg "APP_VERSION=\$APP_VERSION"/)
      expect(provideImage).toMatch(/echo "API_IMAGE=\$\{API_IMAGE%:"\$APP_VERSION"\}@\$digest" >> "\$GITHUB_ENV"/)
      // Nothing else of the deploy builds the API image.
      expect(rawDeploy).not.toMatch(/apps\/api\/Dockerfile/)
      expect(deployYml.match(/docker build -f apps\/api\/Dockerfile/g)).toHaveLength(1)
    })

    it('staging marks the image it proved only after the smoke test, and production never does', () => {
      const smoke = rawDeploy.indexOf('scripts/deploy/post-deploy-smoke.sh')
      const mark = rawDeploy.indexOf('scripts/deploy/mark-staging-proven.sh')
      expect(smoke).toBeGreaterThan(0)
      expect(mark).toBeGreaterThan(smoke)
      expect(rawDeploy.slice(mark - 120, mark)).toMatch(/if: env\.TARGET_ENV == 'staging'/)
      const script = read('scripts/deploy/mark-staging-proven.sh')
      expect(script).toMatch(/staging-ok-\$APP_VERSION/)
      expect(script).toMatch(/\[\[ "\$TARGET_ENV" != staging \]\][\s\S]*?exit 1/)
    })

    it('the staging registry is a production-only variable that the gate requires there and the wizard sets', () => {
      const variable = DEPLOY_VARIABLES.find((candidate) => candidate.name === 'GCP_PROMOTE_FROM_REGISTRY')
      expect(variable?.need).toBe('optional')
      expect(rawDeploy).toMatch(/PROMOTE_FROM_REGISTRY: \$\{\{ vars\.GCP_PROMOTE_FROM_REGISTRY \}\}/)
      expect(rawDeploy).toMatch(/"\$TARGET_ENV" = "production" \] && ! jq -e '\(\.GCP_PROMOTE_FROM_REGISTRY/)
      const production = wizard.slice(wizard.indexOf('if [[ "$GH_ENVIRONMENT" == production ]]; then\n  # Production deploys the API image'))
      expect(production).toMatch(/set_var GCP_PROMOTE_FROM_REGISTRY /)
      expect(wizard).toMatch(/-f name="\$POLICY_NAME" -f type="\$POLICY_TYPE"/)
      expect(wizard).toMatch(/POLICY_NAME='v\*'; POLICY_TYPE=tag/)
    })

    it('OpenTofu: production accepts tokens of v* tags only, staging those of main, and the registry can admit readers', () => {
      expect(mainTf).toMatch(/var\.environment == "production" \? "assertion\.ref\.startsWith\(\\"refs\/tags\/v\\"\)" : "assertion\.ref == \\"refs\/heads\/main\\""/)
      expect(mainTf).toMatch(/attribute_condition = "assertion\.repository == [^\n]*\$\{local\.github_ref_condition\}/)
      expect(mainTf).not.toMatch(/attribute_condition = [^\n]*refs\/heads\/main/)
      expect(mainTf).toMatch(/resource "google_artifact_registry_repository_iam_member" "image_readers" \{[\s\S]*?roles\/artifactregistry\.reader/)
      expect(variablesTf).toMatch(/variable "image_readers" \{[\s\S]*?default\s+= \[\]/)
      expect(mainTf).toMatch(/tag_prefixes = \["staging-ok-"\]/)
    })
  })

  describe('ADR-0123: receipt files live in a private bucket the API alone reaches', () => {
    const receiptsTf = read('infra/gcp/receipts.tf')
    const bucket = /resource "google_storage_bucket" "receipts" \{([\s\S]*?)\n\}/.exec(receiptsTf)?.[1] ?? ''
    const infraTf = readdirSync(repoFile('infra/gcp'))
      .filter((name) => name.endsWith('.tf'))
      .map((name) => read(`infra/gcp/${name}`))
      .join('\n')

    it('OpenTofu: one bucket per project, private, 7 days of soft delete like point-in-time recovery, no versioning', () => {
      expect(bucket).toMatch(/name\s+= "\$\{var\.project_id\}-receipts"/)
      expect(bucket).toMatch(/location\s+= var\.region/)
      expect(bucket).toMatch(/uniform_bucket_level_access = true/)
      expect(bucket).toMatch(/public_access_prevention\s+= "enforced"/)
      expect(bucket).toMatch(/force_destroy = false/)
      expect(bucket).toMatch(/versioning \{\s+enabled = false\s+\}/)
      expect(bucket).toMatch(/AbortIncompleteMultipartUpload/)
      // Soft delete and the tax-data instance's point-in-time recovery cover the same window.
      const softDeleteDays = Number(/retention_duration_seconds = (\d+)/.exec(bucket)?.[1]) / 86_400
      const pitrDays = Number(/transaction_log_retention_days = (\d+)/.exec(mainTf)?.[1])
      expect(softDeleteDays).toBe(7)
      expect(softDeleteDays).toBe(pitrDays)
      expect(mainTf).toMatch(/"storage\.googleapis\.com",/)
      expect(variablesTf).toMatch(/variable "egress_allowed_fqdns"[\s\S]*?"storage\.googleapis\.com",[\s\S]*?\n\}/)
    })

    it('OpenTofu: the API service account alone holds a role on the bucket, objectUser, and nobody holds storage admin', () => {
      const bindings = [...infraTf.matchAll(/resource "google_storage_bucket_iam_[a-z]+" "[\w]+" \{([\s\S]*?)\n\}/g)].map((match) => match[1] ?? '')
      expect(bindings).toHaveLength(1)
      expect(bindings[0]).toMatch(/bucket = google_storage_bucket\.receipts\.name/)
      expect(bindings[0]).toMatch(/role\s+= "roles\/storage\.objectUser"/)
      expect(bindings[0]).toMatch(/member = "serviceAccount:\$\{google_service_account\.api_runtime\.email\}"/)
      expect(infraTf).not.toMatch(/roles\/storage\.(admin|objectAdmin)/)
    })

    it('ADR-0124: clamd runs as a sidecar of the API, the same image as compose, reached on the loopback only', () => {
      const apiDeploy = stepFrom('gcloud run deploy steuereule-api')
      const api = apiDeploy.slice(apiDeploy.indexOf('--container api'), apiDeploy.indexOf('--container clamav'))
      const sidecar = apiDeploy.slice(apiDeploy.indexOf('--container clamav'))
      expect(api).toMatch(/--image "\$API_IMAGE" --port 8080/)
      // The env vars and secrets belong to the API container, not to the scanner.
      expect(api).toMatch(/--update-secrets "\$API_SECRETS"/)
      expect(sidecar).not.toMatch(/--update-secrets|--port/)
      expect(sidecar).toMatch(/--image "\$CLAMAV_IMAGE"/)
      expect(sidecar).toMatch(/--startup-probe "tcpSocket\.port=3310,/)
      const deployImage = /^CLAMAV_IMAGE='docker\.io\/(clamav\/clamav:[^']+@sha256:[0-9a-f]{64})'$/m.exec(read('scripts/deploy/deploy-api.sh'))?.[1]
      const composeImage = /^ {2}clamav:\n {4}image: (\S+)$/m.exec(read('docker-compose.yml'))?.[1]
      expect(deployImage).toBeDefined()
      expect(deployImage).toBe(composeImage)
      // No clamd host on the deployment: the API's default is the sidecar on 127.0.0.1.
      expect(apiEnvFlag).not.toMatch(/MALWARE_SCAN_/)
      expect(variablesTf).toMatch(/variable "egress_allowed_fqdns"[\s\S]*?"database\.clamav\.net",[\s\S]*?\n\}/)
    })

    it('the deploy runs the GCS driver on the bucket the wizard takes from the OpenTofu output', () => {
      const pairs = gcloudEnvPairs(apiEnvFlag)
      expect(pairs.RECEIPT_STORAGE_DRIVER).toBe('gcs')
      expect(pairs.RECEIPT_STORAGE_BUCKET).toBe('$RECEIPT_STORAGE_BUCKET')
      expect(deployYml).toMatch(/^ {6}RECEIPT_STORAGE_BUCKET: \$\{\{ vars\.GCP_RECEIPT_BUCKET \}\}$/m)
      expect(foldedList(deployYml, 'REQUIRED_VARIABLES')).toContain('GCP_RECEIPT_BUCKET')
      expect(read('infra/gcp/outputs.tf')).toMatch(/output "receipt_bucket" \{[\s\S]*?value\s+= google_storage_bucket\.receipts\.name/)
      expect(wizard).toMatch(/set_var GCP_RECEIPT_BUCKET "\$\(tofu_output receipt_bucket\)"/)
      // No key on Cloud Run: its identity reaches the bucket. The S3 login exists only as optional secrets of the S3 driver.
      expect(hclList(mainTf, 'required_secrets').filter((name) => name.startsWith('RECEIPT_STORAGE'))).toEqual([])
      expect(foldedList(deployYml, 'REQUIRED_SECRETS').filter((name) => name.startsWith('RECEIPT_STORAGE'))).toEqual([])
      expect(apiEnvFlag).not.toMatch(/RECEIPT_STORAGE_S3_/)
    })

    describe('the local stores', () => {
      const composeBase = read('docker-compose.yml')
      const service = (name: string) => new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [\\w-]+:\\n|\\nvolumes:)`).exec(composeBase)?.[1] ?? ''

      it('MinIO and its bucket job run pinned images and the login the API defaults to outside production', () => {
        for (const name of ['minio', 'minio-init', 'fake-gcs']) expect(service(name), name).toMatch(/^ {4}image: [\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/m)
        for (const name of ['minio', 'minio-init']) {
          expect(service(name), name).toMatch(/MINIO_ROOT_USER: \$\{RECEIPT_STORAGE_S3_ACCESS_KEY_ID:-steuereule\}/)
          expect(service(name), name).toMatch(/MINIO_ROOT_PASSWORD: \$\{RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY:-steuereule-dev-secret\}/)
        }
        expect(service('minio')).toMatch(/healthcheck:/)
        expect(service('minio-init')).toMatch(/minio:\n\s+condition: service_healthy/)
        expect(service('minio-init')).toMatch(/RECEIPT_BUCKET: \$\{RECEIPT_STORAGE_BUCKET:-steuereule-receipts\}/)
        expect(service('minio-init')).toMatch(/mc mb --ignore-existing "local\/\$\$RECEIPT_BUCKET"/)
        expect(service('minio-init')).toMatch(/mc anonymous set none "local\/\$\$RECEIPT_BUCKET"/)
        // The emulator is only for the contract test and stays out of a plain `docker compose up`.
        expect(service('fake-gcs')).toMatch(/profiles: \['contract'\]/)
        expect(service('fake-gcs')).toMatch(/'-scheme', 'http', '-port', '4443'/)
      })

      it('the local production-shaped stack uses that MinIO, with driver, bucket and keys from .env', () => {
        const apiEnv = composeProd.slice(composeProd.indexOf('x-api-env'), composeProd.indexOf('\nservices:'))
        const api = composeProd.slice(composeProd.indexOf('\n  api:'), composeProd.indexOf('\n  web:'))
        expect(apiEnv).toMatch(/^ {2}RECEIPT_STORAGE_DRIVER: \$\{RECEIPT_STORAGE_DRIVER\}$/m)
        expect(apiEnv).toMatch(/^ {2}RECEIPT_STORAGE_BUCKET: \$\{RECEIPT_STORAGE_BUCKET\}$/m)
        expect(apiEnv).toMatch(/^ {2}RECEIPT_STORAGE_S3_ENDPOINT: http:\/\/minio:9000$/m)
        expect(apiEnv).toMatch(/^ {2}RECEIPT_STORAGE_S3_ACCESS_KEY_ID: \$\{RECEIPT_STORAGE_S3_ACCESS_KEY_ID\}$/m)
        expect(apiEnv).toMatch(/^ {2}RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY: \$\{RECEIPT_STORAGE_S3_SECRET_ACCESS_KEY\}$/m)
        expect(api).toMatch(/minio-init:\n\s+condition: service_completed_successfully/)
        // ADR-0124: the scan over the compose network, and the API waits until clamd can give a verdict.
        expect(apiEnv).toMatch(/^ {2}MALWARE_SCAN_CLAMD_HOST: clamav$/m)
        expect(api).toMatch(/clamav:\n\s+condition: service_healthy/)
        expect(envExample).toMatch(/^RECEIPT_STORAGE_DRIVER=s3$/m)
        expect(envExample).toMatch(/^RECEIPT_STORAGE_BUCKET=steuereule-receipts$/m)
      })
    })

    it('CI: every job that boots the API or runs its integration tier starts the bucket and clamd first', () => {
      const action = read('.github/actions/start-receipt-services/action.yml')
      // ADR-0124: uploads are refused without a verdict, so the job waits until clamd has loaded its signatures.
      expect(action).toMatch(/docker compose -f docker-compose\.yml -f "\$RUNNER_TEMP\/registry-images\.json" up -d --wait clamav$/m)
      expect(action).toMatch(/docker compose -f docker-compose\.yml -f "\$RUNNER_TEMP\/registry-images\.json" up -d --wait minio$/m)
      expect(action).toMatch(/docker compose -f docker-compose\.yml -f "\$RUNNER_TEMP\/registry-images\.json" run --rm --no-deps minio-init$/m)
      const bootsApi = /dist\/main\.js|test:integration|test:live|loadtest-seed/
      let jobs = 0
      for (const name of readdirSync(repoFile('.github/workflows')).filter((file) => file.endsWith('.yml'))) {
        const workflow = read(`.github/workflows/${name}`)
        for (const job of workflow.slice(workflow.indexOf('\njobs:')).split(/\n(?=  [\w-]+:\n)/).slice(1)) {
          const first = job.search(bootsApi)
          if (first === -1) continue
          jobs += 1
          const started = job.indexOf('uses: ./.github/actions/start-receipt-services')
          expect(started, `${name} ${job.split('\n')[0]?.trim()}`).toBeGreaterThan(-1)
          expect(started, `${name} ${job.split('\n')[0]?.trim()} starts the bucket and clamd before the API`).toBeLessThan(first)
        }
      }
      expect(jobs).toBeGreaterThanOrEqual(8)
      const integration = read('.github/workflows/quality.yml').split(/\n(?=  [\w-]+:\n)/).find((job) => job.startsWith('  integration:')) ?? ''
      expect(integration).toMatch(/CONTRACT_S3_ENDPOINT: http:\/\/localhost:9000/)
      expect(integration).toMatch(/CONTRACT_GCS_ENDPOINT: http:\/\/localhost:4443/)
      expect(integration).toMatch(/start-receipt-services\n\s+with:\n\s+gcs-emulator: 'true'/)
    })
  })

  it('H2-35: the nightly evaluation skips its job until enabled, and fails rather than passing without its key', () => {
    const nightly = read('.github/workflows/ai-eval-nightly.yml')
    expect(nightly).toMatch(/^ {4}if: github\.event_name == 'workflow_dispatch' \|\| vars\.AI_EVAL_ENABLED == 'true'$/m)
    expect(nightly).toMatch(/AI_EVAL_GEMINI_API_KEY is not set[\s\S]*?exit 1/)
    expect(nightly).not.toMatch(/present=false/)
  })
})

describe('scripts run by workflow steps (ADR-0112)', () => {
  const workflows = ['ci.yml', 'deploy.yml', 'release.yml'].map((name) => ({ name, text: read(`.github/workflows/${name}`) }))
  /** Every `run: <path>.sh` step with the job it sits in and whether a checkout precedes it in that job. */
  const scriptSteps = workflows.flatMap(({ name, text }) => {
    const lines = text.split('\n')
    return lines.flatMap((line, index) => {
      // A script may take the names of the variables it works on (`verify-images.sh API_IMAGE`).
      const script = /^ *run: ((?:scripts|e2e)\/[\w./-]+\.sh)(?: [A-Z_]+)*$/.exec(line)?.[1]
      if (!script) return []
      let start = index
      while (start > 0 && !/^ {2}[\w-]+:$/.test(lines[start] ?? '')) start -= 1
      const job = (lines[start] ?? '').trim()
      const checkedOut = lines.slice(start, index).some((l) => /uses: actions\/checkout@/.test(l) || /uses: \.\/\.github\/actions\//.test(l))
      return [{ workflow: name, job, script, checkedOut }]
    })
  })

  it('every script under scripts/deploy is run by a step of deploy.yml, and every referenced script exists', () => {
    const referenced = scriptSteps.filter((s) => s.workflow === 'deploy.yml').map((s) => s.script)
    const onDisk = readdirSync(repoFile('scripts/deploy')).map((name) => `scripts/deploy/${name}`)
    expect([...new Set(referenced)].sort()).toEqual([...onDisk].sort())
  })

  // Supply chain: no image runs before its signature and build provenance verified (scripts/deploy/verify-images.sh).
  it('every image is verified before the migrate job or a Cloud Run service runs it', () => {
    // The workflow as written: deployYml has the scripts inlined, which would hide the order of the steps.
    const raw = read('.github/workflows/deploy.yml')
    const verified = new Set<string>()
    const at = (pattern: RegExp) => raw.search(pattern)
    for (const [image, runs] of [
      ['API_IMAGE', [/run: scripts\/deploy\/run-migrations\.sh/, /run: scripts\/deploy\/deploy-api\.sh/]],
      ['WEB_IMAGE', [/gcloud run deploy steuereule-web\b/]],
      ['WEBSITE_IMAGE', [/gcloud run deploy steuereule-website\b/]],
    ] as const) {
      const verify = at(new RegExp(`run: scripts/deploy/verify-images\\.sh[A-Z_ ]* ${image}\\b`))
      expect(verify, `${image} is verified`).toBeGreaterThan(0)
      for (const run of runs) {
        const position = at(run)
        expect(position, String(run)).toBeGreaterThan(0)
        expect(verify, `${image} verified before ${String(run)}`).toBeLessThan(position)
      }
      verified.add(image)
    }
    expect(verified.size).toBe(3)
  })

  it('a script run by a step stops at the first failing command, as the default shell of the step did', () => {
    expect(scriptSteps.length).toBeGreaterThan(0)
    for (const { script } of scriptSteps) expect(read(script), script).toMatch(/^set -e/m)
  })

  it('a step that runs a script comes after the job checked the repository out (the script is in the repository)', () => {
    for (const step of scriptSteps) expect(step.checkedOut, `${step.workflow} ${step.job}: ${step.script} runs before any checkout`).toBe(true)
  })
})

/**
 * Every `$NAME` a step of deploy.yml reads, in its own run block or in the scripts/deploy script it runs, is defined
 * where the step runs: in the job's env, the step's env, the runner's own variables, or assigned by an earlier step
 * of the same job (GITHUB_ENV) or by the step itself. An env value that only another job defines is empty here,
 * and a check on it fails every deploy (the configuration gate in the images stage read the rollout's variables).
 */
describe('every variable a deploy step reads is defined in its job', () => {
  const RUNNER = /^(GITHUB_\w+|RUNNER_\w+|CI|HOME|PATH|PWD)$/
  const raw = read('.github/workflows/deploy.yml')

  /** The keys of an `env:` block at the given indent, in the text that follows `env:`. */
  const envKeys = (block: string, indent: number): string[] => {
    const keys: string[] = []
    for (const line of block.split('\n')) {
      if (line.trim() === '' || line.trimStart().startsWith('#')) continue
      const lead = line.length - line.trimStart().length
      if (lead < indent) break
      const key = new RegExp(`^ {${indent}}([A-Z][A-Z0-9_]*):`).exec(line)?.[1]
      if (key) keys.push(key)
    }
    return keys
  }

  /** What a step runs: its run block, or the script it calls with the variable names it passes. */
  const runOf = (step: string): { text: string; args: string[] } => {
    const script = /\n {8}run: (scripts\/deploy\/[\w-]+\.sh)((?: [A-Z_]+)*)\s*(?:\n|$)/.exec(step)
    if (script) return { text: read(script[1] ?? ''), args: (script[2] ?? '').trim().split(/\s+/).filter(Boolean) }
    const block = /\n {8}run: [|>]-?\n((?: {10}.*\n?|\s*\n)+)/.exec(step)?.[1] ?? /\n {8}run: (.*)/.exec(step)?.[1] ?? ''
    return { text: block, args: [] }
  }

  const assigned = (text: string, args: string[]): string[] => [
    ...[...text.matchAll(/\b([A-Z][A-Z0-9_]*)=/g)].map((m) => m[1] ?? ''),
    ...[...text.matchAll(/\bread -r ((?:[A-Za-z_]+ ?)+)/g)].flatMap((m) => (m[1] ?? '').split(' ')),
    // pin-image-digests.sh writes <VAR>, <VAR>_NAME and <VAR>_DIGEST for each variable it is given.
    ...args.flatMap((name) => [name, `${name}_NAME`, `${name}_DIGEST`]),
  ]

  const jobs = raw.slice(raw.indexOf('\njobs:')).split(/\n(?=  [\w-]+:\n)/).slice(1)
  it('finds the stages of the deploy', () => {
    expect(jobs.map((job) => /^ {2}([\w-]+):/.exec(job)?.[1])).toEqual(['variable-scope', 'images', 'deploy'])
  })

  for (const job of jobs) {
    const name = /^ {2}([\w-]+):/.exec(job)?.[1] ?? '?'
    it(`job ${name}`, () => {
      const jobEnvAt = job.indexOf('\n    env:\n')
      const defined = new Set(jobEnvAt === -1 ? [] : envKeys(job.slice(jobEnvAt + '\n    env:\n'.length), 6))
      const missing: string[] = []
      for (const step of job.split('\n      - ').slice(1)) {
        const stepEnvAt = step.indexOf('\n        env:\n')
        const stepEnv = stepEnvAt === -1 ? [] : envKeys(step.slice(stepEnvAt + '\n        env:\n'.length), 10)
        const { text, args } = runOf(step)
        const own = new Set([...stepEnv, ...assigned(text, args)])
        for (const used of new Set([...text.matchAll(/\$\{?([A-Z][A-Z0-9_]*)/g)].map((m) => m[1] ?? ''))) {
          if (!RUNNER.test(used) && !defined.has(used) && !own.has(used)) missing.push(`${step.split('\n')[0]}: $${used}`)
        }
        for (const key of assigned(text, args)) defined.add(key)
      }
      expect(missing).toEqual([])
    })
  }
})

// The local stores run with credentials and keys that are published in this repository (docker-compose.yml,
// .env.example). `run-locality.ts` accepts them because "nothing beyond the machine can reach" a local stack; a
// port published without a host address listens on every interface, the Wi-Fi the laptop is on included.
describe('the local data stores are published on loopback only', () => {
  const composeBase = read('docker-compose.yml')
  const published = [...composeBase.matchAll(/^\s+- '([^'\n]*:\d+)'\s*$/gm)].map((match) => match[1] ?? '')

  it('finds the port mappings of postgres, redis and mailpit', () => {
    expect(published.length).toBeGreaterThanOrEqual(4)
    expect(published.some((mapping) => mapping.endsWith(':5432'))).toBe(true)
    expect(published.some((mapping) => mapping.endsWith(':6379'))).toBe(true)
  })

  it.each(published)('%s names 127.0.0.1 as its host address', (mapping) => {
    expect(mapping).toMatch(/^127\.0\.0\.1:/)
  })
})

describe('ADR-0122: the app release of release.yml', () => {
  const release = read('.github/workflows/release.yml')
  /** The text of one job of release.yml, from its key to the next job. */
  const job = (name: string) => release.split(/\n(?=  [\w-]+:\n)/).find((part) => part.startsWith(`  ${name}:`)) ?? ''
  const appConfig = read('apps/mobile-web/app.config.ts')

  it('EXPO_TOKEN reaches only the steps that call EAS, never a whole job', () => {
    for (const name of ['apps', 'apps-update']) {
      const text = job(name)
      expect(text.length, name).toBeGreaterThan(0)
      // A job-level env block sits at four spaces; a step's at ten.
      expect(text, name).not.toMatch(/^ {4}env:\n(?: {6}.*\n)*? {6}EXPO_TOKEN:/m)
      for (const step of text.split(/\n(?= {6}- )/).filter((part) => /EXPO_TOKEN:/.test(part))) {
        expect(step, name).toMatch(/node scripts\/release\/app-stores\.mjs|eas (?:build|submit|update)\b/)
      }
    }
  })

  it('the over-the-air update waits for the production deploy and is signed, or fails', () => {
    expect(job('apps')).not.toMatch(/eas update/)
    const update = job('apps-update')
    expect(update).toMatch(/needs: \[apps, deploy\]/)
    // No always() or failure(): the implicit success() keeps a rejected or failed deploy from publishing.
    expect(update).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)|!cancelled/)
    expect(update).toMatch(/--private-key-path "\$key"/)
    expect(update).toMatch(/\[ ! -s certs\/certificate\.pem \][\s\S]*?exit 1/)
    expect(update).toMatch(/\[ -z "\$EXPO_UPDATES_PRIVATE_KEY" \][\s\S]*?exit 1/)
    expect(update).toMatch(/umask 077/)
    expect(update).toMatch(/trap 'rm -f "\$key"' EXIT/)
  })

  it('the binaries embed the update certificate: the build refuses to start without it', () => {
    const apps = job('apps')
    const check = apps.indexOf('[ ! -s apps/mobile-web/certs/certificate.pem ]')
    expect(check).toBeGreaterThan(0)
    expect(check).toBeLessThan(apps.indexOf('eas build'))
    expect(appConfig).toMatch(/codeSigningCertificate: UPDATE_CERTIFICATE, codeSigningMetadata: \{ keyid: 'main', alg: 'rsa-v1_5-sha256' \}/)
    expect(appConfig).toMatch(/const UPDATE_CERTIFICATE = '\.\/certs\/certificate\.pem'/)
    expect(appConfig).toMatch(/DISTRIBUTED_PROFILES = new Set\(\['preview', 'production'\]\)/)
    expect(appConfig).toMatch(/\.\.\.updateCodeSigning\(projectRoot\)/)
  })

  it('the store wizard stores a public key only after its private half was stored', () => {
    const storeWizard = read('scripts/setup/app-stores-wizard.sh')
    // VAPID: written to .env.app-stores and the service only when the private key reached Secret Manager; kept on a
    // re-run only while Secret Manager has the private key.
    expect(storeWizard).toMatch(/if add_server_secret VAPID_PRIVATE_KEY "\$VAPID_PRIVATE_KEY"; then\n\s+server_env VAPID_PUBLIC_KEY "\$VAPID_PUBLIC_KEY"/)
    expect(storeWizard).toMatch(/if \[\[ -n "\$VAPID_PUBLIC_KEY" \]\] && server_secret_exists VAPID_PRIVATE_KEY; then/)
    expect(storeWizard.match(/server_env VAPID_PUBLIC_KEY/g)).toHaveLength(2)
    // Update signing: the private key goes to GitHub from stdin; the certificate is written only after that succeeded.
    const generate = storeWizard.slice(storeWizard.indexOf('generate_update_signing_key() {'), storeWizard.indexOf('\n}\n', storeWizard.indexOf('generate_update_signing_key() {')))
    const upload = generate.indexOf('gh secret set EXPO_UPDATES_PRIVATE_KEY --env "$GH_ENVIRONMENT" < "$UPDATE_KEY_DIR/keys/private-key.pem"')
    expect(upload).toBeGreaterThan(0)
    expect(generate.indexOf('"$UPDATE_CERTIFICATE"')).toBeGreaterThan(upload)
    expect(generate).toMatch(/umask 077/)
    expect(generate).toMatch(/rm -rf "\$UPDATE_KEY_DIR"/)
    expect(storeWizard).toMatch(/UPDATE_CERTIFICATE="apps\/mobile-web\/certs\/certificate\.pem"/)
  })

  it('the app SBOM comes from the app\'s own dependency tree, not a directory without a lockfile', () => {
    const apps = job('apps')
    expect(apps).not.toMatch(/scan-ref: apps\/mobile-web/)
    expect(apps).toMatch(/pnpm --filter @steuereule\/mobile-web list --prod --depth Infinity --json/)
    expect(apps).toMatch(/node scripts\/release\/app-sbom\.mjs "\$RUNNER_TEMP\/app-dependencies\.json" "\$VERSION" > dist-apps\/sbom-release-app\.cdx\.json/)
  })
})
