import test from 'node:test'
import assert from 'node:assert/strict'
import { composeExecArgs, execInStack, lastJsonLine } from './stack-exec.mjs'

test('composeExecArgs addresses the production compose project without a TTY', () => {
  assert.deepEqual(composeExecArgs('api', ['node', 'x.js']), ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.prod.yml', 'exec', '-T', 'api', 'node', 'x.js'])
})

test('execInStack hands the argv to docker and returns the exit status and the streams', () => {
  const seen = []
  const result = execInStack('api', ['true'], { run: (cmd, args) => (seen.push([cmd, args]), { status: 3, stdout: 'out', stderr: 'err' }) })
  assert.equal(seen[0][0], 'docker')
  assert.deepEqual(result, { status: 3, stdout: 'out', stderr: 'err' })
})

test('lastJsonLine reads the counts line and skips log noise around it', () => {
  assert.deepEqual(lastJsonLine('warn: x\n{"recipients":1,"sent":1}\n'), { recipients: 1, sent: 1 })
  assert.equal(lastJsonLine('no json here'), null)
})
