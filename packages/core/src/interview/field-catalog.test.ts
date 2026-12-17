import { asCents } from '../common/cents'
import { describe, expect, it } from 'vitest'
import {
  AI_FORBIDDEN_FIELDS,
  AI_FORBIDDEN_SCREENS,
  FIELD_CATALOG,
  OWL_PERSONAL_DATA_CONSENT_VERSION,
  isAiWritableField,
  describeFieldForPrompt,
  documentFieldCents,
  fieldSpec,
  fieldsOfScreen,
  validateFieldValue,
} from './field-catalog'
import { QUESTIONS } from './interview'
import { SCREENS } from './marking'

describe('whole-euro document proposals', () => {
  it.each([
    'spenden-betrag', 'fortbildung-kosten', 'umzug-kosten', 'gesundheit-betrag',
    'dhf-miete', 'haushalt-dienstleistung-betrag', 'haushalt-handwerker-betrag',
    'haushalt-handwerker-rechnungsbetrag', 'haushalt-minijob-betrag',
  ])('rounds an expense up only for the whole-euro proposal in %s', field => {
    expect(documentFieldCents('interview', field, asCents(25000))).toBe(25000)
    expect(documentFieldCents('interview', field, asCents(25001))).toBe(25100)
    expect(documentFieldCents('interview', field, asCents(25049))).toBe(25100)
    expect(validateFieldValue('interview', field, '250,01 EUR')).toEqual({ ok: true, value: '251' })
    expect(validateFieldValue('interview', field, '250.49')).toEqual({ ok: true, value: '251' })
    expect(validateFieldValue('interview', field, '250.00')).toEqual({ ok: true, value: '250' })
    expect(validateFieldValue('interview', field, '250.01 CHF').ok).toBe(false)
    expect(validateFieldValue('interview', field, '9'.repeat(32) + '.01').ok).toBe(false)
  })

  it('keeps expense cents for work equipment and decimal wage lines', () => {
    expect(documentFieldCents('commute', 'workEquipmentEur', asCents(25001))).toBe(25001)
    for (const field of ['bruttoarbeitslohn', 'lohnsteuer', 'sozialversicherung']) {
      expect(documentFieldCents('lstb', field, asCents(25001))).toBe(25001)
    }
  })
})

const ok = (value: string) => ({ ok: true, value })

