// The native half of the Expo config (ADR-0122). app.json holds what web and native share; this file adds the
// iOS and Android targets, the permissions and the config plugins of the native modules, and the EAS Update
// channel. Native projects are generated from it on every build (`expo prebuild`, continuous native generation):
// `ios/` and `android/` are never committed.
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

export default ({ config }: ConfigContext): ExpoConfig => ({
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
  },
  // Code-only updates over the air: a fix to the app's JavaScript reaches users without store review. The
  // fingerprint of the native code is the runtime version, so an update never reaches a binary with other native code.
  runtimeVersion: { policy: 'fingerprint' },
  updates: {
    ...(easProjectId !== undefined ? { url: `https://u.expo.dev/${easProjectId}` } : {}),
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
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
    ['expo-build-properties', { ios: { deploymentTarget: '16.0' }, android: { minSdkVersion: 26 } }],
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
})
