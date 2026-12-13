// Minimal static file server for the exported web bundle (`expo export --platform web`).
// Deliberately dependency-free (no `serve`/`http-server` package) — this only needs to
// answer plain GETs for the handful of file types Metro's web export produces, on its
// own origin/port, so the cross-origin gate (run.mjs) can prove real browser-enforced
// CORS between two distinct localhost origins (API vs web), not same-origin.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
}

const COMPRESSIBLE_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.map', '.wasm'])

// Hosts the on-device dictation downloads its model from (src/lib/dictation/modelStore.ts); the file
// hosts redirect to the CDN names below.
const MODEL_HOSTS = ['https://huggingface.co', 'https://*.huggingface.co', 'https://*.hf.co']

/**
 * Headers every response carries. The Content-Security-Policy is only sent when the API origin is known
 * (production: the Dockerfile and the deploy pass it): without it the page cannot be told which origin
 * it may call, and the local E2E servers that start without it keep running unrestricted. Under
 * NODE_ENV=production (the web image) the server refuses to start without it, so production never runs
 * without a CSP (WEB-21).
 *
 * Why each source (index.html has no inline script, the bundle no eval):
 *  - style-src 'unsafe-inline': react-native-web writes its styles into <style> tags at runtime.
 *  - script-src 'wasm-unsafe-eval': Tesseract (OCR) and onnxruntime (dictation) compile WebAssembly.
 *  - worker-src 'self' blob:: workers are served from /ocr and /dictation; the OCR library may wrap one in a blob.
 *  - connect-src: the API origin, plus the model host for the dictation download.
 *  - img-src data: blob:: inlined icons and receipt previews.
 *  - frame-src / child-src 'self' blob:: the PDF preview of a receipt is an <iframe src="blob:…"> (WEB-34).
 */
export function securityHeaders(apiOrigin) {
  const headers = {
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(self), microphone=(self), geolocation=(), payment=()',
  }
  if (apiOrigin) {
    headers['content-security-policy'] = [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' ${apiOrigin} ${MODEL_HOSTS.join(' ')}`,
      "worker-src 'self' blob:",
      "media-src 'self' blob:",
      "frame-src 'self' blob:",
      "child-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  }
  return headers
}

/** The origin of a URL ("https://api.example.org/x" -> "https://api.example.org"), or null when it is none. */
export function originOf(value) {
  if (!value) return null
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}


/** The path the system browser ends an app sign-in on (ADR-0122): a verified App Link / Universal Link of the app. */
export const APP_SIGN_IN_CALLBACK_PATH = '/app/auth-callback'
const SHA256_FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

/**
 * The association of the native app with this host (ADR-0122, App Links and Universal Links): which app may open
 * the sign-in callback. Built from the deploy's settings, so the web bundle needs no rebuild when a key changes.
 * Answers null for what is not configured; the host then serves no association and no app opens its links.
 *  - `appleTeamId`: the Apple Developer Team ID (10 characters), `appId` the bundle id.
 *  - `androidFingerprints`: SHA-256 fingerprints of the Android signing certificates (upload key and Play app
 *    signing), `AA:BB:…` as the Play Console shows them, comma-separated.
 */
export function appAssociation({ appId, appleTeamId, androidFingerprints } = {}) {
  const team = typeof appleTeamId === 'string' && /^[A-Z0-9]{10}$/.test(appleTeamId) ? appleTeamId : null
  const fingerprints = String(androidFingerprints ?? '')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter((value) => SHA256_FINGERPRINT.test(value))
  if (!appId) return { apple: null, android: null }
  return {
    apple: team ? { applinks: { details: [{ appIDs: [`${team}.${appId}`], components: [{ '/': APP_SIGN_IN_CALLBACK_PATH, comment: 'the sign-in of the app' }] }] } } : null,
    android:
      fingerprints.length > 0
        ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: appId, sha256_cert_fingerprints: fingerprints } }]
        : null,
  }
}

