const core = '^(?:packages/core/src|tests/architecture/fixtures/core)'
const domain = core + '/domain'
const application = core + '/application'
const boundary = (name, from, allowed) => ({
  name,
  severity: 'error',
  from: { path: from },
  to: { pathNot: allowed },
})
module.exports = {
  forbidden: [
    {
      name: 'production-cannot-import-tests',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^tests/' },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'no-unresolved',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    boundary('domain-depends-only-on-domain', domain, domain),
    boundary(
      'application-depends-only-on-core',
      application,
      core + '/(?:domain|application)',
    ),
    boundary('core-index-stays-in-core', '^packages/core/src/index.ts$', core),
    boundary(
      'web-is-an-http-client',
      '^apps/web/src',
      '^(apps/web/src|packages/contracts/src|node_modules/(react|react-dom)/)',
    ),
    boundary(
      'adapters-use-ports-and-contracts',
      '^packages/adapters/src',
      '^(packages/(adapters|core|contracts)/src|node:sqlite$|sqlite$)',
    ),
    boundary(
      'simulator-has-its-own-contract',
      '^apps/provider-simulator/src',
      '^(apps/provider-simulator/src|packages/contracts/src|node_modules/fastify/|(?:node:)?(?:crypto|sqlite|timers/promises|fs|path)$)',
    ),
    boundary(
      'contracts-are-transport-only',
      '^packages/contracts/src',
      '^(packages/contracts/src|(?:packages/contracts/)?node_modules/zod/)',
    ),
    {
      name: 'only-composition-wires-adapters',
      severity: 'error',
      from: { path: '^apps/api/src', pathNot: '/composition.ts$' },
      to: { path: '^packages/adapters/src' },
    },
    {
      name: 'api-cannot-import-other-apps',
      severity: 'error',
      from: { path: '^apps/api/src' },
      to: { path: '^apps/(web|provider-simulator)/' },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    doNotFollow: { path: '(?:^|/)node_modules/' },
    exclude: { path: '\\.(?:css|html)$' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default'],
    },
  },
}
