import { stripVTControlCharacters } from 'node:util'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const pattern = /(?:^|\s)advisor-model-v1 (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) (google-genai|anthropic|openai|fake) ([A-Za-z0-9._:-]{1,96}) (ok|empty|quota|billing|not-configured|network|timeout|unavailable|blocked|unknown)$/
const states = { ok: 'Erfolgreich', empty: 'Leere Antwort', quota: 'Kontingent', billing: 'Abrechnung', 'not-configured': 'Zugriff prüfen', network: 'Netzwerk', timeout: 'Zeitüberschreitung', unavailable: 'Nicht verfügbar', blocked: 'Blockiert', unknown: 'Unklar' }

function record(index, line) {
  const match = pattern.exec(stripVTControlCharacters(line).trim())
  if (!match) return
  const [, at, provider, model, state] = match
  if (!Number.isFinite(Date.parse(at))) return
  const key = provider + '/' + model
  const row = index.get(key) ?? { provider, model, latest: '', success: '', state, attempts: 0 }
  row.attempts++
  if (row.latest <= at) Object.assign(row, { latest: at, state })
  if (state === 'ok' && row.success < at) row.success = at
  index.set(key, row)
}

export function summarize(lines) {
  const index = new Map()
  for (const line of lines) record(index, line)
  return [...index.values()]
}

// Only the fully matched, finite event vocabulary above may reach this local document.
export function html(rows) {
  const stamp = time => time ? time.slice(0, 19).replace('T', ' ') : '—'
  const table = rows.map(r => `<tr><th>${r.provider}<br>${r.model}</th><td>${states[r.state]}</td><td>${stamp(r.latest)}</td><td>${stamp(r.success)}</td><td>${r.attempts}</td></tr>`).join('')
  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>SteuerEule · Modellstatus</title>
  <style>body{background:#f7f8f2;color:#142e2d;font:16px/1.5 system-ui;margin:5vw}main{overflow:auto}table{width:100%;border-collapse:collapse;background:white}td,th{padding:1rem;text-align:left;border-bottom:1px solid #d5dad3}thead{background:#123833;color:white}td{font-variant-numeric:tabular-nums}</style>
  <main><h1>Antworten der Chatmodelle</h1><p>Beobachtete Aufrufe im ausgewählten Zeitraum · Zeiten in UTC · Ersatzmodelle separat</p>
  ${rows.length ? '<table><thead><tr><th>Anbieter und Modell</th><th>Letzter Status</th><th>Letzter Versuch</th><th>Letzter Erfolg</th><th>Aufrufe</th></tr></thead><tbody>' + table + '</tbody></table>' : '<p>Keine Modellantworten im Zeitraum erfasst.</p>'}
  <p>Der Bericht löst keine Anfragen aus. Ältere Erfolge belegen die aktuelle Verfügbarkeit nicht.</p></main></html>`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const index = new Map()
  for await (const line of createInterface({ input: process.stdin })) record(index, line)
  process.stdout.write(html([...index.values()]))
}