/**
 * What a browser shows at the sign-in callback when no app took the link over (the app is not installed, or the
 * link was opened by hand). Static, no script, nothing loaded from elsewhere; the one-time code in the address is
 * worth nothing without the verifier the app kept.
 */
const APP_SIGN_IN_CALLBACK_PAGE = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>SteuerEule – Anmeldung in der App</title></head>
<body><main><h1>Anmeldung in der App</h1>
<p>Diese Seite schließt eine Anmeldung in der SteuerEule-App ab. Öffne die App, um weiterzumachen.</p>
<p>Wolltest du dich im Browser anmelden? Dann starte die Anmeldung auf der Startseite neu.</p></main></body></html>
`

/**
 * Starts a static file server rooted at `rootDir`, falling back to `index.html` for any
 * path that doesn't resolve to a real file (Expo's web export is a single-page bundle).
 * Resolves once the server is actually listening.
 */
export function startStaticServer(rootDir, port, host = '127.0.0.1', options = {}) {
  const baseHeaders = securityHeaders(originOf(options.apiOrigin))
  const email = options.securityEmail
  if (email && !/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
    throw new Error('Invalid public SECURITY_EMAIL')
  }
  const securityText = [
    'Contact: https://github.com/NexusHero/Steuereule/security/advisories/new',
    ...(email ? ['Contact: mailto:' + email] : []),
    'Expires: 2027-11-30T00:00:00Z',
    'Preferred-Languages: de, en',
    'Policy: https://github.com/NexusHero/Steuereule/security/policy',
    '',
  ].join('\n')
  const fileCache = new Map()
  const association = appAssociation(options.appLinks)
  const associationFiles = new Map(
    [
      ['/.well-known/apple-app-site-association', association.apple],
      ['/.well-known/assetlinks.json', association.android],
    ].filter(([, body]) => body !== null).map(([path, body]) => [path, Buffer.from(JSON.stringify(body))]),
  )

  async function loadAsset(filePath) {
    const cached = fileCache.get(filePath)
    if (cached) return cached

    const fileStat = await stat(filePath).catch(() => null)
    if (!fileStat || fileStat.isDirectory()) return null

    const body = await readFile(filePath)
    const ext = extname(filePath)
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
    const etag = `"${createHash('sha256').update(body).digest('hex')}"`
    const gzipBody = COMPRESSIBLE_EXTENSIONS.has(ext) && body.length >= 256 ? gzipSync(body) : null

    const asset = { body, gzipBody, contentType, etag }
    fileCache.set(filePath, asset)
    return asset
  }

  const server = createServer(async (req, res) => {
    let decodedPath
    try {
      decodedPath = decodeURIComponent(new URL(req.url ?? '/', 'http://placeholder').pathname)
    } catch {
      // A malformed percent-encoding (`/%E0%A4%A`) is the client's error, not the server's (WEB-21).
      res.writeHead(400, { ...baseHeaders, 'content-type': 'text/plain' })
      res.end('Bad request')
      return
    }
    // The association files: JSON at the exact path, never the SPA fallback (Apple and Google refuse a redirect or
    // HTML there). Not configured is a 404, so no app opens this host's links.
    if (decodedPath === '/.well-known/security.txt') {
      res.writeHead(200, { ...baseHeaders, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' })
      res.end(req.method === 'HEAD' ? undefined : securityText)
      return
    }
    if (decodedPath.startsWith('/.well-known/')) {
      const body = associationFiles.get(decodedPath)
      res.writeHead(body ? 200 : 404, { ...baseHeaders, 'content-type': body ? 'application/json' : 'text/plain', 'cache-control': 'public, max-age=3600' })
      res.end(req.method === 'HEAD' ? undefined : (body ?? 'Not found'))
      return
    }
    if (decodedPath === APP_SIGN_IN_CALLBACK_PATH) {
      res.writeHead(200, { ...baseHeaders, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
      res.end(req.method === 'HEAD' ? undefined : APP_SIGN_IN_CALLBACK_PAGE)
      return
    }
    try {
      const requestPath = normalize(decodedPath)
      const safeSuffix = requestPath.replace(/^(\.\.[/\\])+/, '')
      const candidatePath = join(rootDir, safeSuffix)

      let isImmutableAsset = requestPath.startsWith('/_expo/static/')
      let asset = await loadAsset(candidatePath)
      if (!asset) {
        isImmutableAsset = false
        asset = await loadAsset(join(rootDir, 'index.html'))
      }
      if (!asset) {
        res.writeHead(404, { ...baseHeaders, 'content-type': 'text/plain' })
        res.end('Not found')
        return
      }

      const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache'

      if (req.headers['if-none-match'] === asset.etag) {
        res.writeHead(304, {
          ...baseHeaders,
          etag: asset.etag,
          'cache-control': cacheControl,
        })
        res.end()
        return
      }

      const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
      const useGzip = asset.gzipBody !== null && /\bgzip\b/.test(acceptEncoding)
      const payload = useGzip ? asset.gzipBody : asset.body

      const headers = {
        ...baseHeaders,
        'content-type': asset.contentType,
        'content-length': payload.length,
        'cache-control': cacheControl,
        etag: asset.etag,
        vary: 'Accept-Encoding',
      }
      if (useGzip) {
        headers['content-encoding'] = 'gzip'
      }

      res.writeHead(200, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      res.end(payload)
    } catch (error) {
      // The cause goes to the log, never to the client.
      console.error(`[static-server] ${req.method} ${req.url}: ${String(error)}`)
      res.writeHead(500, { ...baseHeaders, 'content-type': 'text/plain' })
      res.end('Internal error')
    }
  })

  return new Promise((promiseResolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => promiseResolve(server))
  })
}

// CLI entry point — `node static-server.mjs --root <dir> --port <n> [--host <h>] [--api-origin <url>]`.
// The API origin (for the CSP connect-src) may also come from the env API_ORIGIN.
// Used by CI/local scripts to boot the exported web bundle as its own background
// process (pidfile-tracked), symmetric with how the compiled API is booted, so both
// halves of the cross-origin pair are killed by PID only (#114), never a blanket kill.
const isMain = process.argv[1] && import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  const args = process.argv.slice(2)
  const getArg = (flag, fallback) => {
    const index = args.indexOf(flag)
    return index === -1 ? fallback : args[index + 1]
  }

  const root = resolve(getArg('--root', 'dist'))
  const port = Number(getArg('--port', '4173'))
  const host = getArg('--host', '127.0.0.1')

  const apiOrigin = getArg('--api-origin', process.env.API_ORIGIN)
  if (apiOrigin && !originOf(apiOrigin)) {
    console.error(`[static-server] API origin is not a URL: ${apiOrigin}`)
    process.exit(1)
  }
  if (!apiOrigin && process.env.NODE_ENV === 'production') {
    console.error('[static-server] an API origin (--api-origin or API_ORIGIN) is required under NODE_ENV=production: without it there is no Content-Security-Policy')
    process.exit(1)
  }

  // The app's identity for its App Links / Universal Links (ADR-0122); the deploy sets them on the web service.
  const appLinks = {
    appId: process.env.APP_LINKS_APP_ID || 'de.steuereule.app',
    appleTeamId: process.env.APP_LINKS_APPLE_TEAM_ID,
    androidFingerprints: process.env.APP_LINKS_ANDROID_FINGERPRINTS,
  }

  startStaticServer(root, port, host, { apiOrigin, appLinks, securityEmail: process.env.SECURITY_EMAIL })
    .then(() => {
      console.log(`[static-server] serving ${root} at http://${host}:${port}${apiOrigin ? ` (CSP for API ${originOf(apiOrigin)})` : ' (no CSP: API origin unknown)'}`)
    })
    .catch((error) => {
      console.error(`[static-server] failed to start: ${String(error)}`)
      process.exit(1)
    })
}
