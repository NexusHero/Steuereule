import { majorText } from '@steuereule/core'
import { Prisma } from '@prisma/client/extension'
import { analyseDMMF } from 'prisma-field-encryption/dist/dmmf.js'
import { visitInputTargetFields, visitOutputTargetFields } from 'prisma-field-encryption/dist/visitor.js'
import { cloneArgs, getAtPath, setAtPath, type QueryContext } from './field-encryption.js'
import { SCHEMA_MODEL } from './schema-model.js'
import { encodeStored, decodeStored, storageUnit, minorStorageEnabled } from './tax-money.js'

function rowOf(root: unknown, path: string, model: string): Record<string, unknown> {
  const parent = path.split('.').slice(0, path.endsWith('.set') ? -2 : -1)
  const row = (parent.length ? getAtPath(root, parent.join('.')) : root) as Record<string, unknown>
  // Updates on the two polymorphic columns put the discriminator in the unique key.
  if (model === 'InterviewAnswer' && !row.questionId) return { questionId: getAtPath(root, 'where.userId_taxYear_questionId.questionId') }
  if (model === 'Marking' && !row.itemKey) return { itemKey: getAtPath(root, 'where.userId_taxYear_itemKey.itemKey') }
  return row
}

// Repositories that consume the encrypted scalar codec directly keep Prisma's
// String shape at the physical boundary and expose branded integers to services.
const typedRepositories = new Set(['Lstb', 'ChSalaryCertificate'])

/** Outside both encryption schemes so no unit information is ever written in the clear. */
export function moneyInterceptor() {
  const writeMinor = minorStorageEnabled()
  const models = analyseDMMF(SCHEMA_MODEL as never)
  return async function intercept({ model, operation, args, query }: QueryContext): Promise<unknown> {
    if (!model) return query(args)
    const params = { args, model, action: operation, dataPath: [] as string[], runInTransaction: false }
    if (writeMinor && (args.data || args.create || args.update)) {
      params.args = cloneArgs(args)
      visitInputTargetFields(params, models, ({ fieldConfig, value, path, model: target, field }) => {
        if (!fieldConfig.encrypt || typedRepositories.has(target) || path.split('.').some(key => ['where', 'orderBy', 'connect', 'cursor'].includes(key))) return
        const unit = storageUnit(target, field, rowOf(params.args, path, target))
        if (unit) setAtPath(params.args, path, encodeStored(unit, value))
      })
    }
    const result = await query(params.args)
    visitOutputTargetFields(params, result, models, ({ fieldConfig, value, path, model: target, field }) => {
      if (!fieldConfig.encrypt || typedRepositories.has(target)) return
      const unit = storageUnit(target, field, rowOf(result, path, target))
      if (!unit) return
      // Prisma models with the original String contract are retired one model at a time.
      const decoded = decodeStored(unit, value)
      setAtPath(result, path, typeof decoded === 'number' ? majorText(decoded) : decoded)
    })
    return result
  }
}

export function taxMoneyStorage() {
  return Prisma.defineExtension({
    name: 'tax-money-storage',
    query: { $allModels: { $allOperations: moneyInterceptor() as never } },
  })
}
