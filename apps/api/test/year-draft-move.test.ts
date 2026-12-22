import { it, expect, vi } from 'vitest'
import { moveShadowDataToAccount } from '../src/personal-data/person-data-move.prisma.js'
import { genericDeletionEntries,delegateName } from '../src/personal-data/personal-data-registry.js'

it('a private reply never displaces a shadow calendar when B joins and rekeys only the unclaimed area',async () => {
  const count = vi.fn(async ({where}: {where:Record<string,unknown>}) => Number(where.userId==='shadow'
    ? where.area!=='letter' : where.area!=='calendar'))
  const update = vi.fn()
  const deleteMany = vi.fn()
  const tx = {
    ...Object.fromEntries(genericDeletionEntries().map(e => [delegateName(e.model),{count:async()=>0}])),
    $executeRaw:vi.fn(),taxDataAccessLog:{updateMany:vi.fn()},
    yearDraft:{count,findMany:async()=>[{id:'calendar',payload:'synthetic'}],update,deleteMany},
  }
  await moveShadowDataToAccount(tx as never,'shadow','B',2025)
  expect(update).toHaveBeenCalledWith({where:{id:'calendar'},data:{userId:'B',payload:'synthetic'}})
  expect(deleteMany).toHaveBeenCalledExactlyOnceWith({where:{userId:'shadow',taxYear:2025,area:'plan'}})
})
