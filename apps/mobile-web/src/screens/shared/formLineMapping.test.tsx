import { describe, expect, it } from 'vitest'
import { formLineForField, maskTargetForAcroField } from './formLineMapping'

describe('formLineForField („Glas-Erklärung“)', () => {
  it('maps commute homeOfficeDays and oneWayKm to exact Anlage N lines', () => {
    expect(formLineForField('commute', 'homeOfficeDays')).toEqual({
      form: 'Anlage N',
      line: 'Zeile 45 (Kz 335)',
      label: 'Anlage N · Zeile 45 (Homeoffice)',
    })
    expect(formLineForField('commute', 'oneWayKm').label).toBe('Anlage N · Zeilen 31–39 (Arbeitsweg)')
    expect(formLineForField('commute', 'workEquipmentEur').label).toBe('Anlage N · Zeilen 42–43 (Arbeitsmittel)')
  })

  it('uses the printed line for the year, including the CHF and EUR boxes for Kz 135', () => {
    for (const [year, line] of [[2022, 23], [2023, 24], [2024, 24], [2025, 25]] as const) {
      for (const currency of ['Chf', 'Eur']) {
        const target = maskTargetForAcroField('anlNGre.z25' + currency, year)
        expect(target.field).toBe('withholdingTaxChf')
        expect(target.label).toContain('Zeile ' + line)
        expect(target.label).toContain('Kz 135')
      }
    }
    expect(maskTargetForAcroField('anlNGre.z8Chf', 2024).label).toContain('Zeile 7')
    expect(maskTargetForAcroField('anlNGre.z9Eur', 2024).label).toContain('Zeile 8')
    expect(maskTargetForAcroField('anlNGre.z10Chf', 2025).label).toContain('Zeile 10')
    expect(maskTargetForAcroField('anlNGre.z96Arbeitgeber').field).toBe('krankentaggeldArbeitgeberChf')
    expect(maskTargetForAcroField('anlNGre.z98Arbeitgeber').field).toBe('nbuvArbeitgeberChf')
    expect(maskTargetForAcroField('anlNGre.z84Chf').field).toBe('pkArbeitnehmerChf')
  })

  it('maps interview questions to their target annex and line', () => {
    expect(formLineForField('interview', 'spenden-betrag').label).toBe('Anlage Sonderausgaben · Zeile 5')
    expect(formLineForField('interview', 'fortbildung-kosten').label).toBe('Anlage N · Kz 330 (Fortbildung)')
    expect(formLineForField('interview', 'umzug-kosten').label).toBe('Anlage N · Zeile 48 (Umzugskosten)')
    expect(formLineForField('interview', 'lohnersatz-betrag').label).toBe('Hauptvordruck ESt 1 A · Zeile 43')
    expect(formLineForField('interview', 'haushalt-handwerker-betrag').label).toBe(
      'Anlage Haushaltsnahe Aufwendungen · Zeilen 4–6',
    )
    expect(formLineForField('interview', 'gesundheit-betrag').label).toBe('Anlage Außerg. Belastungen · Zeile 13')
  })

  it('maps LStB, CH-Lohnausweis, Anlage V, Anlage Kind, Anlage KAP and Anlage R', () => {
    expect(formLineForField('lstb', 'bruttoarbeitslohn').label).toBe('Anlage N · Zeile 6 (Kz 110)')
    expect(formLineForField('lstb', 'sozialversicherung').label).toBe('Anlage Vorsorgeaufwand · Zeilen 12–28')
    expect(formLineForField('chLohnausweis', 'withholdingTaxChf').label).toBe(
      'Anlage N-Gre · Kz 135 (Quellensteuer)',
    )
    expect(formLineForField('vermietung', 'mieteinnahmen').label).toBe('Anlage V · Zeile 9 (Kaltmiete)')
    expect(formLineForField('vermietung', 'anteilA').label).toBe('Anlage V · Zeile 86 (Miteigentumsanteil)')
    expect(formLineForField('kind', 'childcareEur').label).toBe('Anlage Kind · Zeile 67 (Kinderbetreuung)')
    expect(formLineForField('kapital', 'kapitalertraege').label).toBe('Anlage KAP · Zeilen 7–51')
    expect(formLineForField('rente', 'jahresbetrag').label).toBe('Anlage R · Zeilen 4–10')
  })

  it('reverse-maps AcroForm field IDs back to the exact input mask and field', () => {
    expect(maskTargetForAcroField('anlN.kz110')).toMatchObject({ screen: 'lstb', field: 'bruttoarbeitslohn' })
    expect(maskTargetForAcroField('anlN.kz111')).toMatchObject({ screen: 'commute', field: 'oneWayKm' })
    expect(maskTargetForAcroField('anlNGre.kz169')).toMatchObject({ screen: 'chLohnausweis', field: 'withholdingTaxChf' })
    expect(maskTargetForAcroField('anlNGre.z6Chf')).toMatchObject({ screen: 'chLohnausweis', field: 'grossWageChf' })
    expect(maskTargetForAcroField('anlKind.vorname#2')).toMatchObject({ screen: 'kind', field: 'firstName' })
    expect(maskTargetForAcroField('anlV.z13Miete')).toMatchObject({ screen: 'vermietung', field: 'mieteinnahmen' })
    expect(maskTargetForAcroField('est1a.ibanInland')).toMatchObject({ screen: 'stammdaten', field: 'iban' })
    expect(maskTargetForAcroField('est1a.vornameB')).toMatchObject({ screen: 'stammdaten', person: 'B' })
  })
})

describe('maskTargetForAcroField against the real field sets', () => {
  it('knows every form prefix the printout field sets use, so no field falls through to the master data', async () => {
    const { default: felder2025 } = await import('../../../../api/src/printout/felder-2025.json')
    const prefixes = new Set(felder2025.felder.map((f: { id: string }) => f.id.split('.')[0]))
    for (const prefix of prefixes) {
      if (prefix === 'est1a') continue
      expect(maskTargetForAcroField(`${prefix}.unbekannt`).screen, prefix).not.toBe('stammdaten')
    }
  })

  it('routes the Vorsorge, Sonderausgaben, AgB, Haushalt and AV forms to their masks', () => {
    expect(maskTargetForAcroField('anlVor.kz300').screen).toBe('lstb')
    expect(maskTargetForAcroField('anlAgB.kz302').field).toBe('gesundheit-betrag')
    expect(maskTargetForAcroField('anlHha.kz214').field).toBe('haushalt-handwerker-betrag')
    expect(maskTargetForAcroField('anlAv.kz100').field).toBe('riester-eigenbeitrag')
  })
})
