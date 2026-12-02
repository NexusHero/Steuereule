// node --test scripts/checks/docs-site-check.test.mjs
// Each check is shown passing on a good fixture and failing on a broken one (ADR-0021: a control
// is proven by breaking it). Fixtures are in memory, except the --write round trip, which uses a
// temporary directory.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  activeHref,
  adrStatusFindings,
  expectedBadge,
  extractIds,
  extractRefs,
  linkFindings,
  navFindings,
  navState,
  parseAdrIndex,
  renderNav,
  run,
} from './docs-site-check.mjs'
import { NAV as SITE_NAV } from '../docs/nav.mjs'

// ---------------------------------------------------------------------------------- check 1

const page = (body) => `<!doctype html>\n<html>\n<body>\n${body}\n</body>\n</html>\n`

test('links: refs come from href, src and every srcset candidate, not from comments or scripts', () => {
  const html = page(
    [
      '<a href="a.html#x">a</a> <img src="i.svg" srcset="i.svg 1x, i@2x.svg 2x">',
      '<!-- <a href="commented.html"> -->',
      '<script>const s = "<a href=\\"scripted.html\\">"</script>',
      '<pre><code>&lt;a href="escaped.html"&gt;</code></pre>',
    ].join('\n'),
  )
  assert.deepEqual(
    extractRefs(html).map((r) => `${r.attr} ${r.url} @${r.line}`),
    ['href a.html#x @4', 'src i.svg @4', 'srcset i.svg @4', 'srcset i@2x.svg @4'],
  )
})

// CodeQL #117: an end tag counts in any case and with spacing, a comment also ends with `--!>`.
test('links: script and style bodies and comments are skipped however they are closed, line numbers kept', () => {
  const html = page(
    [
      "<SCRIPT>const s = '<a href=\"upper.html\">'</SCRIPT>",
      "<script type=\"module\">const s = '<a href=\"spaced.html\">'</script >",
      '<style>\n/* <a href="styled.html"> */\n</STYLE\n>',
      '<!-- <a href="bang.html"> --!>',
      '<a href="kept.html">kept</a>',
    ].join('\n'),
  )
  assert.deepEqual(
    extractRefs(html).map((r) => `${r.attr} ${r.url} @${r.line}`),
    ['href kept.html @11'],
  )
})

// CodeQL #120: the status text is read without any tag, also a nested or broken one.
test('adr-status: the status cell is read as text, whatever markup it holds', () => {
  assert.deepEqual(
    [...parseAdrIndex(index(row('0001', '0001-a.html', '<span class="s">Accepted</span> <em>(refined)</em>'), row('0002', '0002-b.html', 'Draft<scr<b>ipt>'), row('0003', '0003-c.html', 'Withdrawn <script')))],
    [['0001-a.html', 'Accepted (refined)'], ['0002-b.html', 'Draftipt>'], ['0003-c.html', 'Withdrawn']],
  )
})

test('links: ids come from any id attribute and from <a name>', () => {
  assert.deepEqual([...extractIds('<h2 id="one">x</h2><a name="two"></a><meta name="viewport">')], ['one', 'two'])
})

const files = new Set(['docs/assets/site.css', 'docs/img/logo.svg', 'apps/api/src/main.ts'])
const pages = () =>
  new Map([
    ['docs/index.html', page('<link href="assets/site.css"><img src="img/logo.svg"><a href="adr/0001-x.html#context">x</a><a href="#top">top</a><h1 id="top">T</h1>')],
    ['docs/adr/0001-x.html', page('<h2 id="context">C</h2><a href="../index.html">up</a><a href="../../apps/api/src/main.ts#L3">code</a><a href="https://example.org/missing">ext</a><a href="mailto:a@b.c">m</a><img src="data:image/png;base64,AA">')],
  ])
const exists = (p) => files.has(p) || pages().has(p)

test('links: a site whose every target and fragment exists has no finding', () => {
  assert.deepEqual(linkFindings(pages(), exists), [])
})

test('links: a missing file, a missing fragment on another page and on the same page all fail', () => {
  const broken = pages()
  broken.set('docs/index.html', page('<img src="img/gone.svg">\n<a href="adr/0001-x.html#nope">x</a>\n<a href="#nowhere">y</a>\n<a href="../../outside.html">z</a>'))
  assert.deepEqual(linkFindings(broken, exists), [
    { check: '1-links', message: 'docs/index.html:4 src="img/gone.svg" — docs/img/gone.svg does not exist.' },
    { check: '1-links', message: 'docs/index.html:5 href="adr/0001-x.html#nope" — no id="nope" on docs/adr/0001-x.html.' },
    { check: '1-links', message: 'docs/index.html:6 href="#nowhere" — no id="nowhere" on this page.' },
    { check: '1-links', message: 'docs/index.html:7 href="../../outside.html" — ../outside.html does not exist.' },
  ])
})

