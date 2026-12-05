// The native half of the Expo config (ADR-0122). app.json holds what web and native share; this file adds the
// iOS and Android targets, the permissions and the config plugins of the native modules, and the EAS Update
// channel. Native projects are generated from it on every build (`expo prebuild`, continuous native generation):
// `ios/` and `android/` are never committed.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfigContext, ExpoConfig } from 'expo/config'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const packageVersion = (require('./package.json') as { version: string }).version
const BUNDLE_ID = 'de.steuereule.app'

/** Set by `eas init` once the project exists on Expo; without it the update channel is simply not configured. */
const easProjectId = process.env['EAS_PROJECT_ID']
/** The Expo account or organisation that owns the project; CI sets it with the project id. */
const easOwner = process.env['EAS_OWNER']
/**
 * Path of the Firebase config of the Android app. Android receives push through FCM, so the build needs it; EAS
 * provides it as a file environment variable (scripts/setup/app-stores-wizard.sh). Without it the build has no push.
 */
const googleServicesFile = process.env['GOOGLE_SERVICES_JSON']

/**
 * Certificate of the key that signs the over-the-air updates (expo-updates code signing). It is public and committed;
 * the private key lives only in the GitHub environment app-stores (scripts/setup/app-stores-wizard.sh). A binary built
 * with it accepts only updates signed with that key, so a stolen Expo token alone cannot push code to the apps.
 */
const UPDATE_CERTIFICATE = './certs/certificate.pem'
/** The EAS build profiles whose binaries reach testers or users; EAS_BUILD_PROFILE names the profile on the EAS build server. */
const DISTRIBUTED_PROFILES = new Set(['preview', 'production'])

/**
 * The code-signing part of `updates`. A distributed binary without the certificate would accept unsigned updates for
 * as long as it is installed, so its build stops here instead.
 */
