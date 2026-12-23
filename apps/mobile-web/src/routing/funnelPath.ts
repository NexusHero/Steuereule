export type GuestTopic = 'kapital' | 'vermietung'
export type FunnelPath = 'angestellte' | 'rente' | 'ch'

export function pathFromAnswers(answers: Readonly<Record<string, string | undefined>>): FunnelPath {
  if (answers.job === 'Rente') return 'rente'
  if (answers.ausland === 'Ja, in die Schweiz') return 'ch'
  return 'angestellte'
}
