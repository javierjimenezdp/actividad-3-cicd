export const states = [
  'received',
  'processing',
  'accepted',
  'rejected',
  'retryable',
  'unknown',
] as const

export type State = (typeof states)[number]
export type Payload = { recipient: string; subject: string; message: string }
export type Outcome =
  | { state: 'accepted'; reference: string }
  | { state: 'rejected' | 'unknown'; code: string }
  | { state: 'retryable'; code: string; retryAfterMs?: number }

export type Attempt = {
  number: number
  startedAt: number
  endedAt: number | null
  outcome: Outcome | null
  resolution: 'send' | 'lookup'
}

export type Notification = {
  id: string
  key: string
  payload: Payload
  providerIdentity: string
  createdAt: number
  updatedAt: number
  state: State
  nextRetryAt: number | null
  attempts: Attempt[]
}

export class DomainError extends Error {
  constructor(
    readonly code:
      | 'INVALID_PAYLOAD'
      | 'KEY_CONFLICT'
      | 'NOT_FOUND'
      | 'RETRY_FORBIDDEN'
      | 'INVALID_TRANSITION',
  ) {
    super(code)
  }
}

export function validatePayload(input: Payload): Payload {
  const payload = {
    recipient: input.recipient.trim(),
    subject: input.subject.trim(),
    message: input.message.trim(),
  }
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.recipient) ||
    payload.recipient.length > 254 ||
    !payload.subject ||
    payload.subject.length > 120 ||
    !payload.message ||
    payload.message.length > 2000
  ) {
    throw new DomainError('INVALID_PAYLOAD')
  }
  return payload
}

export function samePayload(left: Payload, right: Payload): boolean {
  return (
    left.recipient === right.recipient &&
    left.subject === right.subject &&
    left.message === right.message
  )
}

export function startAttempt(
  source: Notification,
  now: number,
  resolution: Attempt['resolution'],
): Notification {
  const allowed =
    resolution === 'lookup'
      ? source.state === 'unknown'
      : source.state === 'received' ||
        source.state === 'retryable' ||
        source.state === 'unknown'
  if (!allowed) throw new DomainError('INVALID_TRANSITION')
  return {
    ...source,
    state: 'processing',
    updatedAt: now,
    nextRetryAt: null,
    attempts: [
      ...source.attempts,
      {
        number: source.attempts.length + 1,
        startedAt: now,
        endedAt: null,
        outcome: null,
        resolution,
      },
    ],
  }
}

export function finishAttempt(
  source: Notification,
  outcome: Outcome,
  now: number,
  nextRetryAt: number | null,
): Notification {
  const current = source.attempts.at(-1)
  if (source.state !== 'processing' || !current || current.outcome) {
    throw new DomainError('INVALID_TRANSITION')
  }
  return {
    ...source,
    state: outcome.state,
    updatedAt: now,
    nextRetryAt,
    attempts: [
      ...source.attempts.slice(0, -1),
      { ...current, outcome, endedAt: now },
    ],
  }
}
