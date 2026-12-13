// Explicit preload for the isolated load runner only. Never inspect query arguments or rows.
import pg from 'pg'
import { createHistogram, monitorEventLoopDelay } from 'node:perf_hooks'

const loop = monitorEventLoopDelay()
loop.enable()
function measure(prototype, method) {
  const original = prototype[method]
  const histogram = createHistogram()
  prototype[method] = function (...args) {
    const start = process.hrtime.bigint()
    const finish = () => histogram.record(process.hrtime.bigint() - start || 1n)
    const callback = args.at(-1)
    if (typeof callback === 'function') {
      args[args.length - 1] = function (...result) {
        finish()
        return callback.apply(this, result)
      }
    }
    const result = original.apply(this, args)
    if (typeof callback !== 'function' && result?.then) result.then(finish, finish)
    return result
  }
  return histogram
}
const timings = { poolAcquire: measure(pg.Pool.prototype, 'connect'), query: measure(pg.Client.prototype, 'query'), loop }
setInterval(() => {
  const metrics = {}
  for (const [key, histogram] of Object.entries(timings)) {
    const ms = (p) => Math.round(histogram.percentile(p) / 1000) / 1000
    metrics[key] = { n: histogram.count, p50ms: ms(50), p95ms: ms(95), p99ms: ms(99) }
    histogram.reset()
  }
  console.log('LOAD_PROFILE ' + JSON.stringify(metrics))
}, 10000).unref()
