import { controls } from './security-operations.mjs'
import { missingBoms } from './asvs-evidence.mjs'

// Internal release policy. A signed review complements manual evidence only.
// Absent checks, missing files and scan blockers have no approval override.
export const decisions = {
  scope: 'Product boundary, distribution, classification and assessment route (Articles 2–8, 32)',
  risk: 'Risk assessment and residual risk for all Annex I requirements (Article 13)',
  supply: 'Component due diligence, exploitability and remediation decisions',
  reporting: 'Coordinator, reporting platform, on-call rota and timed Article 14 exercise',
  support: 'Expected use, support end, publication and security update availability',
  instructions: 'Published user instructions and security contacts (Annex II)',
  technical: 'Versioned technical file and retention (Annex VII)',
  conformity: 'Assessment, applicable third-party evidence, declaration and CE review (Articles 28–32)',
  distribution: 'Secure distribution, user notices and post-market monitoring',
}

export function preview(requirements, scans) {
  const blockers = []
  for (const row of requirements) {
    if (!row.evidence.length || row.evidence.some(item => item.status !== (item.check ? 'passed' : 'present'))) blockers.push(row.id)
  }
  for (const file of ['trivy-api.json', 'trivy-web.json']) {
    if (scans.trivy?.[file]?.serious?.length !== 0) blockers.push(file)
  }
  for (const file of ['zap-api.json', 'zap-baseline.json', 'zap-api-authenticated.json']) {
    if (scans.zap?.[file]?.high !== 0) blockers.push(file)
  }
  blockers.push(...missingBoms(scans.sbom))
  if (scans.alerts?.openSerious?.length !== 0) blockers.push('dependabot')
  if (scans.audit?.blocking !== 0 || scans.audit.expired !== 0) blockers.push('dependency-audit')
  const required = [...Object.keys(decisions), ...controls.map(([id]) => id), ...requirements.map(row => row.id)]
  return { decision: 'blocked', blockers, required }
}
