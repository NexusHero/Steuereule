// Public indexes only. Matching a title can trigger review, never a change to the tax calculator.
import { appendFileSync } from 'node:fs'

const indexes = [
  ['BFH decisions', 'https://www.bundesfinanzhof.de/de/entscheidungen/entscheidungen-online/'],
  ['BFH pending matters', 'https://www.bundesfinanzhof.de/de/anhaengige-verfahren/recherche-aktuelle-verfahren/'],
  ['BMF letters', 'https://www.bundesfinanzministerium.de/Web/DE/Service/Publikationen/BMF_Schreiben/bmf_schreiben.html'],
  ['BMF treaty Germany–Switzerland', 'https://www.bundesfinanzministerium.de/Content/DE/Standardartikel/Themen/Steuern/Internationales_Steuerrecht/Staatenbezogene_Informationen/Laender_A_Z/Schweiz/1972-09-09-Schweiz-DBA.html'],
  ['BVerfG decisions', 'https://www.bundesverfassungsgericht.de/DE/Entscheidungen/entscheidungen_node.html', 'https://www.bundesverfassungsgericht.de/DE/Entscheidungen/entscheidungen_node.html?nn=68112'],
  ['CJEU press releases', 'https://curia.europa.eu/site/jcms/d2_5158/de/pressemitteilungen'],
]
const topics = [
  [/Aktienverluste|Verlustverrechnung|Investmentsteuer|Kapitalvermögen|2 BvL 3\/21/i, 'Check § 20, transitional rules and the decision date'],
  [/Sozialversicherungsbeitr|Globalbeitr|Vorsorgeaufwendungen/i, 'Check applicable years for pension and health contributions'],
  [/Homeoffice|Tagespauschale|Arbeitszimmer|Entfernungspauschale|Werbungskosten/i, 'Check §§ 4, 9 and 9a against tax-parameters and tax-estimate'],
  [/Haushaltsführung|Heimfahrt|Stellplatz/i, 'Check double household expenses and the scope of the BFH decisions'],
  [/Grenzgänger|Doppelbesteuerung|Nichtrückkehr|Schweiz/i, 'Check treaty entry into force, applicable year and cross-border rules'],
]
async function review([label, url, alternative]) {
  const title = '### [' + label + '](' + url + ')'
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: 'follow' })
    if (!response.ok || new URL(response.url).hostname !== new URL(url).hostname) throw new Error()
    const html = await response.text()
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html
    const names = new Set(Array.from(main.matchAll(/<(a|h[1-4]|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi), m =>
      m[2].replace(/<[^<>]*>/g, ' ').replace(/&(?:nbsp|shy);/gi, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean))
    if (names.size < 5) throw new Error()
    const matches = topics.flatMap(([pattern, action]) => {
      const hits = [...names].filter(name => pattern.test(name))
      if (!hits.length) return []
      const examples = hits.slice(0, 5).map(name => name.replace(/[^\p{L}\d .§/(),-]/gu, ' ').slice(0, 180))
      return ['- ' + action + ' (' + hits.length + ' matching labels)', ...examples.map(name => '  - ' + name)]
    })
    return [title, ...matches.length ? matches : ['No matching labels in this sample. Review the index manually.']].join('\n')
  } catch {
    if (alternative) return review([label, alternative])
    return title + '\n**Manual review required.** Index unavailable or layout changed.'
  }
}
const report = ['## Advisor publication triage', 'Index samples only. Check the original document, status and applicable years before updating evidence or rules.', ...await Promise.all(indexes.map(review))].join('\n\n')
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n')
console.log(report)
