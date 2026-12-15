import './config/env-snapshot.js'
import { publishLegacyMoneySchema } from './common/compile-tax-units.js'
import { documentRevisions } from './common/case-contract.js'
import { assertFakeKiNotInProduction } from './llm/fake-ki-env.js'
import { installProviderRejectionGuard } from './llm/provider-rejections.js'
import 'reflect-metadata'
import fastifyCookie from '@fastify/cookie'
import fastifyMultipart from '@fastify/multipart'
import { MULTIPART_LIMITS } from './common/multipart-limits.js'
import { ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from './app.module.js'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from './auth/auth.tokens.js'
import { mountBetterAuthHandler } from './auth/mount-better-auth.js'
import { installClientIpHeader } from './auth/client-ip.js'
import { installMinimumAppVersion, resolveMinimumAppVersion } from './app-version/minimum-app-version.js'
import { validationExceptionFactory } from './common/validation-exception-factory.js'
import { assertDatabaseMigrated, assertKeystoreMigrated } from './config/assert-database-migrated.js'
import { assertDatabaseRole } from './config/assert-database-role.js'
import { assertDatabaseReachable } from './config/assert-database-reachable.js'
import { assertEnvNotFileSourced } from './config/assert-env-not-file-sourced.js'
import { assertProductionConfig } from './config/production-config.js'
import { resolveTrustedProxies } from './config/trusted-proxies.js'
import { resolveTraceId } from './common/request-id.js'
import { buildCorsOptions } from './cors/build-cors-options.js'
import { installMcpBodyLimit } from './mcp/mcp-body-limit.js'
import { UserContextGuard } from './auth/user-context.guard.js'
import { registerHelmet } from './security/register-helmet.js'
import { installNoStoreDefault } from './security/no-store-default.js'

export async function buildApp(): Promise<NestFastifyApplication> {
  const fastifyAdapter = new FastifyAdapter({
    trustProxy: resolveTrustedProxies(),
    genReqId: (req: { headers: Record<string, string | string[] | undefined> }) => resolveTraceId(req.headers),
  })

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    fastifyAdapter,
    {
      logger: ['error', 'warn'],
      rawBody: true,
    },
  )

  // Before every route: better-auth keys its rate limits and session IPs on the address Fastify resolved
  // (ADR-0106 D3/D4), never on a client-supplied X-Forwarded-For.
  installClientIpHeader(fastifyAdapter.getInstance())
  // Before the routes and the auth mount: an app older than MIN_APP_VERSION is asked to update (ADR-0122 rule 12).
  installMinimumAppVersion(fastifyAdapter.getInstance(), resolveMinimumAppVersion())
  // Before the routes exist: the MCP message routes take a receipt file as base64 (beta P4, decision 6).
  // The token is checked before a large body is read, with the guard's own decision.
  installMcpBodyLimit(fastifyAdapter.getInstance(), (request) => app.get(UserContextGuard, { strict: false }).refuseBearerBeforeBody(request))

  fastifyAdapter.getInstance().addHook('onSend', async (request, reply) => {
    if (request.id) {
      void reply.header('x-request-id', request.id)
    }
  })

  // Before the routes exist: tax data is not left in a browser's cache (ASVS 8.2.1).
  installNoStoreDefault(fastifyAdapter.getInstance())

  app.enableCors(buildCorsOptions(process.env))

  // Graceful shutdown on SIGTERM/SIGINT for Cloud Run and Kubernetes SRE posture
  app.enableShutdownHooks()

  await app.register(fastifyCookie)
  await app.register(fastifyMultipart, { limits: MULTIPART_LIMITS })

  await registerHelmet(app)

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  )

  // The /docs Swagger UI is unauthenticated and runs with Helmet disabled on its routes
  // (register-helmet.ts). It exposes the full API surface, so it is mounted only outside production
  // (ADR-0104 LM1).
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('SteuerEule API')
      .setDescription('Onboarding profile endpoints (steuereule#29)')
      .setVersion('1.0')
      .build()
    const document = SwaggerModule.createDocument(app, config)
    publishLegacyMoneySchema(document)
    documentRevisions(document)
    SwaggerModule.setup('docs', app, document)
  }

  await app.init()
  const { auth } = app.get<BetterAuthBundle>(BETTER_AUTH_BUNDLE)
  await mountBetterAuthHandler(app, auth)

  return app
}

async function bootstrap(): Promise<void> {
  let running: NestFastifyApplication | undefined
  // Stop accepting and let requests in flight finish before the process ends on an unknown rejection (ADR-0109).
  installProviderRejectionGuard({ drain: () => running?.close() ?? Promise.resolve() })
  assertEnvNotFileSourced()
  // Every production value that is missing, malformed or a known dev value, named at once (beta P1).
  assertProductionConfig()
  assertFakeKiNotInProduction()

  await assertDatabaseReachable()

  await assertDatabaseMigrated()
  // Production only: the login must be the runtime login, never the owner of the tables (P11).
  await assertDatabaseRole()
  await assertKeystoreMigrated()

  const app = await buildApp()
  running = app
  const port = Number(process.env.PORT ?? 3000)
  await app.listen(port, '0.0.0.0')
}

if (process.env.VITEST !== 'true') {
  bootstrap().catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
}
