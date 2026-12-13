import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const requiredBoms = ['sbom-repo.cdx.json', 'sbom-api.cdx.json', 'sbom-web.cdx.json']

// The build and the independent report reader apply the same minimum inventory contract.
export function inventory(bom) {
  const components = bom?.components
  if (bom?.bomFormat !== 'CycloneDX' || typeof bom.specVersion !== 'string' || !/^1\.\d+$/.test(bom.specVersion) ||
      !Array.isArray(components) || !components.length ||
      !components.every(item => typeof item?.name === 'string' && item.name.trim() && typeof item.type === 'string' && item.type.trim())) return null
  return { format: 'CycloneDX ' + bom.specVersion, components: components.length }
}

export function missingBoms(summaries = {}) {
  return requiredBoms.filter(file => !summaries[file])
}

export function policyErrors(policy, retention) {
  const rows = [...policy.matchAll(/^\| `(\w+)` \| (\d+) \| (days|years|backups) \|/gm)]
  const errors = []
  for (const [key, value] of Object.entries(retention)) {
    const matches = rows.filter(row => row[1] === key)
    const unit = key.endsWith('Years') ? 'years' : key.endsWith('Backups') ? 'backups' : 'days'
    if (matches.length !== 1 || Number(matches[0][2]) !== value || matches[0][3] !== unit) errors.push(key)
  }
  for (const row of rows) if (!Object.hasOwn(retention, row[1])) errors.push(row[1])
  const deadlines = [...policy.matchAll(/^\| Fix deployed, severity (.+?) \| within (\d+) days of the assessment \|$/gm)]
  const tiers = ['critical', 'high', 'medium or low'].map(tier => deadlines.filter(row => row[1] === tier))
  if (tiers.some(matches => matches.length !== 1) || tiers.some(([row], i) =>
    Number(row[2]) <= 0 || (i > 0 && Number(row[2]) < Number(tiers[i - 1][0][2])))) errors.push('remediation deadlines')
  return errors
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const file of requiredBoms) {
    const result = inventory(JSON.parse(readFileSync(file, 'utf8')))
    if (!result) throw new Error('Empty or invalid CycloneDX inventory: ' + file)
    console.log(file, result.format, result.components)
  }
}
