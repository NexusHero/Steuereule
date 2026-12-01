#!/usr/bin/env node
// Reference values for the income tax (#450 6A): asks the BMF "Berechnung der Einkommensteuer" form
// (https://www.bmf-steuerrechner.de/ekst/eingabeformekst.xhtml) for the tarifliche Einkommensteuer
// and the Solidaritätszuschlag at chosen zvE values and writes them as a fixture with source and
// retrieval date. Run once a year or after a tariff change; CI never calls the BMF (the fixture is
// committed and the tests compare the core formula against it).
//
//   node scripts/tax-reference/fetch-bmf-ekst.mjs 2022 2023 2024 2025 2026
//
// With --points, it asks for the zvE values in POINTS instead and writes bmf-points.<year>.json in the
// same format: the tariff values that sourced test expectations (special tariffs, Günstigerprüfung,
// church tax, splitting) are built from by hand, so no expected value is computed with the core.
//
//   node scripts/tax-reference/fetch-bmf-ekst.mjs --points 2025
//
// Polite by design: one request at a time, a pause between them.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { fetchAllowed, writeFileAtomic } from '../lib/download.mjs'
import { htmlText } from '../lib/html-text.mjs'

const FORM = 'https://www.bmf-steuerrechner.de/ekst/eingabeformekst.xhtml'
// Only the BMF calculator is asked, also where its answer names the page of the result.
const HOSTS = ['www.bmf-steuerrechner.de']
const UA = 'steuereule-reference-check/1.0'
const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/core/src/math/__fixtures__')

// Zone boundaries (from § 32a EStG of the year) and ±1 € around them, plus typical incomes,
// the Soli exemption/relief zone and zone 5 (#450 6A).
const BOUNDARIES = {
  2022: [10347, 14926, 58596, 277825],
  2023: [10908, 15999, 62809, 277825],
  2024: [11784, 17005, 66760, 277825],
  2025: [12096, 17443, 68480, 277825],
  2026: [12348, 17799, 69878, 277825],
}
const TYPICAL = [20000, 30000, 40000, 50000, 60000, 80000, 100000, 300000]
const SOLI_ZONE = [70000, 75000, 90000, 110000]

// --points: the zvE values the sourced tests in packages/core cite (single = Grundtarif, joint = Splittingtarif).
// Add a value here and rerun when a test needs a new one; never compute it with the core.
const POINTS = {
  2025: {
    single: [20000, 25000, 30000, 40000, 43030, 50000, 58000, 69000, 77000, 80000, 99000, 150000, 250000, 300000],
    joint: [9498, 19270, 28698, 37000, 38470, 40000, 50000, 100000, 101000, 132868, 150440, 152068],
  },
}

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

const euro = (s) => Number(s.replace(/\./g, '').replace(',', '.'))

async function query(year, zvE, splitting) {
  const jar = cookieJar()
  const page = await fetchAllowed(FORM, { hosts: HOSTS, init: { headers: { 'user-agent': UA } } })
  jar.store(page)
  const html = await page.text()
  const viewState = /name="javax\.faces\.ViewState"[^>]*value="([^"]*)"/.exec(html)?.[1]
  if (!viewState) throw new Error('no ViewState on the BMF form')
  const body = new URLSearchParams({
    bmf_form_ekst: 'bmf_form_ekst',
    'bmf_form_ekst:ekst_bj': String(year),
    'bmf_form_ekst:ekst_zve': String(zvE),
    'bmf_form_ekst:ekst_pv': splitting ? 'true' : 'false',
    'javax.faces.ViewState': viewState,
    'javax.faces.source': 'bmf_form_ekst:income_ekst',
    'javax.faces.partial.event': 'click',
    'javax.faces.partial.execute': 'bmf_form_ekst',
    'javax.faces.partial.render': 'bmf_form_ekst bmf_infobox',
    'javax.faces.behavior.event': 'action',
    'javax.faces.partial.ajax': 'true',
  })
  const post = await fetchAllowed(FORM, {
    hosts: HOSTS,
    init: {
      method: 'POST',
      headers: { cookie: jar.header(), 'faces-request': 'partial/ajax', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
      body,
    },
  })
  jar.store(post)
  const redirect = /redirect url="([^"]+)"/.exec(await post.text())?.[1]
  if (!redirect) throw new Error(`no result for ${year}/${zvE}`)
  // The answer names the result page: followed only on the calculator's own host, which gets the cookies.
  const result = await fetchAllowed(new URL(redirect, FORM), { hosts: HOSTS, init: { headers: { cookie: jar.header(), 'user-agent': UA } } })
  // Its text, read by a scanner that drops every tag, comment, script and style (CodeQL #118, #122).
  const text = htmlText(await result.text(), { tagSeparator: ' ' }).replace(/&nbsp;|​/g, ' ').replace(/\s+/g, ' ')
  const shownZve = /zu versteuerndes Einkommen \( zvE \): ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const shownYear = /Ergebnis der Berechnung der Einkommensteuer (\d{4})/.exec(text)?.[1]
  const tax = /Einkommen\s?steuer ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  const soli = /Solidarit\S* ?zuschlag ([\d.]+,\d\d) Euro/.exec(text)?.[1]
  if (!tax || !soli || Number(shownYear) !== year || euro(shownZve ?? '0') !== zvE) {
    throw new Error(`could not read the BMF result for ${year}/${zvE} (year ${shownYear}, zvE ${shownZve})`)
  }
  return { zvE, splitting, incomeTax: euro(tax), soli: euro(soli) }
}

const args = process.argv.slice(2)
const pointsMode = args[0] === '--points'
const years = (pointsMode ? args.slice(1) : args).map(Number)
if (years.length === 0) {
  console.error('usage: node scripts/tax-reference/fetch-bmf-ekst.mjs [--points] <year> [...]')
  process.exit(1)
}
const source = 'BMF, Berechnung der Einkommensteuer (tarifliche ESt nach § 32a EStG)'
if (pointsMode) {
  for (const year of years) {
    const points = POINTS[year]
    if (!points) throw new Error(`no POINTS for ${year}`)
    const cases = []
    for (const [values, splitting] of [[points.single, false], [points.joint, true]]) {
      for (const zvE of values) {
        cases.push(await query(year, zvE, splitting))
        await sleep(1200)
      }
    }
    const fixture = { source, url: FORM, retrieved: new Date().toISOString().slice(0, 10), year, cases }
    writeFileSync(path.join(OUT_DIR, `bmf-points.${year}.json`), `${JSON.stringify(fixture, null, 2)}\n`)
    console.log(`[tax-reference] points ${year}: ${cases.length} values`)
  }
  process.exit(0)
}
for (const year of years) {
  const zves = [...new Set([...BOUNDARIES[year].flatMap((b) => [b - 1, b, b + 1]), ...TYPICAL, ...SOLI_ZONE])].sort((a, b) => a - b)
  const cases = []
  for (const zvE of zves) {
    cases.push(await query(year, zvE, false))
    await sleep(1200)
  }
  for (const zvE of [40000, 80000, 140000]) {
    cases.push(await query(year, zvE, true))
    await sleep(1200)
  }
  const fixture = {
    source,
    url: FORM,
    retrieved: new Date().toISOString().slice(0, 10),
    year,
    cases,
  }
  writeFileAtomic(path.join(OUT_DIR, `bmf-reference.${year}.json`), `${JSON.stringify(fixture, null, 2)}\n`)
  console.log(`[tax-reference] ${year}: ${cases.length} values`)
}
