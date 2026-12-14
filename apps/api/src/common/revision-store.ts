export abstract class RevisionStore {
  abstract current(owner: string): Promise<string>
  abstract advance(owner: string, revision: string): Promise<void>
}
