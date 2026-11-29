import type {
  Notification,
  NotificationProvider,
  NotificationRepository,
  Outcome,
  PageQuery,
  Payload,
} from '@notifyqa/core'

export class MemoryRepository implements NotificationRepository {
  private readonly entries = new Map<string, Notification>()
  private readonly keys = new Map<string, string>()

  reserve(candidate: Notification) {
    const id = this.keys.get(candidate.key)
    if (id !== undefined) return { notification: this.get(id)!, created: false }
    this.entries.set(candidate.id, structuredClone(candidate))
    this.keys.set(candidate.key, candidate.id)
    return { notification: candidate, created: true }
  }

  get(id: string) {
    return structuredClone(this.entries.get(id))
  }

  list(query: PageQuery) {
    const filtered = [...this.entries.values()]
      .filter(
        (item) =>
          (!query.state || item.state === query.state) &&
          (!query.key || item.key === query.key),
      )
      .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
    return {
      items: structuredClone(
        filtered.slice(
          (query.page - 1) * query.limit,
          query.page * query.limit,
        ),
      ),
      total: filtered.length,
    }
  }

  compareAndSet(expected: Notification, next: Notification) {
    if (
      JSON.stringify(this.entries.get(expected.id)) !== JSON.stringify(expected)
    )
      return false
    this.entries.set(next.id, structuredClone(next))
    return true
  }

  interrupted() {
    return [...this.entries.values()]
      .filter((item) => item.state === 'processing')
      .map((item) => structuredClone(item))
  }

  ready() {
    return true
  }
}

export class MemoryProvider implements NotificationProvider {
  readonly identity = 'memory'
  readonly safeReplay = false
  private readonly accepted = new Map<string, Outcome>()

  async send(key: string, _payload: Payload): Promise<Outcome> {
    const existing = this.accepted.get(key)
    if (existing) return existing
    const outcome = { state: 'accepted', reference: 'mem-' + key } as const
    this.accepted.set(key, outcome)
    return outcome
  }

  async lookup(key: string) {
    return this.accepted.get(key) ?? null
  }
}
