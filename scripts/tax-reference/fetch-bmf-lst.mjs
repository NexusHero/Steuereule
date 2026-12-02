#!/usr/bin/env node
// Reference values for the wage tax (#651): asks the BMF Lohnsteuerrechner
// (https://www.bmf-steuerrechner.de/bl/bl<year>/eingabeformbl<year>.xhtml) for the monthly Lohnsteuer, Soli and
// Kirchensteuer per tax class, and the BMF Faktorverfahren calculator
// (https://www.bmf-steuerrechner.de/fb/fb<year>/eingabeformfb<year>.xhtml) for the § 39f factor of a couple, and writes
// them as bmf-lohnsteuer.<year>.json with source and retrieval date. Run once a year or after a new PAP; CI never calls
// the BMF (the fixture is committed and wage-tax-reference.test.ts compares the generated PAP against it).
//
//   node scripts/tax-reference/fetch-bmf-lst.mjs 2025 2026
//
// Polite by design: one request at a time, a pause between them. The public calculators are used, not the external
// programming interface, which asks to accept terms of use first.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { fetchAllowed, writeFileAtomic } from '../lib/download.mjs'
import { htmlText } from '../lib/html-text.mjs'

const HOSTS = ['www.bmf-steuerrechner.de']
const UA = 'steuereule-reference-check/1.0'
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/tarif/src/__fixtures__')
const PAUSE_MS = 1200

// Monthly gross wages from a mini job to above both contribution ceilings, per class; class IV also with a factor.
const GROSS = [500, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7500, 9000, 12000, 20000]
const CLASSES = ['1', '2', '3', '4', '5', '6']
const FACTORS = ['0,936', '0,850', '0,999']
// One input changed against the default case, each at a few wages: the inputs the public API passes to the PAP.
const VARIANTS = [
  { label: 'church tax Bavaria (8 %)', set: { in_kirchensteuer: 'BAYERN' }, kirchensteuersatz: 0.08 },
  { label: 'church tax North Rhine-Westphalia (9 %)', set: { in_kirchensteuer: 'NRW' }, kirchensteuersatz: 0.09 },
  { label: 'one child allowance', set: { in_kinderfrei: '1.0' }, kinderfreibetraege: 1 },
  { label: 'one and a half child allowances', set: { in_kinderfrei: '1.5' }, kinderfreibetraege: 1.5 },
  { label: 'care insurance surcharge for the childless', set: { in_pv: '1' }, pflege: { kinderlosenzuschlag: true } },
  { label: 'care insurance, Saxony', set: { in_pv: '2' }, pflege: { sachsen: true } },
  { label: 'care insurance discount, three children', set: { in_pva: '2' }, pflege: { abschlagKinder: 2 } },
  { label: 'additional health contribution 1,70 %', set: { in_zusatzBeiKv: '1,70' }, zusatzbeitrag: 1.7 },
]
const VARIANT_GROSS = [2500, 5000, 9000]
const VARIANT_CLASSES = ['1', '3', '4', '5']
// Couples for the factor: the ticket's 60.000 / 25.000 €, equal wages, one partner far ahead, both high.
const COUPLES = [
  [60000, 25000],
  [40000, 40000],
  [80000, 10000],
  [30000, 20000],
  [100000, 50000],
  [52000, 48000],
  [150000, 30000],
]

const euro = (s) => Number(s.replace(/\./g, '').replace(',', '.'))
const comma = (n) => n.toFixed(2).replace('.', ',')

function cookieJar() {
  const jar = new Map()
  return {
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
    store: (res) => {
      for (const line of res.headers.getSetCookie?.() ?? []) {
        const [pair] = line.split(';')
        const [k, ...v] = pair.split('=')
        jar.set(k.trim(), v.join('='))
      }
    },
  }
}

async function ajax(form, jar, viewState, fields, source, event, execute) {
  const body = new URLSearchParams({
    ...fields,
    'javax.faces.ViewState': viewState,
    'javax.faces.source': source,
    'javax.faces.partial.event': event,
    'javax.faces.partial.execute': execute,
    'javax.faces.partial.render': `${execute} bmf_infobox`,
    'javax.faces.behavior.event': event === 'click' ? 'action' : event,
    'javax.faces.partial.ajax': 'true',
  })
  const res = await fetchAllowed(form, {
    hosts: HOSTS,
    init: {
      method: 'POST',
      headers: { cookie: jar.header(), 'faces-request': 'partial/ajax', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
      body,
    },
  })
  jar.store(res)
  return res.text()
}

/**
 * Submits a form, again after a pause when the connection itself failed (the BMF server drops one now and then in a
 * run of a few hundred requests). An answer that cannot be read is never retried: it throws at once.
 */
async function submit(form, formId, fields, options) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await submitOnce(form, formId, fields, options)
    } catch (error) {
      if (!(error instanceof TypeError) || attempt === 3) throw error
      console.log(`[tax-reference] connection failed (${String(error.message)}), attempt ${attempt} of 3; pausing`)
      await sleep(15_000)
    }
  }
}

