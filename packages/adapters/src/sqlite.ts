import { DatabaseSync } from 'node:sqlite'
import type {
  Notification,
  NotificationRepository,
  PageQuery,
} from '@notifyqa/core'

export class SqliteRepository implements NotificationRepository {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path, { timeout: 5000 })
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        document TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notifications_state_created
      ON notifications(state, created_at DESC, id DESC);
    `)
  }

  reserve(candidate: Notification) {
    const result = this.db
      .prepare(
        `
      INSERT INTO notifications VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (idempotency_key) DO NOTHING
    `,
      )
      .run(
        candidate.id,
        candidate.key,
        candidate.state,
        candidate.createdAt,
        JSON.stringify(candidate),
      )
    if (result.changes === 1) return { notification: candidate, created: true }
    const row = this.db
      .prepare('SELECT document FROM notifications WHERE idempotency_key = ?')
      .get(candidate.key)
    return { notification: this.decode(row)!, created: false }
  }

  get(id: string) {
    return this.decode(
      this.db
        .prepare('SELECT document FROM notifications WHERE id = ?')
        .get(id),
    )
  }

  list({ state, key, page, limit }: PageQuery) {
    const where =
      'WHERE (? IS NULL OR state = ?) AND (? IS NULL OR idempotency_key = ?)'
    const filters = [state ?? null, state ?? null, key ?? null, key ?? null]
    const total = this.db
      .prepare(`SELECT count(*) AS n FROM notifications ${where}`)
      .get(...filters)
    const items = this.db
      .prepare(
        `
      SELECT document FROM notifications ${where}
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
    `,
      )
      .all(...filters, limit, (page - 1) * limit)
      .map((row) => this.decode(row)!)
    return { items, total: Number(total?.n) }
  }

  compareAndSet(expected: Notification, next: Notification) {
    return (
      this.db
        .prepare(
          `
      UPDATE notifications SET state = ?, document = ? WHERE id = ? AND document = ?
    `,
        )
        .run(
          next.state,
          JSON.stringify(next),
          expected.id,
          JSON.stringify(expected),
        ).changes === 1
    )
  }

  interrupted() {
    return this.db
      .prepare("SELECT document FROM notifications WHERE state = 'processing'")
      .all()
      .map((row) => this.decode(row)!)
  }

  ready() {
    return this.db.prepare('SELECT 1 AS ok').get()?.ok === 1
  }

  close() {
    this.db.close()
  }

  private decode(
    row: { document?: unknown } | undefined,
  ): Notification | undefined {
    return row ? (JSON.parse(String(row.document)) as Notification) : undefined
  }
}