test('links: a query string is ignored when resolving the target, however many question marks it holds', () => {
  const withQuery = pages()
  withQuery.set('docs/index.html', page(`<img src="img/logo.svg?v=1?2??3"><a href="adr/0001-x.html?a=b#context">x</a><a href="img/gone.svg?${'?'.repeat(5000)}">y</a>`))
  const found = linkFindings(withQuery, exists)
  assert.equal(found.length, 1)
  assert.match(found[0].message, /^docs\/index\.html:\d+ href="img\/gone\.svg\?+" — docs\/img\/gone\.svg does not exist\.$/)
})

// ---------------------------------------------------------------------------------- check 2

const NAV = [
  { eyebrow: 'arc42', items: [{ href: 'index.html', label: 'Overview' }, { href: '01-intro.html', number: '01', label: 'Intro & goals' }] },
  { eyebrow: 'Library', items: [{ href: 'adr/index.html', label: 'Decisions', owns: ['adr/'] }, { href: 'documents.html', label: 'Documents', owns: [''] }] },
]

test('nav: the page itself is active; otherwise the item owning the longest prefix', () => {
  assert.equal(activeHref('01-intro.html', NAV), '01-intro.html')
  assert.equal(activeHref('adr/index.html', NAV), 'adr/index.html')
  assert.equal(activeHref('adr/0007-x.html', NAV), 'adr/index.html')
  assert.equal(activeHref('research/deep/page.html', NAV), 'documents.html')
  assert.equal(activeHref('elsewhere.html', [{ eyebrow: 'x', items: [{ href: 'a.html', label: 'A' }] }]), null)
})

test('nav: rendered with the markup of the pages, re-rooted for the page depth', () => {
  assert.equal(
    renderNav('docs/research/deep/page.html', NAV),
    [
      '        <nav class="nav" aria-label="Site">',
      '        <p class="eyebrow">arc42</p>',
      '        <ul><li><a class="nav-item" href="../../index.html"><span>Overview</span></a></li><li><a class="nav-item" href="../../01-intro.html"><span class="nav-number">01</span><span>Intro &amp; goals</span></a></li></ul>',
      '        <p class="eyebrow">Library</p>',
      '        <ul><li><a class="nav-item" href="../../adr/index.html"><span>Decisions</span></a></li><li><a class="nav-item is-active" href="../../documents.html" aria-current="page"><span>Documents</span></a></li></ul>',
      '      </nav>',
    ].join('\n'),
  )
  assert.match(renderNav('docs/adr/0001-x.html', NAV), /<a class="nav-item is-active" href="index.html" aria-current="page"><span>Decisions<\/span>/)
  assert.match(renderNav('docs/index.html', NAV), /<a class="nav-item is-active" href="index.html" aria-current="page"><span>Overview<\/span>/)
})

const shell = (nav) => `<!doctype html>\n<aside class="rail">\n${nav}\n</aside>\n<main>text</main>\n`

test('nav: a page carrying the canonical block passes, a page without the rail is skipped', () => {
  const ok = new Map([
    ['docs/index.html', shell(renderNav('docs/index.html', NAV))],
    ['docs/mocks/m.html', '<html><body>no rail</body></html>'],
  ])
  assert.deepEqual(navFindings(ok, NAV), [])
})

test('nav: a stale label, a wrong active item or a wrong prefix each fail, naming the line', () => {
  const good = renderNav('docs/adr/0001-x.html', NAV)
  const variants = [
    good.replace('Decisions', 'ADRs'),
    good.replace(' is-active', '').replace(' aria-current="page"', ''),
    good.replace('href="../documents.html"', 'href="documents.html"'),
  ]
  for (const v of variants) {
    const findings = navFindings(new Map([['docs/adr/0001-x.html', shell(v)]]), NAV)
    assert.equal(findings.length, 1, v)
    assert.equal(findings[0].check, '2-nav')
    assert.match(findings[0].message, /^docs\/adr\/0001-x\.html:7 navigation differs .*pnpm docs:nav/)
  }
})

test('nav: the rewrite replaces only the block and leaves the rest of the page as it was', () => {
  const stale = shell(renderNav('docs/index.html', NAV).replace('Overview', 'Old'))
  const s = navState('docs/index.html', stale, NAV)
  assert.equal(s.html, shell(renderNav('docs/index.html', NAV)))
  assert.deepEqual(navFindings(new Map([['docs/index.html', s.html]]), NAV), [])
})

// ---------------------------------------------------------------------------------- check 3

