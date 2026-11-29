import { describe, expect, it, vi } from 'vitest'
import {
  DomainError,
  NotificationService,
  finishAttempt,
  startAttempt,
  validatePayload,
} from '@notifyqa/core'
import type {
  Notification,
  NotificationProvider,
  Outcome,
  RetryPolicy,
} from '@notifyqa/core'
import { MemoryRepository } from '@notifyqa/adapters/memory'

const payload = {
  recipient: 'qa@example.test',
  subject: 'Aviso',
  message: 'Prueba',
}
const draft = { key: 'abc', payload }
const accepted = { state: 'accepted', reference: 'ref' } as const
const retryable = { state: 'retryable', code: 'TEMPORARY' } as const
const unknown = { state: 'unknown', code: 'TIMEOUT' } as const
const rejected = { state: 'rejected', code: 'INPUT' } as const

function setup(
  outcomes: Outcome[] = [accepted],
  policy: Partial<RetryPolicy> = {},
  safeReplay = true,
) {
  let time = 1000
  const storage = new MemoryRepository()
  const send = vi.fn<NotificationProvider['send']>(
    async () => outcomes.shift() ?? accepted,
  )
  const lookup = vi.fn<NotificationProvider['lookup']>(async () => null)
  const sleep = vi.fn(async (ms: number) => {
    time += ms
  })
  const runtime = { now: () => time, sleep, id: () => 'id-1' }
  const provider = { identity: 'fake', safeReplay, send, lookup }
  const rules = {
    maxAttempts: 4,
    autoAttempts: 2,
    backoffMs: 10,
    maxBackoffMs: 30,
    ...policy,
  }
  const service = new NotificationService(storage, provider, runtime, rules)
  return {
    storage,
    service,
    provider,
    runtime,
    rules,
    send,
    lookup,
    sleep,
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe('dominio y máquina de estados', () => {
  it('normaliza espacios y rechaza campos fuera de los límites', async () => {
    expect(
      validatePayload({
        recipient: ' qa@example.test ',
        subject: ' Aviso ',
        message: ' Prueba ',
      }),
    ).toEqual(payload)
    for (const invalid of [
      { recipient: 'qa' },
      { recipient: 'a'.repeat(250) + '@e.test' },
      { subject: ' ' },
      { subject: 'x'.repeat(121) },
      { message: '' },
      { message: 'x'.repeat(2001) },
    ]) {
      expect(() => validatePayload({ ...payload, ...invalid })).toThrow(
        'INVALID_PAYLOAD',
      )
    }
    await expect(
      setup().service.request({ ...draft, key: 'bad key' }),
    ).rejects.toThrow('INVALID_PAYLOAD')
  })

  it('solo finaliza un intento en proceso y bloquea reenvío desde aceptación', async () => {
    const { service, storage } = setup()
    const { notification } = await service.request(draft)
    expect(() => startAttempt(notification, 1001, 'send')).toThrow(DomainError)
    expect(() => startAttempt(notification, 1001, 'lookup')).toThrow(
      DomainError,
    )
    expect(() => finishAttempt(notification, accepted, 1001, null)).toThrow(
      'INVALID_TRANSITION',
    )
    expect(() =>
      finishAttempt(
        { ...notification, state: 'processing', attempts: [] },
        accepted,
        1001,
        null,
      ),
    ).toThrow('INVALID_TRANSITION')
    expect(() =>
      finishAttempt(
        { ...notification, state: 'processing' },
        accepted,
        1001,
        null,
      ),
    ).toThrow('INVALID_TRANSITION')
    expect(storage.ready()).toBe(true)
  })
})

describe('orquestación de notificaciones', () => {
  it('reserva, deduplica, filtra y detecta conflicto', async () => {
    const { service, send } = setup()
    const first = await service.request(draft)
    const repeated = await service.request({
      ...draft,
      payload: { ...payload, subject: ' Aviso ' },
    })
    expect(first.created).toBe(true)
    expect(repeated).toEqual({
      created: false,
      notification: first.notification,
    })
    expect(service.list({ page: 1, limit: 2, state: 'accepted' }).total).toBe(1)
    expect(service.get(first.notification.id).attempts[0].outcome).toEqual(
      accepted,
    )
    expect(send).toHaveBeenCalledExactlyOnceWith(draft.key, payload)
    expect(() => service.get('absent')).toThrow('NOT_FOUND')
    await expect(
      service.request({
        ...draft,
        payload: { ...payload, message: 'Distinto' },
      }),
    ).rejects.toThrow('KEY_CONFLICT')
  })

  it('observa processing en una repetición mientras el proveedor espera', async () => {
    const { service, send } = setup()
    let finish!: (outcome: Outcome) => void
    send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const pending = service.request(draft)
    const repeated = await service.request(draft)
    expect(repeated.notification.state).toBe('processing')
    await expect(service.retry(repeated.notification.id)).rejects.toThrow(
      'RETRY_FORBIDDEN',
    )
    finish(accepted)
    expect((await pending).notification.state).toBe('accepted')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('vuelve a enviar con la misma clave y aplica backoff exponencial limitado', async () => {
    const { service, sleep, send } = setup(
      [retryable, retryable, retryable, accepted],
      { autoAttempts: 4 },
    )
    const { notification } = await service.request(draft)
    expect(sleep.mock.calls).toEqual([[10], [20], [30]])
    expect(send.mock.calls).toEqual(
      Array.from({ length: 4 }, () => [draft.key, payload]),
    )
    expect(notification.state).toBe('accepted')
    expect(notification.attempts.map((attempt) => attempt.number)).toEqual([
      1, 2, 3, 4,
    ])
  })

  it('deja pendiente un Retry-After prolongado y respeta el límite de envíos', async () => {
    const { service, advance, sleep, send } = setup(
      [{ ...retryable, retryAfterMs: 5000 }, retryable],
      { maxAttempts: 2 },
    )
    const { notification } = await service.request(draft)
    expect(notification.nextRetryAt).toBe(6000)
    expect(sleep).not.toHaveBeenCalled()
    await expect(service.retry(notification.id)).rejects.toThrow(
      'RETRY_FORBIDDEN',
    )
    advance(5000)
    const last = await service.retry(notification.id)
    expect(last.state).toBe('retryable')
    expect(service.canRetry(last)).toBe(false)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('no reintenta rechazos permanentes y bloquea cambios de identidad del proveedor', async () => {
    const { service, send, provider, storage, runtime, rules } = setup([
      rejected,
    ])
    const { notification } = await service.request(draft)
    expect(notification.attempts).toHaveLength(1)
    await expect(service.retry(notification.id)).rejects.toThrow(
      'RETRY_FORBIDDEN',
    )
    const next = new NotificationService(
      storage,
      { ...provider, identity: 'otro' },
      runtime,
      rules,
    )
    expect(next.canRetry({ ...notification, state: 'unknown' })).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('consulta una aceptación desconocida sin volver a enviar', async () => {
    const { service, send, lookup } = setup([unknown])
    lookup.mockResolvedValueOnce(accepted)
    const { notification } = await service.request(draft)
    expect(notification.state).toBe('unknown')
    const resolved = await service.retry(notification.id)
    expect(lookup).toHaveBeenCalledExactlyOnceWith(draft.key)
    expect(resolved.attempts.map((attempt) => attempt.resolution)).toEqual([
      'send',
      'lookup',
    ])
    expect(resolved.state).toBe('accepted')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])(
    'frente a una consulta vacía respeta la capacidad de replay %s',
    async (safeReplay) => {
      const { service, send } = setup([unknown, accepted], {}, safeReplay)
      const { notification } = await service.request(draft)
      const resolved = await service.retry(notification.id)
      expect(resolved.state).toBe(safeReplay ? 'accepted' : 'unknown')
      expect(send).toHaveBeenCalledTimes(safeReplay ? 2 : 1)
      expect(resolved.attempts[1].outcome).toEqual({
        state: 'unknown',
        code: 'NO_PROVIDER_RECORD',
      })
    },
  )

  it('mantiene unknown si la consulta también es incierta y respeta el cupo con consulta vacía', async () => {
    const { service, send, lookup } = setup([unknown], {
      maxAttempts: 1,
      autoAttempts: 1,
    })
    const { notification } = await service.request(draft)
    lookup.mockResolvedValueOnce(unknown)
    expect((await service.retry(notification.id)).state).toBe('unknown')
    expect((await service.retry(notification.id)).state).toBe('unknown')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('reconstruye un intento interrumpido desde persistencia local', async () => {
    const { service, send } = setup()
    send.mockRejectedValueOnce(new Error('interrupted'))
    await expect(service.request(draft)).rejects.toThrow('interrupted')
    service.recoverInterrupted()
    const current = service.get('id-1')
    expect(current.state).toBe('unknown')
    expect(current.attempts[0].outcome).toEqual({
      state: 'unknown',
      code: 'PROCESS_INTERRUPTED',
    })
  })

  it('valida el resultado de una reclamación concurrente durante backoff', async () => {
    const { service, advance, sleep, send } = setup([retryable, accepted])
    sleep.mockImplementationOnce(async (ms: number) => {
      advance(ms)
      await service.retry('id-1')
    })
    const { notification } = await service.request(draft)
    expect(notification.state).toBe('accepted')
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('permite retomar una reserva recibida sin intento', async () => {
    const { service, storage } = setup()
    const received: Notification = {
      id: 'id-1',
      key: draft.key,
      payload,
      providerIdentity: 'fake',
      createdAt: 1000,
      updatedAt: 1000,
      state: 'received',
      nextRetryAt: null,
      attempts: [],
    }
    storage.reserve(received)
    expect((await service.request(draft)).notification.state).toBe('received')
    expect((await service.retry(received.id)).state).toBe('accepted')
  })
})
