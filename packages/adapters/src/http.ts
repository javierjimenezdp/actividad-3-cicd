import { providerAccepted, providerError } from '@notifyqa/contracts'
import type { NotificationProvider, Outcome, Payload } from '@notifyqa/core'

export function retryAfter(
  header: string | null,
  now: number,
): number | undefined {
  if (!header) return undefined
  if (/^\d+$/.test(header))
    return Math.min(Number(header) * 1000, Number.MAX_SAFE_INTEGER - now)
  const date = Date.parse(header)
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined
}

export class HttpProvider implements NotificationProvider {
  readonly identity: string
  readonly safeReplay = true

  constructor(
    private readonly base: string,
    private readonly scope: string,
    private readonly timeoutMs: number,
    private readonly now: () => number = Date.now,
  ) {
    this.identity = 'http:' + base + '/' + scope
  }

  send(key: string, payload: Payload) {
    return this.call('/provider/notifications', key, payload)
  }

  async lookup(key: string) {
    const outcome = await this.call(
      '/provider/notifications/' + encodeURIComponent(key),
      key,
    )
    return outcome.state === 'unknown' && outcome.code === 'NO_PROVIDER_RECORD'
      ? null
      : outcome
  }

  private async call(
    path: string,
    key: string,
    payload?: Payload,
  ): Promise<Outcome> {
    try {
      const response = await fetch(this.base + path, {
        method: payload ? 'POST' : 'GET',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': key,
          'x-lab-scope': this.scope,
        },
        body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      const body: unknown = await response.json()
      if (response.status === 200 || response.status === 201) {
        const valid = providerAccepted.safeParse(body)
        return valid.success
          ? { state: 'accepted', reference: valid.data.reference }
          : { state: 'unknown', code: 'PROVIDER_CONTRACT' }
      }
      const valid = providerError.safeParse(body)
      if (!valid.success) return { state: 'unknown', code: 'PROVIDER_CONTRACT' }
      const { code } = valid.data
      if (!payload && response.status === 404 && code === 'NO_PROVIDER_RECORD')
        return { state: 'unknown', code }
      if (payload && [400, 409, 422].includes(response.status))
        return { state: 'rejected', code }
      if (payload && response.status === 429)
        return {
          state: 'retryable',
          code,
          retryAfterMs: retryAfter(
            response.headers.get('retry-after'),
            this.now(),
          ),
        }
      // The simulator contract explicitly guarantees this error occurs before acceptance.
      if (payload && response.status === 500 && code === 'BEFORE_PROCESSING')
        return { state: 'retryable', code }
      return { state: 'unknown', code }
    } catch (error) {
      if (error instanceof SyntaxError)
        return { state: 'unknown', code: 'PROVIDER_CONTRACT' }
      if (error instanceof Error && error.name === 'TimeoutError')
        return { state: 'unknown', code: 'PROVIDER_TIMEOUT' }
      return { state: 'unknown', code: 'PROVIDER_UNAVAILABLE' }
    }
  }
}
