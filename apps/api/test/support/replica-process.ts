// Independent Node process, sharing only the configured database and Redis with the parent.
import { buildApp } from '../../src/main.js'

const app = await buildApp()
process.once('disconnect', async () => {
  await app.close()
  process.exit(0)
})
await app.listen(0, '127.0.0.1')
process.send!(await app.getUrl())