function updateCodeSigning(projectRoot: string): Pick<NonNullable<ExpoConfig['updates']>, 'codeSigningCertificate' | 'codeSigningMetadata'> {
  if (existsSync(join(projectRoot, UPDATE_CERTIFICATE))) {
    return { codeSigningCertificate: UPDATE_CERTIFICATE, codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' } }
  }
  const profile = process.env['EAS_BUILD_PROFILE']
  if (profile !== undefined && DISTRIBUTED_PROFILES.has(profile)) {
    throw new Error(
      `apps/mobile-web/${UPDATE_CERTIFICATE.slice(2)} is missing: a ${profile} build without it would accept unsigned over-the-air updates. Generate it with scripts/setup/app-stores-wizard.sh and commit it.`,
    )
  }
  return {}
}

/** The path of the sign-in callback on the web host; the same constant lives in src/lib/native/browserSignInRedirect.ts. */
const SIGN_IN_CALLBACK_PATH = '/app/auth-callback'

/**
 * The host of the app's verified sign-in link (ADR-0122): Universal Links on iOS, App Links on Android. It is the web
 * app's host, which names this app under /.well-known. A distributed build without it could not sign in through a
 * provider, so its build stops here.
 */
function signInLinkHost(): string | null {
  const origin = process.env['EXPO_PUBLIC_WEB_ORIGIN'] ?? ''
  // Only https can be a verified link; a local build without one simply has no provider sign-in.
  if (URL.canParse(origin) && new URL(origin).protocol === 'https:') return new URL(origin).host
  const profile = process.env['EAS_BUILD_PROFILE']
  if (profile !== undefined && DISTRIBUTED_PROFILES.has(profile)) {
    throw new Error(`EXPO_PUBLIC_WEB_ORIGIN must be the web app's https origin: a ${profile} build without it has no sign-in link (apps/mobile-web/eas.json).`)
  }
  return null
}

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const linkHost = signInLinkHost()
  return {
    ...config,
    name: config.name ?? 'SteuerEule',
    slug: config.slug ?? 'steuereule',
    // The store version and the API's minimum version (ADR-0122 rule 12) are compared on this number. CI sets
    // APP_VERSION from the release tag vX.Y.Z; a local build falls back to the package version.
    version: process.env['APP_VERSION'] ?? packageVersion,
    ...(easOwner !== undefined ? { owner: easOwner } : {}),
    ios: {
      bundleIdentifier: BUNDLE_ID,
      supportsTablet: true,
      // Sign in with Apple (ADR-0122 rule 6) needs its entitlement in the binary.
      usesAppleSignIn: true,
      // The sign-in callback is a Universal Link of this app (ADR-0122); the web host lists the app's id.
      ...(linkHost !== null ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
      config: { usesNonExemptEncryption: false },
      infoPlist: {
        CFBundleDevelopmentRegion: 'de',
        // The wording of these prompts is the user's only explanation: what the permission is used for, nothing more.
        NSCameraUsageDescription: 'Die Kamera wird nur genutzt, um Belege und Dokumente für deine Steuererklärung zu fotografieren.',
        NSPhotoLibraryUsageDescription: 'Der Zugriff auf deine Fotos wird nur genutzt, damit du einen Beleg oder ein Dokument auswählen kannst.',
        NSMicrophoneUsageDescription: 'Das Mikrofon wird nur genutzt, wenn du der Eule etwas diktierst oder mit ihr sprichst.',
        NSSpeechRecognitionUsageDescription: 'Die Spracherkennung wandelt dein Diktat in Text um. Sie läuft über den Dienst deines Geräts.',
        NSFaceIDUsageDescription: 'Mit Face ID entsperrst du die SteuerEule, wenn du die Sperre eingeschaltet hast.',
      },
    },
    android: {
      package: BUNDLE_ID,
      ...(googleServicesFile !== undefined ? { googleServicesFile } : {}),
      permissions: ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.POST_NOTIFICATIONS', 'android.permission.USE_BIOMETRIC'],
      // Backups would copy the app's key-value preferences to a cloud the user did not choose; the session lives in the keystore.
      allowBackup: false,
      // The sign-in callback is an App Link of this app (ADR-0122): verified against the web host's assetlinks.json, so
      // no other app can register for it.
      ...(linkHost !== null
        ? { intentFilters: [{ action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: linkHost, pathPrefix: SIGN_IN_CALLBACK_PATH }], category: ['BROWSABLE', 'DEFAULT'] }] }
        : {}),
      // expo-screen-capture adds these for its screenshot listener, which the app does not use (it only sets FLAG_SECURE):
      // without them the Play Console asks for no photo-permission declaration.
      blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.DETECT_SCREEN_CAPTURE'],
    },
    // Code-only updates over the air: a fix to the app's JavaScript reaches users without store review. The
    // fingerprint of the native code is the runtime version, so an update never reaches a binary with other native code.
    // Every update is signed (updateCodeSigning); the release refuses to publish one without the key.
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      ...(easProjectId !== undefined ? { url: `https://u.expo.dev/${easProjectId}` } : {}),
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      ...updateCodeSigning(projectRoot),
    },
    extra: {
      ...config.extra,
      ...(easProjectId !== undefined ? { eas: { projectId: easProjectId } } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      'expo-secure-store',
      'expo-sqlite',
      'expo-updates',
      'expo-iap',
      ['expo-build-properties', { ios: { deploymentTarget: '17.4' }, android: { minSdkVersion: 26 } }],
      ['expo-local-authentication', { faceIDPermission: 'Mit Face ID entsperrst du die SteuerEule, wenn du die Sperre eingeschaltet hast.' }],
      [
        'expo-image-picker',
        {
          cameraPermission: 'Die Kamera wird nur genutzt, um Belege und Dokumente für deine Steuererklärung zu fotografieren.',
          photosPermission: 'Der Zugriff auf deine Fotos wird nur genutzt, damit du einen Beleg oder ein Dokument auswählen kannst.',
          microphonePermission: false,
        },
      ],
      [
        'expo-speech-recognition',
        {
          microphonePermission: 'Das Mikrofon wird nur genutzt, wenn du der Eule etwas diktierst oder mit ihr sprichst.',
          speechRecognitionPermission: 'Die Spracherkennung wandelt dein Diktat in Text um. Sie läuft über den Dienst deines Geräts.',
          androidSpeechServicePackages: ['com.google.android.googlequicksearchbox'],
        },
      ],
      'expo-notifications',
      'expo-apple-authentication',
    ],
  }
}
