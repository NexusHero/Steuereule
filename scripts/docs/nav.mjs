// The site navigation of docs/ — the one place it is written down (ADR-0116, amended).
//
// Every page under docs/ that has the rail carries a copy of this navigation inside
// <nav class="nav" aria-label="Site">. The copies are not edited by hand: change this file, then
//
//   pnpm docs:nav     # node scripts/checks/docs-site-check.mjs --write
//
// rewrites the block in every page (with the right ../ prefix for the page's depth and the
// right item marked active), and `pnpm docs:check` (CI: docs-consistency) fails while any page's
// copy differs from what this file renders.
//
// Why a data module rather than "whatever docs/index.html says": index.html is itself one of
// the pages that gets rewritten, so deriving the source from it would make the first hand edit
// to any page's nav ambiguous (which copy is the truth?). A plain list is also easier to review
// than one 3 kB line of markup.
//
// `href` is relative to docs/. Labels are plain text (escaped when rendered).
// `owns` (optional) lists docs/-relative path prefixes: a page that is not itself an item
// marks the item with the longest matching prefix as active — every ADR page highlights
// "Decisions", every other document highlights "Documents". This reproduces the convention the
// pages already followed when the navigation was copied by hand.

/** @typedef {{ href: string, label: string, number?: string, owns?: string[] }} NavItem */
/** @typedef {{ eyebrow: string, items: NavItem[] }} NavSection */

/** @type {NavSection[]} */
export const NAV = [
  {
    eyebrow: 'arc42',
    items: [
      { href: 'index.html', label: 'Overview' },
      { href: '01-introduction-and-goals.html', number: '01', label: 'Introduction and goals' },
      { href: '02-constraints.html', number: '02', label: 'Constraints' },
      { href: '03-context-and-scope.html', number: '03', label: 'Context and scope' },
      { href: '04-solution-strategy.html', number: '04', label: 'Solution strategy' },
      { href: '05-building-block-view.html', number: '05', label: 'Building block view' },
      { href: '06-runtime-view.html', number: '06', label: 'Runtime view' },
      { href: '07-deployment-view.html', number: '07', label: 'Deployment view' },
      { href: '08-cross-cutting-concepts.html', number: '08', label: 'Cross-cutting concepts' },
      { href: '09-architecture-decisions.html', number: '09', label: 'Architecture decisions' },
      { href: '10-quality-and-tests.html', number: '10', label: 'Quality and tests' },
      { href: '11-risks-and-technical-debt.html', number: '11', label: 'Risks and technical debt' },
      { href: '12-glossary.html', number: '12', label: 'Glossary' },
    ],
  },
  {
    eyebrow: 'Companion',
    items: [
      { href: 'subsystems.html', label: 'Backend modules from the inside' },
      { href: 'data-model.html', label: 'Data model' },
    ],
  },
  {
    eyebrow: 'Library',
    items: [
      { href: 'adr/index.html', label: 'Decisions', owns: ['adr/'] },
      { href: 'documents.html', label: 'Documents', owns: [''] },
    ],
  },
]
