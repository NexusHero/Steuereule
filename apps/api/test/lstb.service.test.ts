import { asCents, type Cents } from '@steuereule/core'
// Fast, no-DB unit tier (ADR-0004): LstbService against FakeLstbRepository +
// FakeAuditRepository. Mirrors interview.service.test.ts / beleg.service.test.ts. The full
// real-Postgres proof (ciphertext at rest, audit atomicity, cross-user isolation, the real
// derived zustand through Prisma) lives in test/acceptance/req-016-lstb-angestellte.test.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { FakeMarkingRepository } from './fakes/fake-marking.repository.js'
import { AuditService } from '../src/audit/audit.service.js'
import { ConflictError, InvalidInputError } from '../src/common/domain-error.js'
import { LstbService } from '../src/lstb/lstb.service.js'
import { lstbFieldAccess } from '../src/lstb/lstb-field-access.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeLstbRepository } from './fakes/fake-lstb.repository.js'

const USER_ID = 'user-1'
const TAX_YEAR = 2026

describe('LstbService', () => {
  let markings: FakeMarkingRepository
  let repository: FakeLstbRepository
  let auditRepository: FakeAuditRepository
  let service: LstbService

  beforeEach(() => {
    repository = new FakeLstbRepository()
    auditRepository = new FakeAuditRepository()
    markings = new FakeMarkingRepository()
    service = new LstbService(repository, new AuditService(auditRepository), markings)
  })

  describe('church tax lines (Zeilen 6 und 7, ADR-0063)', () => {
    it('are not entered until the user enters them', async () => {
      expect(await service.getChurchTax(USER_ID, 2025)).toEqual({ kirchensteuer: null, kirchensteuerEhegatte: null })
    })

    it('allows zero deductions with a blank annual Soli and names the conflicting line on a mismatch', async () => {
      const wageColumns = {
        regular: { grossCents: 2000030, wageTaxCents: 300000, soliCents: 0 },
        additional: { grossCents: 1000030, wageTaxCents: 50000, soliCents: 0 },
      }
      const record = { userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '30000', lohnsteuer: '3500', solidaritaetszuschlag: null, sozialversicherung: null }
      repository.seed(record)
      const save = () => service.setLines(USER_ID, TAX_YEAR, { wageColumns })
      await expect(save()).resolves.toMatchObject({ wageColumns })
      repository.seed({ ...record, bruttoarbeitslohn: '30001' })
      await expect(save()).resolves.toMatchObject({ wageColumns })
      for (const [wageLine, change] of [[3, { bruttoarbeitslohn: '30002' }], [4, { lohnsteuer: '3500.01' }],
        [5, { solidaritaetszuschlag: '0.01' }], [5, { solidaritaetszuschlag: 'unklar' }],
        [6, { kirchensteuer: '20' }], [7, { kirchensteuerEhegatte: '20' }]] as const) {
        repository.seed({ ...record, ...change })
        await expect(save()).rejects.toMatchObject({ details: { wageLine } })
      }
    })

    it('validates a per-column split against the year and user and preserves it when other lines change', async () => {
      const wageColumns = {
        regularClass: 4, regular: { grossCents: 4800062, wageTaxCents: 615001, soliCents: 3259 },
        additional: { grossCents: 150055, wageTaxCents: 35406, soliCents: 1102 },
      }
      const record = { userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '49501', lohnsteuer: '6504.07', solidaritaetszuschlag: '43.61', sozialversicherung: null }
      repository.seed(record)
      await expect(service.setLines('user-2', TAX_YEAR, { wageColumns })).rejects.toBeInstanceOf(InvalidInputError)
      await expect(service.setLines(USER_ID, TAX_YEAR, { wageColumns: { ...wageColumns, regularClass: 6 } })).rejects.toBeInstanceOf(InvalidInputError)
      await expect(service.setLines(USER_ID, TAX_YEAR, { wageColumns, solidaritaetszuschlag: asCents(1200) })).rejects.toBeInstanceOf(InvalidInputError)
      await service.setLines(USER_ID, TAX_YEAR, { wageColumns })
      await service.setLines(USER_ID, TAX_YEAR, { rvArbeitnehmer: asCents(150000) })
      expect((await service.getLines(USER_ID, TAX_YEAR)).wageColumns).toEqual(wageColumns)
      await service.setLines(USER_ID, TAX_YEAR, { wageColumns: null })
      expect((await service.getLines(USER_ID, TAX_YEAR)).wageColumns).toBeUndefined()
    })

    it('stores whole euros next to the three required fields, without touching them', async () => {
      await service.setField(USER_ID, 2025, 'lohnsteuer', { kind: 'erfasst', value: asCents(610000) })
      expect(await service.setChurchTax(USER_ID, 2025, { kirchensteuer: asCents(54000), kirchensteuerEhegatte: null })).toEqual({ kirchensteuer: asCents(54000), kirchensteuerEhegatte: null })
      expect(await service.getChurchTax(USER_ID, 2025)).toEqual({ kirchensteuer: asCents(54000), kirchensteuerEhegatte: null })
      expect((await service.getState(USER_ID, 2025)).lohnsteuer).toEqual({ kind: 'erfasst', value: asCents(610000) })
    })

    it('rejects negatives and fractions of a cent', async () => {
      await service.setChurchTax(USER_ID, 2025, { kirchensteuer: asCents(1050), kirchensteuerEhegatte: asCents(1) })
      expect(await service.getChurchTax(USER_ID, 2025)).toEqual({ kirchensteuer: asCents(1050), kirchensteuerEhegatte: asCents(1) })
      await expect(service.setChurchTax(USER_ID, 2025, { kirchensteuer: asCents(-100), kirchensteuerEhegatte: null })).rejects.toThrow(/euros and cents/)
      await expect(service.setChurchTax(USER_ID, 2025, { kirchensteuer: 1050.1 as Cents, kirchensteuerEhegatte: null })).rejects.toThrow(/euros and cents/)
    })
  })

  describe('employer on the certificate (ADR-0099 §8)', () => {
    it('is not entered until the user enters it, and is stored trimmed without touching the rest', async () => {
      expect(await service.getEmployer(USER_ID, 2024)).toEqual({ arbeitgeber: null })
      await service.setField(USER_ID, 2024, 'lohnsteuer', { kind: 'erfasst', value: asCents(610000) })
      expect(await service.setEmployer(USER_ID, 2024, { arbeitgeber: '  Muster GmbH ' })).toEqual({ arbeitgeber: 'Muster GmbH' })
      expect(await service.getEmployer(USER_ID, 2024)).toEqual({ arbeitgeber: 'Muster GmbH' })
      expect((await service.getState(USER_ID, 2024)).lohnsteuer).toEqual({ kind: 'erfasst', value: asCents(610000) })
    })

    it('clears with null or an empty name', async () => {
      await service.setEmployer(USER_ID, 2024, { arbeitgeber: 'Muster GmbH' })
      expect(await service.setEmployer(USER_ID, 2024, { arbeitgeber: '   ' })).toEqual({ arbeitgeber: null })
      expect(await service.setEmployer(USER_ID, 2024, { arbeitgeber: null })).toEqual({ arbeitgeber: null })
    })
  })

  describe('tax-free employer subsidies (Zeile 24, ADR-0090)', () => {
    it('retains the printed cents on every insurance line, including an independently updated 24c', async () => {
      await service.setSubsidies(USER_ID, 2025, { zuschussKv: asCents(25513) })
      await service.setLines(USER_ID, 2025, {
        rvArbeitnehmer: asCents(162515), kvArbeitnehmer: asCents(130021), pvArbeitnehmer: asCents(40031), avArbeitnehmer: asCents(20078),
        rvArbeitgeber: asCents(165005), zuschussPv: asCents(3027),
      })
      expect(await service.getLines(USER_ID, 2025)).toMatchObject({
        rvArbeitgeber: asCents(165005), sozialversicherung: asCents(352645), zuschussKv: asCents(25513), zuschuesseKvPv: asCents(28540),
      })
      await service.setLines(USER_ID, 2025, { zuschussPv: asCents(2023) })
      expect(await service.getSubsidies(USER_ID, 2025)).toEqual({ zuschuesseKvPv: asCents(27536) })
      expect((await service.existingValues(USER_ID, 2025)).existing.sozialversicherung).toBe(352645)
      await expect(service.setLines(USER_ID, 2025, { kvArbeitnehmer: 0.1 as Cents })).rejects.toThrow()
    })

    it('are not entered until the user enters them, and store whole euros without touching the rest', async () => {
      expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: null })
      await service.setField(USER_ID, 2024, 'sozialversicherung', { kind: 'erfasst', value: asCents(1814600) })
      expect(await service.setSubsidies(USER_ID, 2024, { zuschuesseKvPv: asCents(507200) })).toEqual({ zuschuesseKvPv: asCents(507200) })
      expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(507200) })
      expect((await service.getState(USER_ID, 2024)).sozialversicherung).toEqual({ kind: 'erfasst', value: asCents(1814600) })
    })

    it('adds Zeile 24c to the health part (24a or 24b), so nobody sums Zeile 24 by hand', async () => {
      await service.setLines(USER_ID, 2024, { zuschussPv: asCents(31000) })
      expect(await service.setSubsidies(USER_ID, 2024, { zuschussKv: asCents(476200) })).toEqual({ zuschuesseKvPv: asCents(507200) })
      expect(await service.setSubsidies(USER_ID, 2024, { zuschussKv: null })).toEqual({ zuschuesseKvPv: null })
    })

    it('keeps the health part when Zeile 24c changes afterwards', async () => {
      await service.setLines(USER_ID, 2024, { zuschussPv: asCents(31000) })
      await service.setSubsidies(USER_ID, 2024, { zuschussKv: asCents(476200) })
      await service.setLines(USER_ID, 2024, { zuschussPv: asCents(40000) })
      expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(516200) })
      expect((await service.getLines(USER_ID, 2024)).zuschussKv).toBe(476200)
    })

    it('adds Zeile 24c that comes after the health part', async () => {
      await service.setSubsidies(USER_ID, 2024, { zuschussKv: asCents(476200) })
      await service.setLines(USER_ID, 2024, { zuschussPv: asCents(31000) })
      expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(507200) })
    })

    // The owl's drafts of a read certificate (real case grenzgaenger-paar 2024): the whole Zeile 24 (24a + 24c)
    // and Zeile 24c arrive as two writes, in either order. 24c is in the whole line once, not twice.
    describe('a certificate’s whole Zeile 24 through the confirmation path', () => {
      const access = () => lstbFieldAccess(repository)

      it('counts 24c once when the whole line comes before 24c', async () => {
        await access().write(USER_ID, 2024, null, 'zuschuesseKvPv', '5072')
        await access().write(USER_ID, 2024, null, 'zuschussPv', '880')
        expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(507200) })
        expect((await service.getLines(USER_ID, 2024)).zuschussKv).toBe(419200)
      })

      it('counts 24c once when 24c comes before the whole line', async () => {
        await access().write(USER_ID, 2024, null, 'zuschussPv', '880')
        await access().write(USER_ID, 2024, null, 'zuschuesseKvPv', '5072')
        expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(507200) })
      })

      it('moves the whole line by the change of a 24c it already held', async () => {
        await access().write(USER_ID, 2024, null, 'zuschussPv', '880')
        await access().write(USER_ID, 2024, null, 'zuschuesseKvPv', '5072')
        await access().write(USER_ID, 2024, null, 'zuschussPv', '900')
        expect(await service.getSubsidies(USER_ID, 2024)).toEqual({ zuschuesseKvPv: asCents(509200) })
      })
    })

    it('a health part of 0 answers Zeile 24 without a care part', async () => {
      expect(await service.setSubsidies(USER_ID, 2024, { zuschussKv: asCents(0) })).toEqual({ zuschuesseKvPv: asCents(0) })
      expect(await service.setSubsidies(USER_ID, 2024, { zuschussKv: asCents(-100) }).catch((e: Error) => e.message)).toMatch(/euros and cents/)
    })

    it('rejects negatives and fractions of a cent', async () => {
      await expect(service.setSubsidies(USER_ID, 2024, { zuschuesseKvPv: asCents(-100) })).rejects.toThrow(/euros and cents/)
      await expect(service.setSubsidies(USER_ID, 2024, { zuschuesseKvPv: 150.1 as Cents })).rejects.toThrow(/euros and cents/)
    })
  })

  describe('getState — the honest empty mask', () => {
    it('a fresh tax year returns every field offen, unvollstaendig, no READ audit entry', async () => {
      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state.bruttoarbeitslohn).toEqual({ kind: 'offen' })
      expect(state.lohnsteuer).toEqual({ kind: 'offen' })
      expect(state.sozialversicherung).toEqual({ kind: 'offen' })
      expect(state.state).toEqual({
        kind: 'unvollstaendig',
        open: ['bruttoarbeitslohn', 'lohnsteuer', 'sozialversicherung'],
        unclear: [],
      })
      expect(auditRepository.all()).toEqual([])
    })

    it('re-entry reflects stored facts and appends a READ audit entry', async () => {
      repository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '50000', lohnsteuer: '9000', sozialversicherung: '10000' })

      const state = await service.getState(USER_ID, TAX_YEAR)

      expect(state.bruttoarbeitslohn).toEqual({ kind: 'erfasst', value: asCents(5000000) })
      expect(state.state).toEqual({ kind: 'vollstaendig', bruttoarbeitslohn: asCents(5000000), lohnsteuer: asCents(900000), sozialversicherung: asCents(1000000) })
      expect(auditRepository.all()).toMatchObject([{ userId: USER_ID, action: 'READ', resource: 'lstb' }])
    })

    it('is scoped strictly to userId and steuerjahr', async () => {
      repository.seed({ userId: 'someone-else', taxYear: TAX_YEAR, bruttoarbeitslohn: '1', lohnsteuer: null, sozialversicherung: null })

      const state = await service.getState(USER_ID, TAX_YEAR)
      expect(state.bruttoarbeitslohn).toEqual({ kind: 'offen' })
    })
  })

  describe('setFeld — the guided mask, field by field', () => {
    it('setting one field persists it and leaves the rest offen', async () => {
      const state = await service.setField(USER_ID, TAX_YEAR, 'bruttoarbeitslohn', { kind: 'erfasst', value: asCents(5000000) })

      expect(state.bruttoarbeitslohn).toEqual({ kind: 'erfasst', value: asCents(5000000) })
      expect(state.lohnsteuer).toEqual({ kind: 'offen' })
      expect(state.state).toEqual({
        kind: 'unvollstaendig',
        open: ['lohnsteuer', 'sozialversicherung'],
        unclear: [],
      })
    })

    it('an unreadable field is reported under unklar, never guessed (ADR-036)', async () => {
      const state = await service.setField(USER_ID, TAX_YEAR, 'lohnsteuer', { kind: 'unklar' })

      expect(state.lohnsteuer).toEqual({ kind: 'unklar' })
      expect(state.state).toEqual({
        kind: 'unvollstaendig',
        open: ['bruttoarbeitslohn', 'sozialversicherung'],
        unclear: ['lohnsteuer'],
      })
    })

    it('a complete, consistent mask reaches vollstaendig with all three values', async () => {
      await service.setField(USER_ID, TAX_YEAR, 'bruttoarbeitslohn', { kind: 'erfasst', value: asCents(5000000) })
      await service.setField(USER_ID, TAX_YEAR, 'lohnsteuer', { kind: 'erfasst', value: asCents(900000) })
      const state = await service.setField(USER_ID, TAX_YEAR, 'sozialversicherung', { kind: 'erfasst', value: asCents(1000000) })

      expect(state.state).toEqual({ kind: 'vollstaendig', bruttoarbeitslohn: asCents(5000000), lohnsteuer: asCents(900000), sozialversicherung: asCents(1000000) })
    })

    it('a figure exceeding the Bruttoarbeitslohn reports a widerspruch, never a silent fix (ADR-008)', async () => {
      await service.setField(USER_ID, TAX_YEAR, 'bruttoarbeitslohn', { kind: 'erfasst', value: asCents(1000000) })
      await service.setField(USER_ID, TAX_YEAR, 'lohnsteuer', { kind: 'erfasst', value: asCents(2000000) })
      const state = await service.setField(USER_ID, TAX_YEAR, 'sozialversicherung', { kind: 'erfasst', value: asCents(0) })

      expect(state.state).toEqual({
        kind: 'widerspruch',
        conflicts: [{ kind: 'lohnsteuer-uebersteigt-brutto', lohnsteuer: asCents(2000000), bruttoarbeitslohn: asCents(1000000) }],
      })
    })

    it('retains the cents from two sources when rereading the annual certificate', async () => {
      await service.setField(USER_ID, TAX_YEAR, 'lohnsteuer', { kind: 'erfasst', value: asCents(320011) })
      await service.applyScannedValues(USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(4200000), lohnsteuer: asCents(515026), sozialversicherung: asCents(520000) }, {
        receiptId: 'beleg-2', overwriteExisting: false, addToExisting: true,
      })
      expect((await service.existingValues(USER_ID, TAX_YEAR)).existing.lohnsteuer).toBe(835037)
      await expect(service.setField(USER_ID, TAX_YEAR, 'lohnsteuer', { kind: 'erfasst', value: 133.3 as Cents })).rejects.toThrow()
    })

    it('rejects an erfasst field without a valid amount (400)', async () => {
      await expect(service.setField(USER_ID, TAX_YEAR, 'bruttoarbeitslohn', { kind: 'erfasst' })).rejects.toThrow(
        /requires a non-negative amount/,
      )
      await expect(service.setField(USER_ID, TAX_YEAR, 'bruttoarbeitslohn', { kind: 'erfasst', value: asCents(-500) })).rejects.toThrow(
        /requires a non-negative amount/,
      )
    })
  })


  describe('applyScannedValues — confirmed scan values with Beleg provenance (#444)', () => {
    const scanned = { bruttoarbeitslohn: asCents(5432000), lohnsteuer: asCents(984000), sozialversicherung: asCents(1091200) }

    it('writes all 3 fields and stores { kind: "beleg", receiptId } provenance markings', async () => {
      const result = await service.applyScannedValues(USER_ID, TAX_YEAR, scanned, {
        receiptId: 'beleg-1',
        overwriteExisting: false,
      })

      expect(result.state).toEqual({ kind: 'vollstaendig', ...scanned })
      const savedMarkings = markings.all()
      expect(savedMarkings).toHaveLength(3)
      for (const m of savedMarkings) {
        expect(m.provenance).toEqual({ kind: 'beleg', receiptId: 'beleg-1' })
        expect(m.confirmed).toBe(true)
      }
    })

    it('throws ConflictError (409) when LStB values already exist unless overwriteExisting is true (ADR-0008)', async () => {
      repository.seed({
        userId: USER_ID,
        taxYear: TAX_YEAR,
        bruttoarbeitslohn: '40000',
        lohnsteuer: '6000',
        sozialversicherung: '8000',
      })
      expect(await service.existingValues(USER_ID, TAX_YEAR)).toEqual({
        hasExisting: true,
        existing: { bruttoarbeitslohn: asCents(4000000), lohnsteuer: asCents(600000), sozialversicherung: asCents(800000) },
      })

      await expect(
        service.applyScannedValues(USER_ID, TAX_YEAR, scanned, { receiptId: null, overwriteExisting: false }),
      ).rejects.toBeInstanceOf(ConflictError)

      const overwritten = await service.applyScannedValues(USER_ID, TAX_YEAR, scanned, {
        receiptId: null,
        overwriteExisting: true,
      })
      expect(overwritten.bruttoarbeitslohn).toEqual({ kind: 'erfasst', value: asCents(5432000) })
    })

    it('adds a second certificate of the same year to the first, when the user asks for it', async () => {
      repository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '40000', lohnsteuer: '6000', sozialversicherung: '8000' })
      const added = await service.applyScannedValues(USER_ID, TAX_YEAR, scanned, { receiptId: 'beleg-2', overwriteExisting: false, addToExisting: true })
      expect(added.state).toEqual({ kind: 'vollstaendig', bruttoarbeitslohn: asCents(9432000), lohnsteuer: asCents(1584000), sozialversicherung: asCents(1891200) })
      // A sum of two certificates is no longer one receipt's figure: the user's own, confirmed.
      for (const m of markings.all()) expect(m.provenance).toEqual({ kind: 'nutzer' })
    })

    it('adds a further certificate whose social insurance is unreadable: wage and tax add up, the SV sum stands (ADR-0083)', async () => {
      repository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '40000', lohnsteuer: '6000', sozialversicherung: '8000' })
      const added = await service.applyScannedValues(USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(90000), lohnsteuer: asCents(30000), sozialversicherung: null }, { receiptId: 'beleg-3', overwriteExisting: false, addToExisting: true })
      expect(added.state).toEqual({ kind: 'vollstaendig', bruttoarbeitslohn: asCents(4090000), lohnsteuer: asCents(630000), sozialversicherung: asCents(800000) })
      expect(markings.all().map((m) => m.key).sort()).toEqual(['lstb.bruttoarbeitslohn', 'lstb.lohnsteuer'])
    })

    it('takes a single certificate without readable social insurance and leaves that field open', async () => {
      const taken = await service.applyScannedValues(USER_ID, TAX_YEAR, { bruttoarbeitslohn: asCents(90000), lohnsteuer: asCents(30000), sozialversicherung: null }, { receiptId: null, overwriteExisting: false })
      expect(taken.state).toMatchObject({ kind: 'unvollstaendig' })
      expect(await service.existingValues(USER_ID, TAX_YEAR)).toMatchObject({ existing: { bruttoarbeitslohn: asCents(90000), lohnsteuer: asCents(30000), sozialversicherung: null } })
    })

    it('refuses to add the same certificate twice', async () => {
      repository.seed({ userId: USER_ID, taxYear: TAX_YEAR, bruttoarbeitslohn: '54320', lohnsteuer: '9840', sozialversicherung: '10912' })
      await expect(
        service.applyScannedValues(USER_ID, TAX_YEAR, scanned, { receiptId: null, overwriteExisting: false, addToExisting: true }),
      ).rejects.toMatchObject({ code: 'LSTB_SAME_CERTIFICATE' })
      expect(await service.existingValues(USER_ID, TAX_YEAR)).toMatchObject({ existing: { bruttoarbeitslohn: asCents(5432000) } })
    })

    it('rejects implausible values (LSt or SV > Brutto) cleanly before touching persistence', async () => {
      await expect(
        service.applyScannedValues(
          USER_ID,
          TAX_YEAR,
          { bruttoarbeitslohn: asCents(1000000), lohnsteuer: asCents(1200000), sozialversicherung: asCents(200000) },
          { receiptId: null, overwriteExisting: false },
        ),
      ).rejects.toBeInstanceOf(InvalidInputError)

      expect(await repository.findForUserAndYear(USER_ID, TAX_YEAR)).toBeNull()
    })
  })
})
