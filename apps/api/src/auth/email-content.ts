import type { ExistingAccountNotice, UnverifiedAccountWarning, VerificationEmail } from './email-sender.js'

export interface EmailContent {
  subject: string
  text: string
  html: string
}

export type EmailPurpose = 'provider-retired' | 'key-expiry' | 'key-renewed' | 'passkeys-replaced' | 'verification' | 'password-reset' | 'existing-account' | 'unverified-warning' | 'unverified-final'

export const RECOVERY_SUBJECT = {
  reminder: 'SteuerEule – Wiederherstellungsschlüssel erneuern',
  migrate: 'SteuerEule – Wechsel zur Passkey-Anmeldung',
  reissue: 'SteuerEule – Neuer Wiederherstellungsschlüssel',
  migrated: 'SteuerEule – Passkey-Anmeldung aktiviert',
  renewed: 'SteuerEule – Wiederherstellungsschlüssel erneuert',
} as const

const COPY: Record<EmailPurpose, { intro: string; action: string }> = {
  verification: {
    intro: 'Bitte bestätige deine E-Mail-Adresse, damit wir dein Konto absichern können.',
    action: 'E-Mail-Adresse bestätigen',
  },
  'password-reset': {
    intro: 'Du hast angefordert, dein Passwort zurückzusetzen. Wenn das nicht du warst, ignoriere diese E-Mail.',
    action: 'Neues Passwort festlegen',
  },
  'provider-retired': {
    intro: 'Deine Anmeldung wurde auf Passkeys umgestellt. Die Anmeldung mit Google oder Apple wurde deaktiviert. Andere Geräte wurden abgemeldet und Assistenten getrennt. Warst du das nicht? Kontaktiere sofort den SteuerEule-Support.',
    action: 'Zur Anmeldung',
  },
  'key-expiry': {
    intro: 'Dein Wiederherstellungsschlüssel läuft innerhalb von 90 Tagen ab. Melde dich mit deinem Passkey an und erneuere ihn unter Profil → Sicherheit. Speichere den neuen Schlüssel offline. Teile ihn mit niemandem.',
    action: 'Zur Anmeldung',
  },
  'key-renewed': {
    intro: 'Dein Wiederherstellungsschlüssel wurde erneuert. Der bisherige Schlüssel gilt nicht mehr. Warst du das nicht? Kontaktiere sofort den SteuerEule-Support.',
    action: 'Zur Anmeldung',
  },
  'passkeys-replaced': {
    intro: 'Deine Passkeys und dein Wiederherstellungsschlüssel wurden ersetzt. Alle Geräte wurden abgemeldet und Assistenten getrennt. Warst du das nicht? Sichere sofort dein E-Mail-Konto und kontaktiere den SteuerEule-Support.',
    action: 'Zur Anmeldung',
  },
  'existing-account': {
    intro: 'Jemand hat versucht, mit deiner E-Mail-Adresse ein SteuerEule-Konto anzulegen. Du hast schon eines: melde dich an oder setze dein Passwort zurück. Warst du das nicht, kannst du diese E-Mail ignorieren.',
    action: 'Zur Anmeldung',
  },
  'unverified-warning': {
    intro: 'Deine E-Mail-Adresse für SteuerEule ist noch nicht bestätigt. Bestätigst du sie nicht, löschen wir dein Konto mit allen Daten darin frühestens in etwa 7 Tagen. Melde dich an, um sie zu bestätigen oder deine Daten vorher zu exportieren.',
    action: 'Zur Anmeldung',
  },
  'unverified-final': {
    intro: 'Deine E-Mail-Adresse für SteuerEule ist noch immer nicht bestätigt. Frühestens in etwa einem Tag löschen wir dein Konto mit allen Daten darin. Melde dich an, um sie zu bestätigen oder deine Daten vorher zu exportieren.',
    action: 'Zur Anmeldung',
  },
}

/** The one wording of every transactional email, shared by all delivery channels. */
export function renderEmail(email: Pick<VerificationEmail | ExistingAccountNotice | UnverifiedAccountWarning, 'subject' | 'url'> & { enrolmentCode?: string; reissue?: boolean; migration?: boolean; recovery?: boolean }, purpose: EmailPurpose): EmailContent {
  if (purpose === 'verification' && email.enrolmentCode) {
    let intro = 'Dein Code zur Einrichtung eines Passkeys bei SteuerEule'
    if (email.reissue) intro = 'Dein Code für einen neuen Wiederherstellungsschlüssel'
    else if (email.migration) intro = 'Dein Code zum Wechsel von Google oder Apple zur Passkey-Anmeldung'
    else if (email.recovery) intro = 'Dein Code zur Wiederherstellung deines SteuerEule-Kontos'
    const note = email.reissue || email.migration ? 'Gültig für höchstens fünf Minuten. Bestätige nur deinen eigenen Wechsel. Gib diesen Code niemals weiter.' : 'Der Code gilt zehn Minuten. Gib ihn nur in deiner geöffneten SteuerEule ein. Falls du ihn nicht angefordert hast, ignoriere diese Nachricht.'
    return {
      subject: email.subject,
      text: [intro, email.enrolmentCode, note].join('\n\n'),
      html: `<p>${intro}</p><p><strong>${escapeHtml(email.enrolmentCode)}</strong></p><p>${note}</p>`,
    }
  }
  const { intro, action } = COPY[purpose]
  return {
    subject: email.subject,
    text: `${intro}\n\n${action}: ${email.url}\n\nDeine SteuerEule`,
    html:
      `<p>${escapeHtml(intro)}</p>` +
      `<p><a href="${escapeHtml(email.url)}">${escapeHtml(action)}</a></p>` +
      '<p>Deine SteuerEule</p>',
  }
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
