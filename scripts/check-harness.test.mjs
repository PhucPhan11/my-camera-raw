import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkHarness, openRepo } from './check-harness.mjs'

const AGENTS = `# Guide

| Path | Contents |
| --- | --- |
| \`src/shared\` | Shared code, see \`src/shared/api.ts\` and \`api.ts\` |

Run \`npm run lint\` and \`npm test\`. Output goes to \`out/\`.

See [the notes](docs/failures/gps.md) and [the web](https://example.com/a).

## IPC calls

- \`openXmp\`: opens a file

## Next
`

const FILES = {
  'AGENTS.md': AGENTS,
  'package.json': '{ "scripts": { "lint": "eslint .", "test": "vitest" } }',
  'src/shared/api.ts': "export const IPC = {\n  openXmp: 'xmp:open'\n} as const\n",
  'docs/failures/gps.md': '# GPS\n\n## Detection\n\nRun exiftool.\n'
}

/** Checks the example files after applying changes. `undefined` removes a file. */
function check(changes = {}) {
  const files = Object.fromEntries(
    Object.entries({ ...FILES, ...changes }).filter(([, content]) => content !== undefined)
  )
  return checkHarness({
    files: Object.keys(files),
    read: (file) => files[file],
    isIgnored: (path) => path === 'out'
  })
}

const agentsWith = (text) => ({ 'AGENTS.md': `${AGENTS}\n${text}\n` })
const LAST_LINE = AGENTS.split('\n').length + 1

describe('openRepo', () => {
  const repo = openRepo(resolve(import.meta.dirname, '..'))

  it('lists files that can be committed, and no ignored ones', () => {
    expect(repo.files).toContain('src/shared/api.ts')
    expect(repo.files.some((file) => file.startsWith('node_modules/'))).toBe(false)
  })

  it('knows which paths git ignores, whether or not they exist', () => {
    expect(repo.isIgnored('graphify-out')).toBe(true)
    expect(repo.isIgnored('graphify-out/graph.json')).toBe(true)
    expect(repo.isIgnored('.claude/settings.local.json')).toBe(true)
    expect(repo.isIgnored('src/gone.ts')).toBe(false)
  })
})

describe('checkHarness', () => {
  it('accepts docs that match the code', () => {
    expect(check()).toEqual([])
  })

  // It starts several Git processes, which can be slow on a busy computer.
  it('accepts this repository', { timeout: 30_000 }, () => {
    expect(checkHarness(openRepo(resolve(import.meta.dirname, '..')))).toEqual([])
  })

  it.each([
    ['a missing path', 'See `src/shared/gone.ts`.', '"src/shared/gone.ts" does not exist'],
    ['a missing folder', 'See `tests/unit/`.', '"tests/unit/" does not exist'],
    ['a missing file name', 'See `gone.ts`.', '"gone.ts" does not exist'],
    ['a path with the wrong case', 'See `src/shared/API.ts`.', 'does not exist'],
    ['a broken link', 'See [this](docs/gone.md#part).', 'The link to "docs/gone.md#part"'],
    ['an unknown npm script', 'Run `npm run gone`.', '"npm run gone" is not a script']
  ])('reports %s with its line', (_case, text, message) => {
    expect(check(agentsWith(text))).toEqual([
      { file: 'AGENTS.md', line: LAST_LINE, message: expect.stringContaining(message) }
    ])
  })

  it('checks npm commands inside code blocks', () => {
    expect(check(agentsWith('```sh\nnpm run gone\n```'))).toHaveLength(1)
  })

  it('reports npm test when the script is removed', () => {
    const problems = check({ 'package.json': '{ "scripts": { "lint": "" } }' })
    expect(problems).toHaveLength(1)
    expect(problems[0].message).toContain('"npm test" is not a script')
  })

  it.each([
    '`@xmldom/xmldom`',
    '`origin/main`',
    '`src/**/*.ts`',
    '`window.api`',
    '`feat/<number>-name`',
    '`src/shared/api.ts:3`'
  ])('does not mistake %s for a missing file', (text) => {
    expect(check(agentsWith(text))).toEqual([])
  })

  it('reports a source folder that is not described', () => {
    expect(check({ 'src/worker/index.ts': '' })).toEqual([
      { file: 'AGENTS.md', line: 1, message: expect.stringContaining('`src/worker`') }
    ])
  })

  it('reports an IPC call that is not listed', () => {
    const api = "export const IPC = {\n  openXmp: 'xmp:open',\n  save: 'xmp:save'\n} as const\n"
    expect(check({ 'src/shared/api.ts': api })).toEqual([
      { file: 'AGENTS.md', line: 11, message: expect.stringContaining('`save`') }
    ])
  })

  it('reports a listed IPC call that does not exist', () => {
    const agents = AGENTS.replace('## Next', '- `gone`: old call\n\n## Next')
    expect(check({ 'AGENTS.md': agents })).toEqual([
      { file: 'AGENTS.md', line: 15, message: expect.stringContaining('`gone`') }
    ])
  })

  it('reports when the IPC object cannot be found', () => {
    expect(check({ 'src/shared/api.ts': 'export {}' })[0].file).toBe('src/shared/api.ts')
  })

  it.each([
    ['missing', '# GPS\n'],
    ['empty', '# GPS\n\n## Detection\n\n## Evidence\n\nText\n'],
    ['empty at the end', '# GPS\n\n## Detection\n']
  ])('reports a failure note whose Detection section is %s', (_case, note) => {
    expect(check({ 'docs/failures/gps.md': note })).toEqual([
      { file: 'docs/failures/gps.md', line: 1, message: expect.stringContaining('Detection') }
    ])
  })

  // Built from parts so that this file does not contain local paths itself.
  it.each([
    ['C:', 'Users', 'me'].join('\\'),
    ['d:', 'work', 'app'].join('/'),
    ['', 'Users', 'me', 'app'].join('/'),
    ['', 'home', 'me', 'app'].join('/')
  ])('reports the local path %s', (path) => {
    const problems = check({ 'scripts/tool.mjs': `// first\nconst x = '${path}'\n` })
    expect(problems).toEqual([
      { file: 'scripts/tool.mjs', line: 2, message: expect.stringContaining("someone's computer") }
    ])
  })

  it('reports every source folder and IPC call when AGENTS.md is missing', () => {
    expect(check({ 'AGENTS.md': undefined })).toHaveLength(2)
  })
})