const row = (n, file, status) => `<tr>\n<td>${n}</td>\n<td><a href="${file}">Title</a></td>\n<td>${status}</td>\n</tr>`
const index = (...rows) => `<table><thead><tr><th>#</th><th>Title</th><th>Status</th></tr></thead>\n<tbody>${rows.join('\n')}</tbody></table>`
const adr = (badge) => `<!doctype html>\n<header>\n<h1>A decision ${badge}</h1>\n</header>\n`

test('adr-status: index rows are read by file name, and statuses map to badges', () => {
  assert.deepEqual(
    [...parseAdrIndex(index(row('0001', '0001-a.html', 'Accepted (refined 0009-era)'), row('0002', '0002-b.html', 'Superseded by 0009')))],
    [['0001-a.html', 'Accepted (refined 0009-era)'], ['0002-b.html', 'Superseded by 0009']],
  )
  assert.deepEqual(expectedBadge('Accepted (refined 0009-era)'), { cls: 'status-ok', text: 'Accepted' })
  assert.deepEqual(expectedBadge('Draft'), { cls: 'status-open', text: 'Draft' })
  assert.deepEqual(expectedBadge('Superseded by 0009'), { cls: 'status-past', text: 'Superseded' })
  assert.deepEqual(expectedBadge('Withdrawn'), { cls: 'status-past', text: 'Withdrawn' })
  assert.equal(expectedBadge('Rejected'), null)
})

const adrSite = (badges) =>
  new Map([
    ['docs/adr/index.html', index(row('0001', '0001-a.html', 'Accepted'), row('0002', '0002-b.html', 'Draft'), row('0003', '0003-c.html', 'Superseded by 0001'))],
    ['docs/adr/0001-a.html', adr(badges[0])],
    ['docs/adr/0002-b.html', adr(badges[1])],
    ['docs/adr/0003-c.html', adr(badges[2])],
    ['docs/adr/tech-radar.html', adr('')],
  ])

test('adr-status: badges that agree with the index pass', () => {
  const site = adrSite(['<span class="status status-ok">Accepted</span>', '<span class="status status-open">Draft</span>', '<span class="status status-past">Superseded</span>'])
  assert.deepEqual(adrStatusFindings(site), [])
})

test('adr-status: a drifted badge, a wrong class and a missing badge each fail', () => {
  const site = adrSite(['<span class="status status-ok">Draft</span>', '', '<span class="status status-ok">Accepted</span>'])
  assert.deepEqual(adrStatusFindings(site), [
    { check: '3-adr-status', message: 'docs/adr/0001-a.html:3 badge is <span class="status status-ok">Draft</span>, the index says "Accepted" → <span class="status status-ok">Accepted</span>.' },
    { check: '3-adr-status', message: 'docs/adr/0002-b.html:3 has no status badge in its h1; the index says "Draft" → <span class="status status-open">Draft</span>.' },
    { check: '3-adr-status', message: 'docs/adr/0003-c.html:3 badge is <span class="status status-ok">Accepted</span>, the index says "Superseded by 0001" → <span class="status status-past">Superseded</span>.' },
  ])
})

test('adr-status: an index status with no known badge is itself a finding', () => {
  const site = new Map([
    ['docs/adr/index.html', index(row('0001', '0001-a.html', 'Rejected'))],
    ['docs/adr/0001-a.html', adr('<span class="status status-ok">Accepted</span>')],
  ])
  assert.equal(adrStatusFindings(site).length, 1)
})

// ---------------------------------------------------------------------- run() and --write

test('run: --write fixes the nav on disk, leaves link and status findings to the reader', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-site-check-'))
  try {
    const write = (rel, text) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
      fs.writeFileSync(path.join(root, rel), text)
    }
    // The real navigation (scripts/docs/nav.mjs), so a stale copy is anything else.
    write('docs/index.html', shell(renderNav('docs/index.html').replace('Overview', 'Stale')) + '<a href="gone.html">x</a>\n')
    write('docs/adr/index.html', shell(renderNav('docs/adr/index.html')) + index(row('0001', '0001-a.html', 'Accepted')))
    write('docs/adr/0001-a.html', shell(renderNav('docs/adr/0001-a.html')) + adr('<span class="status status-open">Draft</span>'))
    // Every page the real navigation links to exists, as a page without the rail.
    for (const item of SITE_NAV.flatMap((s) => s.items)) {
      if (!fs.existsSync(path.join(root, 'docs', item.href))) write(`docs/${item.href}`, '<p>stub</p>\n')
    }
    const quiet = () => {}

    const before = run({ repoRoot: root, log: quiet })
    assert.deepEqual(before.items.map((i) => i.check).sort(), ['1-links', '2-nav', '3-adr-status'])

    const after = run({ repoRoot: root, write: true, log: quiet })
    assert.deepEqual(after.items.map((i) => i.check).sort(), ['1-links', '3-adr-status'])
    assert.equal(fs.readFileSync(path.join(root, 'docs/index.html'), 'utf8').includes('Stale'), false)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
