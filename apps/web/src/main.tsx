import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { keySchema, scenarioSchema, stateSchema } from '@notifyqa/contracts'
import type { NotificationDto, Scenario } from '@notifyqa/contracts'
import { api } from './client.ts'
import './styles.css'

const stateLabels = {
  received: 'Recibida',
  processing: 'En proceso',
  accepted: 'Aceptada',
  rejected: 'Rechazada',
  retryable: 'Fallo recuperable',
  unknown: 'Resultado desconocido',
}
const scenarios: Record<Scenario, string> = {
  accept: 'Aceptación',
  reject: 'Rechazo permanente',
  server_error: 'Proveedor no disponible (500)',
  slow_before: 'Timeout antes de aceptar',
  rate_limit: 'Límite de solicitudes (429)',
  recover: 'Fallo temporal y recuperación',
  lost_response: 'Timeout después de aceptar',
  invalid_contract: 'Respuesta fuera de contrato',
}
const errorLabels: Record<string, string> = {
  BEFORE_PROCESSING: 'El proveedor falló antes de procesar.',
  RATE_LIMIT: 'El proveedor limitó la frecuencia de solicitudes.',
  PROVIDER_TIMEOUT: 'Se agotó el tiempo de espera del proveedor.',
  PROVIDER_CONTRACT: 'La respuesta del proveedor incumple el contrato.',
  PROVIDER_UNAVAILABLE: 'No fue posible conectar con el proveedor.',
  PROVIDER_REJECTED: 'El proveedor rechazó los datos.',
  PROCESS_INTERRUPTED: 'El proceso se interrumpió durante la operación.',
  NO_PROVIDER_RECORD: 'El proveedor no encontró una aceptación para la clave.',
}
const newKey = () => 'nq-' + crypto.randomUUID()
const when = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short',
  timeStyle: 'medium',
}).format
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Ocurrió un error inesperado.'

function Badge({ state }: { state: NotificationDto['state'] }) {
  return <span className={'badge ' + state}>{stateLabels[state]}</span>
}

