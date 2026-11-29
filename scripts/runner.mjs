import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { save } from './reports.mjs'
import { root } from './stack.mjs'

export function runCommand(command, args, env = process.env) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', env })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) accept()
      else reject(new Error('Proceso terminó con ' + (code ?? signal)))
    })
  })
}
export function newRun() {
  let commit
  try {
    commit = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim()
  } catch {
    /* A worktree can have no commit yet. */
  }
  return {
    id:
      new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') +
      '-' +
      randomUUID().slice(0, 8),
    date: new Date().toISOString(),
    commit,
    environment:
      (process.env.CI ? 'CI · ' : 'Local · ') +
      process.platform +
      ' · ' +
      process.version,
    results: {},
  }
}
export async function execute(run, name, action, latest = true) {
  try {
    await action()
    run.results[name] = { status: 'Aprobado' }
  } catch (error) {
    run.results[name] = {
      status: error.code === 'K6_UNAVAILABLE' ? 'Omitido' : 'Fallido',
      note: error.message,
    }
    console.error(name, error)
  } finally {
    await save(run, latest)
  }
  return run.results[name].status === 'Aprobado'
}