describe('field catalogue (ADR-0066)', () => {
  it('describes every screen, and every field exactly once', () => {
    expect(new Set(FIELD_CATALOG.map((f) => f.screen))).toEqual(new Set(SCREENS))
    const keys = FIELD_CATALOG.map((f) => `${f.screen}.${f.field}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect(fieldsOfScreen('interview').map((f) => f.field)).toEqual(Object.keys(QUESTIONS))
  })

  it('never offers the owl a screen or a field that identifies a person', () => {
    for (const spec of FIELD_CATALOG) {
      if (AI_FORBIDDEN_SCREENS.has(spec.screen) || AI_FORBIDDEN_FIELDS.has(spec.field)) {
        expect(spec.aiWritable, `${spec.screen}.${spec.field}`).toBe(false)
      }
    }
    expect(fieldSpec('profil', 'steuerId')?.aiWritable).toBe(false)
    expect(fieldSpec('kind', 'firstName')?.aiWritable).toBe(false)
    expect(fieldSpec('chLohnausweis', 'arbeitgeberName')?.aiWritable).toBe(false)
    expect(fieldSpec('lstb', 'bruttoarbeitslohn')?.aiWritable).toBe(true)
  })

  it('knows which screens have several rows a year', () => {
    expect(fieldSpec('kind', 'kinship')?.perInstance).toBe(true)
    expect(fieldSpec('vermietung', 'mieteinnahmen')?.perInstance).toBe(true)
    expect(fieldSpec('commute', 'oneWayKm')?.perInstance).toBe(false)
  })
})

describe('validateFieldValue', () => {
  it('refuses a field that does not exist, and an empty value', () => {
    expect(validateFieldValue('lstb', 'grossWageEur', '62000').ok).toBe(false)
    expect(validateFieldValue('nirgends', 'x', '1').ok).toBe(false)
    expect(validateFieldValue('lstb', 'bruttoarbeitslohn', '   ').ok).toBe(false)
  })

  it('takes amounts the way people and models write them, and stores plain digits', () => {
    for (const written of ['5000', '5.000', '5 000', '5.000 €', '5000 EUR', "5'000 EUR", ' 5000 ']) {
      expect(validateFieldValue('lstb', 'bruttoarbeitslohn', written), written).toEqual(ok('5000'))
    }
    expect(validateFieldValue('lstb', 'bruttoarbeitslohn', '5000,00')).toEqual(ok('5000.00'))
    expect(validateFieldValue('lstb', 'bruttoarbeitslohn', '1.234.567')).toEqual(ok('1234567'))
  })

  it('preserves gross wage cents even when the form later takes whole euros', () => {
    const cases: [string, string][] = [['5000,50', '5000.50'], ['948,60', '948.60'], ["3'592.80 EUR", '3592.80'], ['7.021,48 €', '7021.48'], ['2938.17', '2938.17'], ['0,49', '0.49']]
    for (const [written, stored] of cases) expect(validateFieldValue('lstb', 'bruttoarbeitslohn', written), written).toEqual(ok(stored))
    expect(validateFieldValue('chLohnausweis', 'andere-leistungen', '-118,40')).toEqual(ok('-118.40'))
  })

  it('refuses an explicit currency that does not match the target field', () => {
    for (const raw of ["5'000 CHF", '5000 Fr.', '19,90 chf']) {
      expect(validateFieldValue('lstb', 'bruttoarbeitslohn', raw).ok).toBe(false)
    }
    expect(validateFieldValue('chLohnausweis', 'krankenkasseChf', '12,30 €').ok).toBe(false)
  })

  it('refuses what is not an amount instead of guessing', () => {
    for (const written of ['xyz-unsinn', '-200', 'ca. 5000', '5k', '12,345', '1.2.3']) {
      expect(validateFieldValue('lstb', 'bruttoarbeitslohn', written).ok, written).toBe(false)
    }
  })

  it('bounds integers', () => {
    expect(validateFieldValue('commute', 'oneWayKm', '38')).toEqual(ok('38'))
    expect(validateFieldValue('commute', 'oneWayKm', '1000').ok).toBe(false)
    expect(validateFieldValue('vermietung', 'baujahr', '1995')).toEqual(ok('1995'))
    expect(validateFieldValue('vermietung', 'baujahr', '95').ok).toBe(false)
    expect(validateFieldValue('assessment', 'erstattung', '-350')).toEqual(ok('-350'))
    expect(validateFieldValue('assessment', 'festgesetzteSteuer', '-350').ok).toBe(false)
  })

  it('corrects the spelling of an enum value when it can only mean one, and refuses the rest', () => {
    expect(validateFieldValue('commute', 'transport', 'Pkw')).toEqual(ok('pkw'))
    expect(validateFieldValue('commute', 'transport', 'ÖPNV')).toEqual(ok('oepnv'))
    expect(validateFieldValue('rente', 'rentenart', 'Gesetzliche Rente')).toEqual(ok('GesetzlicheRente'))
    const refused = validateFieldValue('rente', 'rentenart', 'Gesetzliche Altersrente')
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.reason).toContain('GesetzlicheRente')
    expect(validateFieldValue('commute', 'transport', 'Fahrrad').ok).toBe(false)
  })

  it('reads yes and no for a yes/no field and stores true and false', () => {
    expect(validateFieldValue('kind', 'registeredWithMeAllYear', 'Ja')).toEqual(ok('true'))
    expect(validateFieldValue('kind', 'registeredWithMeAllYear', 'nein')).toEqual(ok('false'))
    expect(validateFieldValue('kind', 'registeredWithMeAllYear', 'true')).toEqual(ok('true'))
    expect(validateFieldValue('kind', 'registeredWithMeAllYear', 'vielleicht').ok).toBe(false)
  })

  it('takes dates in ISO and German form, and no date that does not exist', () => {
    expect(validateFieldValue('assessment', 'assessmentDate', '2027-08-14')).toEqual(ok('2027-08-14'))
    expect(validateFieldValue('assessment', 'assessmentDate', '14.08.2027')).toEqual(ok('2027-08-14'))
    expect(validateFieldValue('assessment', 'assessmentDate', '2027-02-30').ok).toBe(false)
    expect(validateFieldValue('assessment', 'assessmentDate', 'August 2027').ok).toBe(false)
  })

  it('checks weekdays, percentages and text length', () => {
    expect(validateFieldValue('commute', 'workdays', '1, 2,3,3')).toEqual(ok('1,2,3'))
    expect(validateFieldValue('commute', 'workdays', 'Mo-Fr').ok).toBe(false)
    expect(validateFieldValue('chLohnausweis', 'nbuvArbeitgeberProzent', '1,5')).toEqual(ok('1.5'))
    expect(validateFieldValue('chLohnausweis', 'nbuvArbeitgeberProzent', '150').ok).toBe(false)
    expect(validateFieldValue('commute', 'publicHolidayRegion', 'BY')).toEqual(ok('BY'))
    expect(validateFieldValue('commute', 'publicHolidayRegion', 'Bayern und Umgebung').ok).toBe(false)
  })

  it('applies the interview question’s own rules', () => {
    // The value that once made a whole interview unreadable.
    expect(validateFieldValue('interview', 'job', 'angestellt')).toEqual(ok('Angestellt'))
    expect(validateFieldValue('interview', 'job', 'xyz-unsinn').ok).toBe(false)
    expect(validateFieldValue('interview', 'spenden-betrag', '300 €')).toEqual(ok('300'))
    expect(validateFieldValue('interview', 'spenden-betrag', 'spaeter')).toEqual(ok('spaeter'))
    expect(validateFieldValue('interview', 'job', 'spaeter').ok).toBe(false)
    expect(validateFieldValue('interview', 'weg', '1000').ok).toBe(false)
  })

  it('never accepts the nonsense value on any field with a fixed form', () => {
    const lenient = FIELD_CATALOG.filter((spec) => validateFieldValue(spec.screen, spec.field, 'xyz-unsinn').ok)
    // Free text is the only thing that may hold arbitrary words.
    expect(lenient.every((spec) => spec.value.kind === 'text')).toBe(true)
  })
})

describe('describeFieldForPrompt', () => {
  it('tells the model what a value looks like', () => {
    expect(describeFieldForPrompt(fieldSpec('lstb', 'bruttoarbeitslohn')!)).toBe('bruttoarbeitslohn (Euro mit Cent)')
    expect(describeFieldForPrompt(fieldSpec('commute', 'transport')!)).toBe('transport („pkw“ | „oepnv“ | „andere“)')
    expect(describeFieldForPrompt(fieldSpec('kind', 'registeredWithMeAllYear')!)).toBe('registeredWithMeAllYear („true“ | „false“)')
    expect(describeFieldForPrompt(fieldSpec('interview', 'weg')!)).toBe('weg (ganze Zahl 0–999)')
    expect(describeFieldForPrompt(fieldSpec('rente', 'rentenart')!)).toContain('„GesetzlicheRente“')
  })
})

describe('the Swiss pension split and the tax-free Krankentaggeld in the catalogue', () => {
  it('lets the owl write the employer total and the paid-out Krankentaggeld', () => {
    for (const field of ['pkArbeitgeberGesamtChf', 'steuerfreiesKrankentaggeldChf', 'pkArbeitnehmerChf', 'pkArbeitgeberChf']) {
      expect(fieldSpec('chLohnausweis', field)?.aiWritable, field).toBe(true)
    }
    expect(validateFieldValue('chLohnausweis', 'pkArbeitgeberGesamtChf', "7'186 CHF")).toEqual(ok('7186'))
  })

  it('tells the model which pension field holds what, so "7.186, davon obligatorisch 2.892" lands in two fields without arithmetic', () => {
    expect(describeFieldForPrompt(fieldSpec('chLohnausweis', 'berufliche-vorsorge')!)).toContain('obligatorisch und überobligatorisch zusammen')
    expect(describeFieldForPrompt(fieldSpec('chLohnausweis', 'pkArbeitnehmerChf')!)).toContain('nur der obligatorische BVG-Teil')
    expect(describeFieldForPrompt(fieldSpec('chLohnausweis', 'pkArbeitgeberChf')!)).toContain('nur der obligatorische BVG-Teil')
    expect(describeFieldForPrompt(fieldSpec('chLohnausweis', 'pkArbeitgeberGesamtChf')!)).toContain('alle Arbeitgeberbeiträge')
    expect(describeFieldForPrompt(fieldSpec('chLohnausweis', 'krankentaggeldChf')!)).toContain('nicht das ausgezahlte Taggeld')
    const sickPay = describeFieldForPrompt(fieldSpec('chLohnausweis', 'steuerfreiesKrankentaggeldChf')!)
    expect(sickPay).toContain('NUR wenn es im Bruttolohn Ziffer 8 enthalten ist (N-Gre Zeile 9)')
    expect(sickPay).toContain('`propose_two_paths`')
    expect(sickPay).toContain('Lohnfortzahlung des Arbeitgebers ohne Versicherung: 0')
    expect(sickPay).toContain('nur der Teil der Versicherung')
  })
})

describe('the daily accident benefit (UVG/SUVA) in the catalogue', () => {
  it('is a whole amount the owl may write, with a hint that keeps it apart from the sickness benefit', () => {
    expect(fieldSpec('chLohnausweis', 'steuerfreiesUnfalltaggeldChf')?.aiWritable).toBe(true)
    expect(validateFieldValue('chLohnausweis', 'steuerfreiesUnfalltaggeldChf', "2'250 CHF")).toEqual(ok('2250'))
    const hint = describeFieldForPrompt(fieldSpec('chLohnausweis', 'steuerfreiesUnfalltaggeldChf')!)
    expect(hint).toContain('Unfallversicherung (UVG/SUVA)')
    expect(hint).toContain('Ziffer 8')
    expect(hint).toContain('steuerfreiesKrankentaggeldChf')
    expect(hint).toContain('erhöht aber den Steuersatz')
    expect(hint).toContain('propose_two_paths')
  })
})

describe('where the daily benefit came from (taggeldQuelle)', () => {
  it('is one of the current or legacy answers, which the owl may write, with a hint naming the field of each', () => {
    const spec = fieldSpec('chLohnausweis', 'taggeldQuelle')
    expect(spec?.aiWritable).toBe(true)
    expect(spec?.value).toEqual({ kind: 'enum', values: ['eigenerAnspruch', 'eigenerAnteil', 'arbeitgeberAnspruch', 'ungeklaert', 'krankentaggeldversicherung', 'lohnfortzahlung', 'beides', 'unfallversicherung', 'mutterschaftIv', 'kein'] })
    expect(validateFieldValue('chLohnausweis', 'taggeldQuelle', 'beides')).toEqual(ok('beides'))
    expect(validateFieldValue('chLohnausweis', 'taggeldQuelle', 'Arbeitgeber').ok).toBe(false)
    const hint = describeFieldForPrompt(spec!)
    expect(hint).toContain('Ziffer 8')
    expect(hint).toContain('steuerfreiesUnfalltaggeldChf')
    expect(hint).toContain('Lohnfortzahlung')
  })
})

describe('personal data with the owl (ADR-0091)', () => {
  it('marks every identifying field as personal: closed without consent, open with it', () => {
    for (const spec of FIELD_CATALOG) {
      if (AI_FORBIDDEN_SCREENS.has(spec.screen) || AI_FORBIDDEN_FIELDS.has(spec.field)) {
        expect(spec.personal, `${spec.screen}.${spec.field}`).toBe(true)
        expect(isAiWritableField(spec.screen, spec.field, false), `${spec.screen}.${spec.field}`).toBe(false)
      }
    }
    expect(isAiWritableField('profil', 'steuerId', true)).toBe(true)
    expect(isAiWritableField('stammdaten', 'iban', true)).toBe(true)
    expect(isAiWritableField('stammdaten', 'religion', true)).toBe(true)
    expect(isAiWritableField('kind', 'firstName', true)).toBe(true)
    expect(isAiWritableField('kopplung', 'filingType', true)).toBe(true)
    expect(isAiWritableField('commute', 'workplace', true)).toBe(true)
    expect(isAiWritableField('lstb', 'bruttoarbeitslohn', false)).toBe(true)
  })

  it('never lets the owl write the invitation code, consent or not: it is a key, not a figure of the return', () => {
    expect(isAiWritableField('kopplung', 'invitationCode', true)).toBe(false)
    expect(fieldSpec('kopplung', 'invitationCode')?.aiWritable).toBe(false)
  })

  it('refuses fields the catalogue does not know, with or without consent', () => {
    expect(isAiWritableField('lstb', 'unbekannt', true)).toBe(false)
  })

  it('carries a consent version, so a changed text asks again', () => {
    expect(OWL_PERSONAL_DATA_CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('offers the exchange rate of the Swiss certificate, the capital owner and the rental object description (C4)', () => {
    expect(validateFieldValue('chLohnausweis', 'wechselkurs', '1,065')).toEqual(ok('1.065'))
    expect(validateFieldValue('chLohnausweis', 'wechselkurs', '0.9412')).toEqual(ok('0.9412'))
    expect(validateFieldValue('chLohnausweis', 'wechselkurs', '7').ok).toBe(false)
    expect(validateFieldValue('chLohnausweis', 'wechselkursMonat', '2025')).toEqual(ok('2025'))
    expect(validateFieldValue('chLohnausweis', 'wechselkursMonat', '2025-03')).toEqual(ok('2025-03'))
    expect(validateFieldValue('chLohnausweis', 'wechselkursMonat', 'März').ok).toBe(false)
    expect(fieldSpec('chLohnausweis', 'wechselkurs')?.aiWritable).toBe(true)
    expect(validateFieldValue('kapital', 'inhaber', 'gemeinsam')).toEqual(ok('gemeinsam'))
    expect(fieldSpec('kapital', 'inhaber')?.aiWritable).toBe(true)
    expect(validateFieldValue('vermietung', 'livingArea', '85')).toEqual(ok('85'))
    expect(validateFieldValue('vermietung', 'einheiten', '3')).toEqual(ok('3'))
    expect(validateFieldValue('vermietung', 'depreciationAsLastYear', 'ja')).toEqual(ok('true'))
    expect(fieldSpec('vermietung', 'umlagen')?.aiWritable).toBe(true)
    expect(fieldSpec('vermietung', 'strasse')?.personal).toBe(true)
    expect(fieldSpec('vermietung', 'city')?.personal).toBe(true)
  })
})

describe('identifying numbers the owl writes with consent (ADR-0091)', () => {
  it('takes a Steuer-ID as 11 digits, also written with spaces, and nothing else', () => {
    expect(validateFieldValue('profil', 'steuerId', '86 095 742 719')).toEqual(ok('86095742719'))
    expect(validateFieldValue('kind', 'taxId', '12345678901')).toEqual(ok('12345678901'))
    expect(validateFieldValue('profil', 'steuerId', '1200').ok).toBe(false)
  })

  it('refuses a Steuer-ID of the profile whose check digit or shape is wrong (§ 139b AO), a dummy like 00000000000 too', () => {
    for (const dummy of ['00000000000', '12345678901', '86095742718']) expect(validateFieldValue('profil', 'steuerId', dummy).ok).toBe(false)
    expect(validateFieldValue('profil', 'steuerId', '86095742719').ok).toBe(true)
  })

  it('takes a Steuernummer as up to 13 digits, slashes left out', () => {
    expect(validateFieldValue('profil', 'steuernummer', '06/123/45678')).toEqual(ok('0612345678'))
    expect(validateFieldValue('profil', 'steuernummer', 'xyz').ok).toBe(false)
  })

  it('takes an IBAN without spaces, in capitals', () => {
    expect(validateFieldValue('stammdaten', 'iban', 'de89 3704 0044 0532 0130 00')).toEqual(ok('DE89370400440532013000'))
    expect(validateFieldValue('stammdaten', 'iban', '1200').ok).toBe(false)
  })
})

describe('master data the owl writes with consent (ADR-0091)', () => {
  it('takes the religion and the marital status only as the mask stores them', () => {
    expect(validateFieldValue('stammdaten', 'religion', 'rk')).toEqual(ok('RK'))
    expect(validateFieldValue('stammdaten', 'religion', 'katholisch').ok).toBe(false)
    expect(validateFieldValue('stammdaten', 'familienstand', 'verheiratet')).toEqual(ok('verheiratet'))
    expect(validateFieldValue('stammdaten', 'familienstand', 'Ehe').ok).toBe(false)
  })

  it('refuses an IBAN whose check digits do not add up', () => {
    expect(validateFieldValue('stammdaten', 'iban', 'DE89370400440532013001').ok).toBe(false)
  })
})

describe('the place of work (Strom-vs-chat R1, ADR-0091)', () => {
  it('is a catalogue field the owl may write only with consent to personal data', () => {
    for (const field of ['workplace', 'secondWorkplace']) {
      expect(fieldSpec('commute', field)).toBeDefined()
      expect(isAiWritableField('commute', field, false)).toBe(false)
      expect(isAiWritableField('commute', field, true)).toBe(true)
    }
  })
})

describe('what the owl is told about capital income and prepayments (Echtdatentest 18.11.2026)', () => {
  // The owl entered „682 € über dem Freistellungsauftrag“ as the income with 0 € allowance used: the
  // estimate then took the full allowance off again and taxed nothing. And it left the Soli out of the
  // prepayments, because it read the field as income tax only.
  const prompt = (screen: string, field: string) => describeFieldForPrompt(fieldSpec(screen, field)!)

  it('asks for capital income before the saver’s allowance, and how to get there from the amount above it', () => {
    expect(prompt('kapital', 'kapitalertraege')).toMatch(/vor Abzug des Sparer-Pauschbetrags/)
    expect(prompt('kapital', 'kapitalertraege')).toMatch(/Freistellungsauftrag/)
    expect(prompt('kapital', 'sparerPauschbetrag')).toMatch(/genutzt/)
  })

  it('takes the prepayments as one sum of income tax, Soli and church tax', () => {
    expect(prompt('interview', 'vorauszahlungen-betrag')).toMatch(/Solidaritätszuschlag/)
    expect(prompt('interview', 'vorauszahlungen-betrag')).toMatch(/Summe/)
  })
})

describe('fields an assistant can only fill right with their shape (ADR-0052 amendment 2)', () => {
  it('date fields in TT.MM.JJJJ refuse an ISO date or free text at the catalogue already, not only at the mask', () => {
    for (const [screen, field] of [['commute', 'periodFrom'], ['commute', 'periodTo'], ['commute', 'secondFrom'], ['commute', 'secondTo'], ['kind', 'childcareFrom'], ['kind', 'childcareTo']] as const) {
      expect(validateFieldValue(screen, field, '01.11.2024'), field).toEqual({ ok: true, value: '01.11.2024' })
      expect(validateFieldValue(screen, field, '2024-11-01').ok, field).toBe(false)
      expect(validateFieldValue(screen, field, 'irgendwas').ok, field).toBe(false)
    }
  })

  it('the religion says which key means none, so no one has to guess VD', () => {
    const spec = fieldsOfScreen('stammdaten').find((s) => s.field === 'religion')!
    expect(describeFieldForPrompt(spec)).toContain('VD = keine')
  })
})

describe('the child benefit an assistant enters (ADR-0052 amendment 2)', () => {
  it('says it is the claim of the year in euros, not a monthly amount', () => {
    const spec = fieldsOfScreen('kind').find((s) => s.field === 'childBenefitClaimEur')!
    expect(describeFieldForPrompt(spec)).toContain('im Jahr')
  })
})

it.each([['chLohnausweis', 'krankenkasseChf'], ['lstb', 'lohnsteuer'], ['lstb', 'solidaritaetszuschlag']])(
  'keeps grouping and hundredths distinct for %s.%s',
  (screen, field) => {
    for (const [raw, value] of [['3.593', '3593'], ['1.480,20', '1480.20'], ["1'480.20", '1480.20'], ['1480.2', '1480.2']] as const) {
      expect(validateFieldValue(screen, field, raw)).toEqual({ ok: true, value })
    }
    for (const raw of ['12,345', '5.5.100', '1,22,33', '1480.201', '1e3', '-500']) {
      expect(validateFieldValue(screen, field, raw).ok).toBe(false)
    }
  },
)