function App() {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.info>>>()
  const [infoError, setInfoError] = useState('')
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState('')
  const [revision, refresh] = useState(0)
  const [list, setList] = useState<Awaited<ReturnType<typeof api.list>>>()
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [selected, setSelected] = useState<NotificationDto>()
  const [detailError, setDetailError] = useState('')
  const [key, setKey] = useState(newKey)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now)
  const [scenario, setScenario] = useState<Scenario>('accept')
  const [labError, setLabError] = useState('')
  const [labNote, setLabNote] = useState('')
  const [labBusy, setLabBusy] = useState(false)
  const [ledger, setLedger] = useState<Awaited<ReturnType<typeof api.log>>>()

  useEffect(() => {
    const abort = new AbortController()
    void api
      .info(abort.signal)
      .then(setInfo)
      .catch((error) => {
        if (!abort.signal.aborted) setInfoError(errorMessage(error))
      })
    return () => abort.abort()
  }, [revision])
  useEffect(() => {
    const abort = new AbortController()
    setListLoading(true)
    setListError('')
    void api
      .list(page, filter, abort.signal)
      .then(setList)
      .catch((error) => {
        if (!abort.signal.aborted) setListError(errorMessage(error))
      })
      .finally(() => {
        if (!abort.signal.aborted) setListLoading(false)
      })
    return () => abort.abort()
  }, [page, filter, revision])
  useEffect(() => {
    if (!selectedId) return
    const abort = new AbortController()
    void api
      .detail(selectedId, abort.signal)
      .then(setSelected)
      .catch((error) => {
        if (!abort.signal.aborted) setDetailError(errorMessage(error))
      })
    return () => abort.abort()
  }, [selectedId, revision])
  useEffect(() => {
    if (!selected?.nextRetryAt || selected.nextRetryAt <= clock) return
    const remaining = Math.max(0, selected.nextRetryAt - Date.now())
    const timer = setTimeout(
      () => setClock(Date.now()),
      Math.min(remaining + 10, 2147483647),
    )
    return () => clearTimeout(timer)
  }, [selected?.nextRetryAt, clock])
  useEffect(() => {
    if (selected?.state !== 'processing' && selected?.state !== 'received')
      return
    const timer = setTimeout(() => refresh((value) => value + 1), 800)
    return () => clearTimeout(timer)
  }, [selected, revision])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setFormError('')
    setNotice('')
    setSaving(true)
    try {
      const result = await api.create(key, {
        recipient: String(values.get('recipient')),
        subject: String(values.get('subject')),
        message: String(values.get('message')),
      })
      setSelected(result)
      setSelectedId(result.id)
      setPage(1)
      setFilter('')
      setDetailError('')
      setNotice('Notificación registrada.')
      refresh((value) => value + 1)
    } catch (error) {
      setFormError(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function retry() {
    if (!selected) return
    const id = selected.id
    setRetrying(true)
    setDetailError('')
    try {
      const result = await api.retry(id)
      setSelected((current) => (current?.id === id ? result : current))
      refresh((value) => value + 1)
    } catch (error) {
      setDetailError(errorMessage(error))
    } finally {
      setRetrying(false)
    }
  }

  async function laboratory(action: 'apply' | 'log') {
    setLabError('')
    setLabNote('')
    setLedger(undefined)
    if (!keySchema.safeParse(key).success) {
      setLabError('Indique una clave válida en el formulario.')
      return
    }
    setLabBusy(true)
    try {
      if (action === 'log') setLedger(await api.log(key))
      else {
        await api.scenario(key, scenario)
        setLabNote('Escenario aplicado a ' + key + '.')
      }
    } catch (error) {
      setLabError(errorMessage(error))
    } finally {
      setLabBusy(false)
    }
  }

  function select(id: string) {
    setSelected(undefined)
    setDetailError('')
    setSelectedId(id)
    refresh((value) => value + 1)
  }

  return (
    <>
      <a className="skip" href="#main">
        Ir al contenido
      </a>
      <header className="top">
        <div className="top-inner">
          <a className="brand" href="#main">
            <span className="brand-mark" aria-hidden="true">
              N
            </span>
            NotifyQA Lab
          </a>
          <nav aria-label="Principal">
            <a href="#notifications">Notificaciones</a>
            {info?.laboratory && <a href="#laboratorio">Laboratorio QA</a>}
            {info?.reports && <a href="/reports/latest/index.html">Reportes</a>}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="hero" aria-labelledby="heading">
          <div>
            <h1 id="heading">Centro de notificaciones</h1>
            <p>
              Envíos simulados, historial de intentos y escenarios controlados.
            </p>
          </div>
          <div className="runtime" aria-label="Configuración activa">
            {info ? (
              <>
                <span>
                  Entorno <strong>{info.environment}</strong>
                </span>
                <span>
                  Proveedor <strong>{info.provider.toUpperCase()}</strong>
                </span>
                <span>
                  Datos{' '}
                  <strong>
                    {info.repository === 'sqlite' ? 'SQLite' : 'Memoria'}
                  </strong>
                </span>
              </>
            ) : (
              <span>{infoError || 'Consultando entorno…'}</span>
            )}
          </div>
        </section>
        <div className="layout">
          <div className="stack">
            <section className="card" aria-labelledby="create-title">
              <h2 id="create-title">Nueva notificación</h2>
              <form onSubmit={submit}>
                <label>
                  Destinatario{' '}
                  <input
                    name="recipient"
                    autoComplete="off"
                    type="email"
                    required
                    maxLength={254}
                    placeholder="qa@example.test"
                  />
                </label>
                <label>
                  Asunto <input name="subject" required maxLength={120} />
                </label>
                <label>
                  Mensaje{' '}
                  <textarea name="message" required maxLength={2000} rows={3} />
                </label>
                <label>
                  Clave de idempotencia{' '}
                  <input
                    name="key"
                    required
                    maxLength={100}
                    pattern="[A-Za-z0-9._\-]{1,100}"
                    value={key}
                    onChange={(event) => {
                      setKey(event.target.value)
                      setLedger(undefined)
                      setLabNote('')
                    }}
                  />
                </label>
                <div className="actions">
                  <button type="submit" className="primary" disabled={saving}>
                    {saving ? 'Procesando…' : 'Enviar notificación'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKey(newKey())
                      setLedger(undefined)
                      setLabNote('')
                    }}
                  >
                    Nueva clave
                  </button>
                </div>
                {formError && (
                  <p role="alert" className="error">
                    {formError}
                  </p>
                )}
                <p role="status" className="feedback">
                  {notice}
                </p>
              </form>
            </section>
            {info?.laboratory && (
              <section
                id="laboratorio"
                className="card lab"
                aria-labelledby="lab-title"
              >
                <h2 id="lab-title">Laboratorio QA</h2>
                <p>El escenario se aplica a la clave del formulario.</p>
                <label>
                  Escenario del proveedor
                  <select
                    value={scenario}
                    onChange={(event) =>
                      setScenario(scenarioSchema.parse(event.target.value))
                    }
                  >
                    {scenarioSchema.options.map((value) => (
                      <option key={value} value={value}>
                        {scenarios[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="actions">
                  <button
                    disabled={labBusy || saving}
                    onClick={() => void laboratory('apply')}
                  >
                    Aplicar escenario
                  </button>
                  <button
                    disabled={labBusy || saving}
                    onClick={() => void laboratory('log')}
                  >
                    Consultar registro
                  </button>
                </div>
                {labError && (
                  <p className="error" role="alert">
                    {labError}
                  </p>
                )}
                <div role="status" className="feedback">
                  {labNote && <p>{labNote}</p>}
                  {ledger && (
                    <p>
                      Solicitudes al proveedor{' '}
                      <strong>{ledger.requests}</strong> · Aceptaciones{' '}
                      <strong>{ledger.accepted}</strong>
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>
          <div className="stack">
            <section
              className="card"
              id="notifications"
              aria-labelledby="list-title"
            >
              <div className="section-head">
                <div>
                  <h2 id="list-title">Notificaciones</h2>
                  <p>
                    {list && !listLoading && !listError
                      ? `${list.total} ${list.total === 1 ? 'registro' : 'registros'}`
                      : ''}
                  </p>
                </div>
                <label>
                  Filtrar por estado
                  <select
                    value={filter}
                    onChange={(event) => {
                      setPage(1)
                      setFilter(event.target.value)
                    }}
                  >
                    <option value="">Todos los estados</option>
                    {stateSchema.options.map((state) => (
                      <option key={state} value={state}>
                        {stateLabels[state]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {listLoading && <p role="status">Cargando notificaciones…</p>}
              {listError && (
                <div>
                  <p role="alert" className="error">
                    {listError}
                  </p>
                  <button onClick={() => refresh((value) => value + 1)}>
                    Recargar lista
                  </button>
                </div>
              )}
              {!listLoading &&
                !listError &&
                list &&
                (list.items.length ? (
                  <>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Asunto</th>
                            <th scope="col">Estado</th>
                            <th scope="col">Intentos</th>
                          </tr>
                        </thead>
                        <tbody>
                          {list.items.map((item) => (
                            <tr key={item.id}>
                              <td>
                                <button
                                  type="button"
                                  className="record"
                                  aria-pressed={item.id === selectedId}
                                  onClick={() => select(item.id)}
                                >
                                  {item.payload.subject}
                                </button>
                                <small>{item.payload.recipient}</small>
                              </td>
                              <td>
                                <Badge state={item.state} />
                              </td>
                              <td>{item.attempts.length}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="pagination">
                      <button
                        disabled={page === 1}
                        onClick={() => setPage((value) => value - 1)}
                      >
                        Anterior
                      </button>
                      <span>
                        Página {page} de{' '}
                        {Math.max(1, Math.ceil(list.total / list.limit))}
                      </span>
                      <button
                        disabled={page * list.limit >= list.total}
                        onClick={() => setPage((value) => value + 1)}
                      >
                        Siguiente
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="empty">
                    No hay notificaciones con este filtro.
                  </p>
                ))}
            </section>
            <section
              className="card"
              aria-labelledby="detail-title"
              aria-busy={retrying}
            >
              <h2 id="detail-title">Detalle e historial</h2>
              {detailError && (
                <p role="alert" className="error">
                  {detailError}
                </p>
              )}
              {!selected && !detailError && (
                <p className="empty">
                  {selectedId
                    ? 'Cargando detalle…'
                    : 'Seleccione una notificación para consultar sus intentos.'}
                </p>
              )}
              {selected && (
                <>
                  <div className="section-head detail-head">
                    <h3>{selected.payload.subject}</h3>
                    <Badge state={selected.state} />
                  </div>
                  <dl>
                    <div>
                      <dt>Destinatario</dt>
                      <dd>{selected.payload.recipient}</dd>
                    </div>
                    <div>
                      <dt>Clave</dt>
                      <dd>{selected.key}</dd>
                    </div>
                    <div>
                      <dt>Creación</dt>
                      <dd>{when(selected.createdAt)}</dd>
                    </div>
                  </dl>
                  <p className="message">{selected.payload.message}</p>
                  {selected.state === 'accepted' && (
                    <p className="hint">
                      El proveedor confirmó la aceptación. El laboratorio no
                      verifica la recepción.
                    </p>
                  )}
                  {selected.canRetry && (
                    <div className="actions">
                      <button
                        disabled={
                          retrying || (selected.nextRetryAt ?? 0) > clock
                        }
                        onClick={() => void retry()}
                      >
                        {retrying
                          ? 'Procesando…'
                          : selected.state === 'unknown'
                            ? 'Resolver y reintentar'
                            : 'Reintentar notificación'}
                      </button>
                      {(selected.nextRetryAt ?? 0) > clock && (
                        <span>
                          Disponible desde {when(selected.nextRetryAt!)}
                        </span>
                      )}
                    </div>
                  )}
                  <h3>Historial de intentos</h3>
                  <ol className="attempts">
                    {selected.attempts.map((attempt) => (
                      <li key={attempt.number}>
                        <div>
                          <strong>
                            {attempt.resolution === 'send'
                              ? 'Envío'
                              : 'Consulta al proveedor'}{' '}
                            {attempt.number}
                          </strong>
                          <span>{when(attempt.startedAt)}</span>
                        </div>
                        <div>
                          {attempt.outcome ? (
                            <Badge state={attempt.outcome.state} />
                          ) : (
                            'En proceso'
                          )}
                          {attempt.outcome &&
                            ('code' in attempt.outcome ? (
                              <small>
                                {errorLabels[attempt.outcome.code] ??
                                  attempt.outcome.code}
                              </small>
                            ) : (
                              <small>
                                Referencia {attempt.outcome.reference}
                              </small>
                            ))}
                        </div>
                      </li>
                    ))}
                  </ol>
                  {!selected.attempts.length && (
                    <p className="hint">Sin intentos registrados.</p>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      </main>
      <footer>NotifyQA Lab · Caso de estudio de arquitectura hexagonal</footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
