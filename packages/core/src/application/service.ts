import {
  DomainError,
  finishAttempt,
  samePayload,
  startAttempt,
  validatePayload,
} from '../domain/notification.ts'
import type { Notification, Outcome } from '../domain/notification.ts'
import type {
  Draft,
  NotificationProvider,
  NotificationRepository,
  Notifications,
  PageQuery,
  Runtime,
} from './ports.ts'

export type RetryPolicy = {
  maxAttempts: number
  autoAttempts: number
  backoffMs: number
  maxBackoffMs: number
}

export class NotificationService implements Notifications {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly provider: NotificationProvider,
    private readonly runtime: Runtime,
    private readonly policy: RetryPolicy,
  ) {}

  async request(draft: Draft) {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(draft.key))
      throw new DomainError('INVALID_PAYLOAD')
    const payload = validatePayload(draft.payload)
    const now = this.runtime.now()
    const reservation = this.repository.reserve({
      id: this.runtime.id(),
      key: draft.key,
      payload,
      providerIdentity: this.provider.identity,
      createdAt: now,
      updatedAt: now,
      state: 'received',
      nextRetryAt: null,
      attempts: [],
    })
    if (!samePayload(reservation.notification.payload, payload))
      throw new DomainError('KEY_CONFLICT')
    if (reservation.created) {
      try {
        reservation.notification = await this.process(reservation.notification)
      } catch (error) {
        if (!(error instanceof DomainError) || error.code !== 'RETRY_FORBIDDEN')
          throw error
        reservation.notification = this.get(reservation.notification.id)
      }
    }
    return reservation
  }

  get(id: string) {
    const notification = this.repository.get(id)
    if (!notification) throw new DomainError('NOT_FOUND')
    return notification
  }

  list(query: PageQuery) {
    return this.repository.list(query)
  }

  canRetry(notification: Notification) {
    if (notification.providerIdentity !== this.provider.identity) return false
    if (notification.state === 'unknown') return true
    return (
      (notification.state === 'received' ||
        notification.state === 'retryable') &&
      this.sendCount(notification) < this.policy.maxAttempts
    )
  }

  async retry(id: string) {
    const current = this.get(id)
    if (
      !this.canRetry(current) ||
      (current.nextRetryAt ?? 0) > this.runtime.now()
    ) {
      throw new DomainError('RETRY_FORBIDDEN')
    }
    return this.process(current)
  }

  recoverInterrupted() {
    for (const current of this.repository.interrupted()) {
      const next = finishAttempt(
        current,
        { state: 'unknown', code: 'PROCESS_INTERRUPTED' },
        this.runtime.now(),
        null,
      )
      this.repository.compareAndSet(current, next)
    }
  }

  private sendCount(notification: Notification) {
    return notification.attempts.filter(
      (attempt) => attempt.resolution === 'send',
    ).length
  }

  private async process(source: Notification): Promise<Notification> {
    let current = source
    if (current.state === 'unknown') {
      current = await this.attempt(current, 'lookup')
      const unresolved = current.attempts.at(-1)?.outcome
      if (
        current.state !== 'unknown' ||
        unresolved?.state !== 'unknown' ||
        unresolved.code !== 'NO_PROVIDER_RECORD' ||
        !this.provider.safeReplay ||
        this.sendCount(current) >= this.policy.maxAttempts
      )
        return current
    }

    for (
      let iteration = 1;
      iteration <= this.policy.autoAttempts;
      iteration++
    ) {
      try {
        current = await this.attempt(current, 'send')
      } catch (error) {
        if (
          iteration === 1 ||
          !(error instanceof DomainError) ||
          error.code !== 'RETRY_FORBIDDEN'
        )
          throw error
        return this.get(current.id)
      }
      const delay = (current.nextRetryAt ?? 0) - this.runtime.now()
      if (
        current.state !== 'retryable' ||
        this.sendCount(current) >= this.policy.maxAttempts ||
        iteration === this.policy.autoAttempts ||
        delay > this.policy.maxBackoffMs
      )
        break
      await this.runtime.sleep(Math.max(0, delay))
    }
    return current
  }

  private async attempt(current: Notification, resolution: 'send' | 'lookup') {
    const started = startAttempt(current, this.runtime.now(), resolution)
    if (!this.repository.compareAndSet(current, started))
      throw new DomainError('RETRY_FORBIDDEN')
    // A persisted claim precedes I/O. A thrown adapter error leaves evidence for startup recovery.
    const outcome: Outcome =
      resolution === 'lookup'
        ? ((await this.provider.lookup(current.key)) ?? {
            state: 'unknown',
            code: 'NO_PROVIDER_RECORD',
          })
        : await this.provider.send(current.key, current.payload)
    const now = this.runtime.now()
    const delay = Math.min(
      this.policy.maxBackoffMs,
      this.policy.backoffMs * 2 ** (this.sendCount(started) - 1),
    )
    const next = finishAttempt(
      started,
      outcome,
      now,
      outcome.state === 'retryable'
        ? now + Math.max(delay, outcome.retryAfterMs ?? 0)
        : null,
    )
    if (!this.repository.compareAndSet(started, next))
      throw new DomainError('RETRY_FORBIDDEN')
    return next
  }
}
