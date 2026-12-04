import { InMemoryObjectStore } from './fakes/in-memory-object-store.js'
import { objectStoreContract } from './support/object-store-contract.js'

// The fake the unit tier uses keeps the promises of the real stores (object-store.contract.integration.test.ts).
objectStoreContract('in memory', () => new InMemoryObjectStore())
