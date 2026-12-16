// node --test scripts/ci/mutation-diff.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { annotations, mutateRanges, mutationMatrix, summaryTable } from './mutation-diff.mjs'

const diff = `diff --git a/packages/core/src/math/tarif.ts b/packages/core/src/math/tarif.ts
--- a/packages/core/src/math/tarif.ts
+++ b/packages/core/src/math/tarif.ts
@@ -10,2 +10,3 @@ x
+a
@@ -40 +41 @@ y
+b
@@ -60,3 +62,0 @@ removed only
diff --git a/packages/core/src/math/tarif.test.ts b/packages/core/src/math/tarif.test.ts
+++ b/packages/core/src/math/tarif.test.ts
@@ -1 +1,4 @@
diff --git a/packages/core/src/math/__fixtures__/bmf-pap.ts b/packages/core/src/math/__fixtures__/bmf-pap.ts
+++ b/packages/core/src/math/__fixtures__/bmf-pap.ts
@@ -1 +1,4 @@
diff --git a/packages/core/src/engine/new.ts b/packages/core/src/engine/new.ts
new file mode 100644
+++ b/packages/core/src/engine/new.ts
@@ -0,0 +1,5 @@
diff --git a/apps/api/src/x.ts b/apps/api/src/x.ts
+++ b/apps/api/src/x.ts
@@ -1 +1,2 @@
diff --git a/packages/core/src/old.ts b/packages/core/src/old.ts
deleted file mode 100644
+++ /dev/null
@@ -1,3 +0,0 @@
`

test('mutateRanges: added lines of core source files, relative to packages/core, tests and fixtures left out', () => {
  assert.deepEqual(mutateRanges(diff), ['src/math/tarif.ts:10-12', 'src/math/tarif.ts:41-41', 'src/engine/new.ts:1-5'])
})

test('mutateRanges: nothing changed in the core is an empty list', () => {
  assert.deepEqual(mutateRanges(''), [])
})

test('the mutation matrix stays small for ordinary pull requests and reports an empty diff', () => {
  assert.deepEqual(mutationMatrix([]), { include: [] })
  const ranges = mutateRanges(diff)
  assert.deepEqual(mutationMatrix(ranges), { include: [{ suffix: '', ranges: ranges.join(',') }] })
})

test('malformed mutation ranges are rejected before scheduling, even alongside valid hunks', () => {
  for (const invalid of ['src/a.ts:5-4', 'src/a.ts:0-2', 'src/a.ts:5', 'src/a.ts:1-9007199254740992']) {
    assert.throws(() => mutationMatrix([invalid]), /Invalid mutation range/)
    assert.throws(() => mutationMatrix(['src/b.ts:1-10', invalid]), /Invalid mutation range/)
  }
})

test('shards keep every original hunk exactly once and never divide a file between runners', () => {
  const ranges = Array.from({ length: 60 }, (_, i) => [`src/f${i}.ts:10-89`, `src/f${i}.ts:99-118`]).flat()
  const { include } = mutationMatrix(ranges)
  assert.equal(include.length, 6)
  assert.equal(new Set(include.map(shard => shard.suffix)).size, include.length)
  assert.deepEqual(include.flatMap(shard => shard.ranges.split(',')).sort(), [...ranges].sort())
  for (const { ranges: assigned } of include) {
    assert.equal(assigned.split(',').length, 20)
    assert.equal(new Set(assigned.split(',').map(r => r.split(':')[0])).size, 10)
  }
  assert.equal(mutationMatrix(['src/large.ts:1-3000']).include.length, 1)
  assert.deepEqual(mutationMatrix(ranges), { include })
})

const report = {
  files: {
    'src/math/tarif.ts': {
      mutants: [
        { status: 'Killed', mutatorName: 'X', replacement: 'a', location: { start: { line: 3, column: 1 } } },
        { status: 'Survived', mutatorName: 'EqualityOperator', replacement: 'a < b', location: { start: { line: 11, column: 5 } } },
        { status: 'NoCoverage', mutatorName: 'BlockStatement', replacement: '{}', location: { start: { line: 41, column: 2 } } },
      ],
    },
  },
}

test('annotations: one warning per surviving or uncovered mutant, at its repository path and line', () => {
  assert.deepEqual(annotations(report), [
    '::warning file=packages/core/src/math/tarif.ts,line=11,col=5,title=Surviving mutant (EqualityOperator)::No test fails when this is changed to: a < b',
    '::warning file=packages/core/src/math/tarif.ts,line=41,col=2,title=Mutant without coverage (BlockStatement)::No test runs this line; changed to: {}',
  ])
})

test('annotations: line breaks and percent signs in a replacement are escaped for the workflow command', () => {
  const r = { files: { 'src/a.ts': { mutants: [{ status: 'Survived', mutatorName: 'M', replacement: 'x\n% y', location: { start: { line: 1, column: 1 } } }] } } }
  assert.match(annotations(r)[0], /x%0A%25 y$/)
})

test('summaryTable lists every surviving or uncovered mutant, also beyond the annotation limit', () => {
  const table = summaryTable(report)
  assert.match(table, /\| `packages\/core\/src\/math\/tarif.ts:11` \| Survived \| EqualityOperator \| `a < b` \|/)
  assert.match(table, /tarif.ts:41` \| NoCoverage/)
  assert.doesNotMatch(table, /:3`/)
  assert.match(summaryTable({ files: {} }), /Every mutant on the changed lines is killed/)
})
