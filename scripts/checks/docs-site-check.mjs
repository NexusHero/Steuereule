#!/usr/bin/env node
// docs-site-check — mechanical upkeep of the hand-written HTML documentation (ADR-0116).
// Plain Node, no dependency, like its siblings register-check and adr-check. Three checks over
// every docs/**/*.html:
//
//   1. links — every relative href/src/srcset target exists on disk, and every #fragment that
//      points at an .html page (another page or the same one) names an id on that page.
//      http(s):, mailto:, data: and every other `scheme:` URL are skipped (no network here).
//      A fragment on a target outside docs/ is not looked into (only docs/ pages are read).
//   2. nav — the <nav class="nav" aria-label="Site"> block of every page that has one is
//      byte-for-byte what scripts/docs/nav.mjs renders for that page: re-rooted with the ../
//      prefix of the page's depth, and with `is-active` + aria-current="page" on the page's own
//      item, or, for a page that is not in the navigation, on the item that owns it ("Decisions"
//      for docs/adr/, "Documents" for everything else — see nav.mjs). Pages without the rail
//      (docs/mocks/*, docs/arc42/arc42-template.html) are skipped.
//   3. adr-status — the badge <span class="status status-…">…</span> in each docs/adr/NNNN-*.html
//      h1 agrees with that ADR's Status cell in docs/adr/index.html:
//        "Accepted…" → status-ok "Accepted", "Draft" → status-open "Draft",
//        "Superseded by NNNN" → status-past "Superseded", "Withdrawn" → status-past "Withdrawn"
//      (a decision taken back without a successor). Any other index status is a finding
//      until this mapping learns it. A file with no index row is adr-check's finding, not this one.
//
// `--write` (pnpm docs:nav) rewrites the nav blocks of check 2 in place, so a navigation change
// is one edit in scripts/docs/nav.mjs plus one command. Checks 1 and 3 only ever report.
//
// Scope: docs/archive/ and docs/mocks/ are checked like every other page — they produced no
// finding of their own when this check was written, so nothing is excluded.
//
// Exit 0 = no findings, 1 = findings (printed by lib/findings.mjs), 2 = the check itself crashed.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Findings } from './lib/findings.mjs'
import { htmlText } from '../lib/html-text.mjs'
import { NAV } from '../docs/nav.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')
const DOCS = 'docs'

const NAV_OPEN = '<nav class="nav" aria-label="Site">'
// The block as the pages carry it: the open tag on its own line at 8 spaces, one eyebrow line and
// one single-line <ul> per section at 8 spaces, the close tag at 6.
const NAV_BLOCK_RE = /^[ \t]*<nav class="nav" aria-label="Site">[\s\S]*?<\/nav>/m

// ---------------------------------------------------------------------------------------------
// small helpers

const posix = path.posix

export function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function lineAt(text, index) {
  let n = 1
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++
  return n
}

/**
 * Blanks comments, <script> and <style> bodies (keeping newlines, so line numbers hold). As browsers read
 * them: an end tag in any case and with spacing or attributes (`</SCRIPT >`), a comment ending with `-->`
 * or `--!>` (CodeQL #117).
 */
function blankNonMarkup(html) {
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  return html
    .replace(/<!--[\s\S]*?--!?>/g, blank)
    .replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script\b[^>]*>)/gi, (_, a, b, c) => a + blank(b) + c)
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\b[^>]*>)/gi, (_, a, b, c) => a + blank(b) + c)
}

// ---------------------------------------------------------------------------------------------
// check 1 — links

