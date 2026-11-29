import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

function scan(paths: string[]) {
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/dependency-cruiser/bin/dependency-cruise.mjs',
      '--config',
      '.dependency-cruiser.cjs',
      '--output-type',
      'err-long',
      ...paths,
    ],
    { encoding: 'utf8' },
  )
  if (result.error) throw result.error
  return { exit: result.status, output: result.stdout + result.stderr }
}

describe('límites hexagonales', () => {
  it('valida dependencias de producción', () => {
    const { exit, output } = scan([
      'apps/api/src',
      'apps/web/src',
      'apps/provider-simulator/src',
      'packages/core/src',
      'packages/adapters/src',
      'packages/contracts/src',
    ])
    expect(output).toMatch(/no dependency violations found/i)
    expect(exit).toBe(0)
  })
  it('detecta un import de aplicación desde dominio en una fixture aislada', () => {
    const { exit, output } = scan(['tests/architecture/fixtures/core'])
    expect(exit).toBe(1)
    expect(output).toContain('domain-depends-only-on-domain')
    expect(output).toContain('/domain/invalid.ts')
    expect(output).toContain('/application/invalid-dependency.ts')
  })
})
