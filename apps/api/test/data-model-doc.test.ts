import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// docs/data-model.html lists every table with its count of encrypted columns. A page that is edited by
// hand (ADR-0116) falls behind the schema unless something compares the two; this does.

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8')

/** Model name → number of columns marked `@encrypted`, as the schema states them. */
function encryptedColumnsBySchemaModel(schema: string): Map<string, number> {
  const models = new Map<string, number>()
  let current: string | null = null
  for (const line of schema.split('\n')) {
    const start = /^model (\w+) \{$/.exec(line)
    if (start?.[1] !== undefined) {
      current = start[1]
      models.set(current, 0)
    } else if (line === '}') {
      current = null
    } else if (current !== null && !line.trimStart().startsWith('///') && line.includes('@encrypted')) {
      models.set(current, (models.get(current) ?? 0) + 1)
    }
  }
  return models
}

/** The same, as the rows of the page state it: `<code>Model</code>` in the first cell, `n of m` in the fourth. */
function encryptedColumnsByDocumentedModel(page: string): Map<string, number> {
  const models = new Map<string, number>()
  const lines = page.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const model = /^<td align="left"><code>(\w+)<\/code>/.exec(lines[i] ?? '')
    const count = /^<td align="left">(\d+) of \d+<\/td>$/.exec(lines[i + 3] ?? '')
    if (model?.[1] !== undefined && count?.[1] !== undefined) models.set(model[1], Number(count[1]))
  }
  return models
}

describe('docs/data-model.html against apps/api/prisma/schema.prisma', () => {
  const inSchema = encryptedColumnsBySchemaModel(read('apps/api/prisma/schema.prisma'))
  const onPage = encryptedColumnsByDocumentedModel(read('docs/data-model.html'))

  it('reads both sides', () => {
    expect(inSchema.size).toBeGreaterThan(50)
    expect(onPage.size).toBeGreaterThan(50)
  })

  it('lists every model of the schema, and no model the schema does not have', () => {
    expect({ missingOnPage: [...inSchema.keys()].filter((model) => !onPage.has(model)), goneFromSchema: [...onPage.keys()].filter((model) => !inSchema.has(model)) }).toEqual({ missingOnPage: [], goneFromSchema: [] })
  })

  it('states the number of encrypted columns of every model', () => {
    const differing = [...inSchema].filter(([model, count]) => onPage.has(model) && onPage.get(model) !== count).map(([model, count]) => `${model}: schema ${count}, page ${onPage.get(model)}`)
    expect(differing).toEqual([])
  })

  // The proof that the comparison can fail (ADR-0021): a model the page does not know, and a wrong count.
  it('notices a model that is missing and a count that is wrong', () => {
    const schema = 'model Known {\n  id String @id\n  secret String /// @encrypted\n}\nmodel Added {\n  id String @id\n}\n'
    const page = '<td align="left"><code>Known</code></td>\n<td align="left">x</td>\n<td align="left">yes</td>\n<td align="left">0 of 2</td>\n'
    const fromSchema = encryptedColumnsBySchemaModel(schema)
    const fromPage = encryptedColumnsByDocumentedModel(page)
    expect([...fromSchema.keys()].filter((model) => !fromPage.has(model))).toEqual(['Added'])
    expect(fromSchema.get('Known')).toBe(1)
    expect(fromPage.get('Known')).toBe(0)
  })

  // A doc comment inside a model that mentions the marker is not a column (Profile counted one too many).
  it('counts fields marked @encrypted, not comment lines that mention it', () => {
    const schema = 'model Known {\n  /// `@encrypted` columns may still hold plain text\n  id String @id\n  secret String /// @encrypted\n}\n'
    expect(encryptedColumnsBySchemaModel(schema).get('Known')).toBe(1)
  })
})