/** Every href/src/srcset URL in the page's tags, with its line. */
export function extractRefs(html) {
  const text = blankNonMarkup(html)
  const refs = []
  for (const tag of text.matchAll(/<[a-zA-Z][^>]*>/g)) {
    for (const attr of tag[0].matchAll(/\s(href|src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const name = attr[1].toLowerCase()
      const raw = decodeEntities(attr[2] ?? attr[3] ?? '')
      const line = lineAt(text, tag.index + attr.index)
      const urls = name === 'srcset' ? raw.split(',').map((c) => c.trim().split(/\s+/)[0]).filter(Boolean) : [raw]
      for (const url of urls) refs.push({ attr: name, url, line })
    }
  }
  return refs
}

/** Every id (and <a name>) a fragment can point at. */
export function extractIds(html) {
  const text = blankNonMarkup(html)
  const ids = new Set()
  for (const tag of text.matchAll(/<[a-zA-Z][^>]*>/g)) {
    for (const m of tag[0].matchAll(/\s(id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      if (m[1].toLowerCase() === 'name' && !/^<a\s/i.test(tag[0])) continue
      ids.add(decodeEntities(m[2] ?? m[3] ?? ''))
    }
  }
  return ids
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/**
 * @param {Map<string,string>} pages repo-relative docs/… path → HTML, every page of the site
 * @param {(repoRel: string) => boolean} exists does this repo-relative path exist (file or dir)?
 * @returns {{check: string, message: string}[]}
 */
export function linkFindings(pages, exists) {
  const out = []
  const idCache = new Map()
  const idsOf = (p) => {
    if (!idCache.has(p)) idCache.set(p, extractIds(pages.get(p)))
    return idCache.get(p)
  }
  for (const [page, html] of pages) {
    const dir = posix.dirname(page)
    for (const { attr, url, line } of extractRefs(html)) {
      if (url === '' || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) continue
      const hashAt = url.indexOf('#')
      const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt)
      const queryAt = beforeHash.indexOf('?')
      const pathPart = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
      const fragment = hashAt === -1 ? '' : safeDecode(url.slice(hashAt + 1))
      let target = page
      if (pathPart !== '') {
        if (pathPart.startsWith('/')) {
          out.push({ check: '1-links', message: `${page}:${line} ${attr}="${url}" — root-relative path; the pages are opened from a checkout, use a relative one.` })
          continue
        }
        target = posix.normalize(posix.join(dir, safeDecode(pathPart)))
        if (target.startsWith('../') || !exists(target)) {
          out.push({ check: '1-links', message: `${page}:${line} ${attr}="${url}" — ${target} does not exist.` })
          continue
        }
      }
      if (fragment !== '' && target.endsWith('.html') && pages.has(target) && !idsOf(target).has(fragment)) {
        const where = target === page ? 'this page' : target
        out.push({ check: '1-links', message: `${page}:${line} ${attr}="${url}" — no id="${fragment}" on ${where}.` })
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// check 2 — nav

/** The docs/-relative href of the item to mark active on `pageInDocs` (docs/-relative), or null. */
export function activeHref(pageInDocs, nav = NAV) {
  const items = nav.flatMap((s) => s.items)
  if (items.some((i) => i.href === pageInDocs)) return pageInDocs
  let best = null
  let bestLen = -1
  for (const item of items) {
    for (const prefix of item.owns ?? []) {
      if (pageInDocs.startsWith(prefix) && prefix.length > bestLen) {
        best = item.href
        bestLen = prefix.length
      }
    }
  }
  return best
}

/** The nav block, exactly as it must appear in `page` (repo-relative, under docs/). */
export function renderNav(page, nav = NAV) {
  const inDocs = posix.relative(DOCS, page)
  const dir = posix.dirname(inDocs)
  const active = activeHref(inDocs, nav)
  const lines = [`        ${NAV_OPEN}`]
  for (const section of nav) {
    lines.push(`        <p class="eyebrow">${escapeHtml(section.eyebrow)}</p>`)
    const lis = section.items.map((item) => {
      const href = escapeHtml(posix.relative(dir, item.href))
      const number = item.number ? `<span class="nav-number">${escapeHtml(item.number)}</span>` : ''
      const inner = `${number}<span>${escapeHtml(item.label)}</span>`
      return item.href === active
        ? `<li><a class="nav-item is-active" href="${href}" aria-current="page">${inner}</a></li>`
        : `<li><a class="nav-item" href="${href}">${inner}</a></li>`
    })
    lines.push(`        <ul>${lis.join('')}</ul>`)
  }
  lines.push('      </nav>')
  return lines.join('\n')
}

/** @returns {{ has: boolean, current?: string, expected?: string, html?: string }} */
export function navState(page, html, nav = NAV) {
  const m = html.match(NAV_BLOCK_RE)
  if (!m) return { has: false }
  const expected = renderNav(page, nav)
  return { has: true, current: m[0], expected, html: html.replace(NAV_BLOCK_RE, () => expected) }
}

export function navFindings(pages, nav = NAV) {
  const out = []
  for (const [page, html] of pages) {
    const s = navState(page, html, nav)
    if (!s.has || s.current === s.expected) continue
    const a = s.current.split('\n')
    const b = s.expected.split('\n')
    let i = 0
    while (i < Math.max(a.length, b.length) && a[i] === b[i]) i++
    const start = lineAt(html, html.indexOf(s.current))
    out.push({ check: '2-nav', message: `${page}:${start + i} navigation differs from scripts/docs/nav.mjs (first difference on line ${i + 1} of the block) — run \`pnpm docs:nav\`.` })
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// check 3 — ADR status badge vs. docs/adr/index.html

/** File name → Status cell text, from the index table. */
export function parseAdrIndex(indexHtml) {
  const rows = new Map()
  const re = /<tr>\s*<td>\s*(\d{4})\s*<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/g
  for (const m of indexHtml.matchAll(re)) {
    const href = m[2].match(/href="([^"#]+)/)
    if (!href) continue
    // The cell's text without any tag, read by a scanner rather than one regex pass (CodeQL #120).
    rows.set(decodeEntities(href[1]), decodeEntities(htmlText(m[3])).trim())
  }
  return rows
}

/** The badge an index status asks for, or null for a status this check does not know. */
export function expectedBadge(status) {
  if (/^Accepted\b/.test(status)) return { cls: 'status-ok', text: 'Accepted' }
  if (/^Draft$/.test(status)) return { cls: 'status-open', text: 'Draft' }
  if (/^Superseded by \d{4}$/.test(status)) return { cls: 'status-past', text: 'Superseded' }
  if (/^Withdrawn$/.test(status)) return { cls: 'status-past', text: 'Withdrawn' }
  return null
}

export function adrStatusFindings(pages) {
  const out = []
  const indexHtml = pages.get(`${DOCS}/adr/index.html`)
  if (!indexHtml) return [{ check: '3-adr-status', message: `${DOCS}/adr/index.html not found.` }]
  const rows = parseAdrIndex(indexHtml)
  for (const [page, html] of pages) {
    const file = page.slice(`${DOCS}/adr/`.length)
    if (!page.startsWith(`${DOCS}/adr/`) || !/^\d{4}-[^/]*\.html$/.test(file)) continue
    const status = rows.get(file)
    if (status === undefined) continue // adr-check reports the missing row
    const want = expectedBadge(status)
    if (!want) {
      out.push({ check: '3-adr-status', message: `docs/adr/index.html lists ${file} as "${status}" — not a status this check maps to a badge (Accepted…, Draft, Superseded by NNNN, Withdrawn).` })
      continue
    }
    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)
    const badge = h1 && h1[1].match(/<span class="status (status-[a-z-]+)">([^<]*)<\/span>/)
    const line = h1 ? lineAt(html, h1.index) : 1
    if (!badge) {
      out.push({ check: '3-adr-status', message: `${page}:${line} has no status badge in its h1; the index says "${status}" → <span class="status ${want.cls}">${want.text}</span>.` })
    } else if (badge[1] !== want.cls || badge[2] !== want.text) {
      out.push({ check: '3-adr-status', message: `${page}:${line} badge is <span class="status ${badge[1]}">${badge[2]}</span>, the index says "${status}" → <span class="status ${want.cls}">${want.text}</span>.` })
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// main

function loadPages(repoRoot) {
  const pages = new Map()
  const stack = [path.join(repoRoot, DOCS)]
  while (stack.length) {
    const dir = stack.pop()
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) stack.push(abs)
      else if (e.isFile() && e.name.endsWith('.html')) {
        pages.set(path.relative(repoRoot, abs).split(path.sep).join('/'), fs.readFileSync(abs, 'utf8'))
      }
    }
  }
  return new Map([...pages].sort(([a], [b]) => a.localeCompare(b)))
}

export function run({ repoRoot = REPO_ROOT, write = false, log = console.log } = {}) {
  const pages = loadPages(repoRoot)
  if (write) {
    let changed = 0
    for (const [page, html] of pages) {
      const s = navState(page, html)
      if (!s.has || s.current === s.expected) continue
      fs.writeFileSync(path.join(repoRoot, page), s.html)
      pages.set(page, s.html)
      changed++
    }
    log(`docs-site-check --write: navigation rewritten in ${changed} page(s).`)
  }
  const findings = new Findings()
  const exists = (rel) => fs.existsSync(path.join(repoRoot, rel))
  for (const f of [...linkFindings(pages, exists), ...navFindings(pages), ...adrStatusFindings(pages)]) {
    findings.add(f.check, f.message)
  }
  return findings
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const findings = run({ write: process.argv.includes('--write') })
    process.exit(findings.report('docs-site-check'))
  } catch (err) {
    console.error('docs-site-check crashed (not a finding — the check itself failed to run):')
    console.error(err)
    process.exit(2)
  }
}