/** Submits a form of the calculator once and returns the text of its result page. */
async function submitOnce(form, formId, fields, { before } = {}) {
  const jar = cookieJar()
  const page = await fetchAllowed(form, { hosts: HOSTS, init: { headers: { 'user-agent': UA } } })
  jar.store(page)
  let viewState = /name="javax\.faces\.ViewState"[^>]*value="([^"]*)"/.exec(await page.text())?.[1]
  if (!viewState) throw new Error(`no ViewState on ${form}`)
  if (before) {
    // Choosing "4 mit Faktor" first reveals the factor field; the server keeps that state in the view.
    const answer = await ajax(form, jar, viewState, fields, before, 'change', before)
    viewState = /ViewState[^>]*><!\[CDATA\[([^\]]*)/.exec(answer)?.[1] ?? viewState
  }
  const answer = await ajax(form, jar, viewState, fields, `${formId}:${formId === 'bl_form' ? 'income_bl' : 'income_fb'}`, 'click', formId)
  const redirect = /redirect url="([^"]+)"/.exec(answer)?.[1]
  if (!redirect) throw new Error(`no result page from ${form}`)
  // The answer names the result page: followed only on the calculator's own host, which gets the cookies.
  const result = await fetchAllowed(new URL(redirect.replace(/&amp;/g, '&'), form), { hosts: HOSTS, init: { headers: { cookie: jar.header(), 'user-agent': UA } } })
  return htmlText(await result.text(), { tagSeparator: ' ' }).replace(/&nbsp;|​/g, ' ').replace(/\s+/g, ' ')
}

const DEFAULTS = {
  in_geburtsjahr: '1980',
  in_kinderfrei: '0.0',
  in_kirchensteuer: 'WAHL',
  in_lohnart: '2',
  in_verbezug: '0,00',
  in_rentenvers: '0',
  in_alv: '0',
  in_kv: '0',
  in_pv: '0',
  in_pva: '0',
  in_moBeiPPV: '0,00',
  in_pkpvagz: '0,00',
  in_betragLohnAb: '0,00',
  in_betragLohnZu: '0,00',
}

async function wageTax(year, defaultAdditionalRate, { steuerklasse, faktor, gross, set = {} }) {
  const form = `https://www.bmf-steuerrechner.de/bl/bl${year}/eingabeformbl${year}.xhtml`
  const values = { ...DEFAULTS, in_zusatzBeiKv: defaultAdditionalRate, ...set, in_steuerklasse: faktor ? '7' : steuerklasse, in_bruttolohn: comma(gross) }
  if (faktor) values.in_faktor = faktor
  const fields = { bl_form: 'bl_form', ...Object.fromEntries(Object.entries(values).map(([k, v]) => [`bl_form:${k}`, v])) }
  const text = await submit(form, 'bl_form', fields, { before: faktor ? 'bl_form:in_steuerklasse' : undefined })
  const shownYear = /Ergebnis der Berechnung der Lohnsteuer für (\d{4})/.exec(text)?.[1]
  const shownGross = /Monatsbruttolohn: ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const shownClass = /Steuerklasse: (\d( mit Faktor Faktor: \d,\d{3})?)/.exec(text)?.[1]
  const lst = /Die Lohnsteuer beträgt: ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const soli = /Der Solidaritätszuschlag beträgt: ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const kist = /Die Kirchensteuer beträgt: ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const expectedClass = faktor ? `4 mit Faktor Faktor: ${faktor}` : steuerklasse
  if (!lst || !soli || !kist || Number(shownYear) !== year || euro(shownGross ?? '0') !== gross || shownClass !== expectedClass) {
    throw new Error(`could not read the BMF result for ${year}, class ${expectedClass}, ${gross} € (year ${shownYear}, gross ${shownGross}, class ${shownClass})`)
  }
  return { lohnsteuer: euro(lst), soli: euro(soli), kirchensteuer: euro(kist) }
}

