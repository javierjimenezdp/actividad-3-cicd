import type {
  Notification,
  Outcome,
  Payload,
  State,
} from '../domain/notification.ts'

export type PageQuery = {
  page: number
  limit: number
  state?: State
  key?: string
}
export type Page = { items: Notification[]; total: number }
export type Draft = { key: string; payload: Payload }

export interface NotificationProvider {
  readonly identity: string
  readonly safeReplay: boolean
  send(key: string, payload: Payload): Promise<Outcome>
  lookup(key: string): Promise<Outcome | null>
}

export interface NotificationRepository {
  reserve(candidate: Notification): {
    notification: Notification
    created: boolean
  }
  get(id: string): Notification | undefined
  list(query: PageQuery): Page
  compareAndSet(expected: Notification, next: Notification): boolean
  interrupted(): Notification[]
  ready(): boolean
}

export interface Runtime {
  now(): number
  id(): string
  sleep(ms: number): Promise<void>
}

export interface Notifications {
  request(
    draft: Draft,
  ): Promise<{ notification: Notification; created: boolean }>
  get(id: string): Notification
  list(query: PageQuery): Page
  retry(id: string): Promise<Notification>
  canRetry(notification: Notification): boolean
}
