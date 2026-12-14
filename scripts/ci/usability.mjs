import { readFileSync } from 'node:fs'

// One anonymous row per participant. Six unassisted tasks followed by the ten SUS responses.
export function study(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No participants')
  let completed = 0
  let points = 0
  let allTasks = 0
  let criticalFailures = 0
  for (const row of rows) {
    if (!row || Object.keys(row).some(key => !['tasks', 'sus', 'critical'].includes(key))) throw new Error('Only anonymous observations are allowed')
    const { tasks, sus, critical } = row
    if (!Array.isArray(tasks) || tasks.length !== 6 || tasks.some(value => typeof value !== 'boolean')
      || !Array.isArray(sus) || sus.length !== 10 || sus.some(value => !Number.isInteger(value) || value < 1 || value > 5)
      || typeof critical !== 'boolean') throw new Error('Incomplete or invalid observation')
    if (tasks.every(Boolean)) allTasks++
    completed += tasks.filter(Boolean).length
    points += sus.reduce((sum, answer, index) => sum + (index % 2 ? 5 - answer : answer - 1), 0)
    if (critical) criticalFailures++
  }
  const participants = rows.length
  const completion = completed / (participants * 6)
  const sus = points * 2.5 / participants
  const eligible = participants >= 10 && allTasks / participants >= 0.9 && completion >= 0.95 && sus >= 90 && !criticalFailures
  const meetsStretchTarget = eligible && participants >= 20 && completion >= 0.98
  return { participants, allTasks, completion, sus, criticalFailures, eligible, meetsStretchTarget }
}

if (import.meta.main) {
  const report = study(JSON.parse(readFileSync(0, 'utf8')))
  console.log(report)
  if (!(process.argv.includes('--stretch') ? report.meetsStretchTarget : report.eligible)) process.exitCode = 1
}