async function factor(year, defaultAdditionalRate, [a, b]) {
  const form = `https://www.bmf-steuerrechner.de/fb/fb${year}/eingabeformfb${year}.xhtml`
  const fields = { fb_form: 'fb_form' }
  for (const [side, gross] of [['em', a], ['ef', b]]) {
    Object.assign(fields, {
      [`fb_form:in_beschaeftverhaeltnis_${side}`]: '1',
      [`fb_form:in_bruttolohn_${side}`]: comma(gross),
      [`fb_form:in_rentenvers_${side}`]: '0',
      [`fb_form:in_alv_${side}`]: '0',
      [`fb_form:in_kv_${side}`]: '0',
      [`fb_form:in_zusatzBeiKv_${side}`]: defaultAdditionalRate,
      [`fb_form:in_pv_${side}`]: '0',
      [`fb_form:in_pva_${side}`]: '0',
      [`fb_form:in_moBeiPPV_${side}`]: '0,00',
      [`fb_form:in_pkpvagz_${side}`]: '0,00',
    })
  }
  const text = await submit(form, 'fb_form', fields)
  const money = (re) => {
    const m = re.exec(text)
    if (!m) throw new Error(`could not read ${re} from the BMF factor result for ${year} ${a}/${b}`)
    return m.slice(1).map((s) => (s.startsWith('-') ? -euro(s.slice(1)) : euro(s)))
  }
  const row = (label) => money(new RegExp(`${label} (-?[\\d.]+,\\d\\d) Euro (-?[\\d.]+,\\d\\d) Euro (-?[\\d.]+,\\d\\d) Euro (-?[\\d.]+,\\d\\d) Euro`))
  const shownYear = /Ergebnis der Faktorberechnung für (\d{4})/.exec(text)?.[1]
  const shown = [...text.matchAll(/Jahresbruttolohn: ([\d.]+,\d\d) Euro/g)].map((m) => euro(m[1]))
  if (Number(shownYear) !== year || shown[0] !== a || shown[1] !== b) throw new Error(`the BMF factor result is not for ${year} ${a}/${b}`)
  const [y] = money(/voraussichtliche Einkommensteuer beider Ehegatten \/ Lebenspartner: ([\d.]+,\d\d) Euro/)
  const [x] = money(/\(bei Steuerklasse IV \/ IV, ohne Faktor\): ([\d.]+,\d\d) Euro/)
  // The calculator shows the quotient also where it is not below 1 (1,000 for equal wages); the Finanzamt forms a
  // factor only below 1 (§ 39f Abs. 1 Satz 1 EStG), which the test applies.
  const f = /folgende Faktor errechnet: (\d,\d{3})/.exec(text)?.[1]
  if (!f) throw new Error(`no factor in the BMF result for ${year} ${a}/${b}`)
  const toRow = ([first, second, sum, difference]) => ({ first, second, sum, difference })
  return {
    grossA: a,
    grossB: b,
    y,
    x,
    factorShown: Number(f.replace(',', '.')),
    annualWageTax: {
      'III/V': toRow(row('III / V')),
      'V/III': toRow(row('V / III')),
      'IV/IV': toRow(row('IV / IV \\(ohne Faktor\\)')),
      'IV/IV factor': toRow(row('IV / IV \\(inkl\\. Faktor\\)')),
    },
  }
}

/**
 * The Zusatzbeitragssatz every case is asked with: the average of the year the BMG announced (§ 242a SGB V; 2,5 % for
 * 2025, 2,9 % for 2026), which is the app's default too. The calculator's own form defaults to 0,00 %.
 */
const AVERAGE_ADDITIONAL_RATE = { 2025: '2,50', 2026: '2,90' }

const years = process.argv.slice(2).map(Number)
if (years.length === 0) {
  console.error('usage: node scripts/tax-reference/fetch-bmf-lst.mjs <year> [...]')
  process.exit(1)
}
for (const year of years) {
  const rate = AVERAGE_ADDITIONAL_RATE[year]
  if (!rate) throw new Error(`no average additional contribution for ${year}`)
  const base = { zusatzbeitrag: Number(rate.replace(',', '.')), kirchensteuersatz: 0, kinderfreibetraege: 0, pflege: {} }
  const cases = []
  const ask = async (spec, inputs) => {
    cases.push({ ...base, ...inputs, steuerklasse: Number(spec.steuerklasse), ...(spec.faktor ? { faktor: Number(spec.faktor.replace(',', '.')) } : {}), monatsbrutto: spec.gross, ...(await wageTax(year, rate, spec)) })
    if (cases.length % 25 === 0) console.log(`[tax-reference] wage tax ${year}: ${cases.length} cases so far`)
    await sleep(PAUSE_MS)
  }
  for (const steuerklasse of CLASSES) for (const gross of GROSS) await ask({ steuerklasse, gross }, {})
  for (const faktor of FACTORS) for (const gross of GROSS) await ask({ steuerklasse: '4', faktor, gross }, {})
  for (const variant of VARIANTS) {
    const { label, set, ...inputs } = variant
    for (const steuerklasse of VARIANT_CLASSES) for (const gross of VARIANT_GROSS) await ask({ steuerklasse, gross, set }, { variant: label, ...inputs })
  }
  const couples = []
  for (const couple of COUPLES) {
    couples.push(await factor(year, rate, couple))
    await sleep(PAUSE_MS)
  }
  const fixture = {
    source: 'BMF Lohnsteuerrechner (Berechnung der Lohnsteuer) and Faktorverfahren calculator',
    urls: [`https://www.bmf-steuerrechner.de/bl/bl${year}/eingabeformbl${year}.xhtml`, `https://www.bmf-steuerrechner.de/fb/fb${year}/eingabeformfb${year}.xhtml`],
    retrieved: new Date().toISOString().slice(0, 10),
    year,
    assumptions:
      'Monthly wage (Lohnzahlungszeitraum Monat), born 1980, statutory pension, unemployment, health and care insurance, no Versorgungsbezüge, no Freibetrag; the couples: both fully insured, annual gross wages',
    cases,
    couples,
  }
  writeFileAtomic(path.join(OUT_DIR, `bmf-lohnsteuer.${year}.json`), `${JSON.stringify(fixture, null, 2)}\n`)
  console.log(`[tax-reference] wage tax ${year}: ${cases.length} cases, ${couples.length} couples`)
}
