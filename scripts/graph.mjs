// Sets up, refreshes and checks the local graphify knowledge graph in graphify-out/.
// The graph is optional and never committed. See "Knowledge graph" in AGENTS.md.
//
// graphify has its own git hooks and its own record of file hashes. They are not used here: if a
// file is edited while graphify runs, it can record the new hash for the old content, and from
// then on it reports the file as up to date. See docs/failures/graph-refresh-race.md.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

/** The graphify version these scripts were written for and tested with. */
export const TESTED_VERSION = '0.9.124'

const ROOT = resolve(import.meta.dirname, '..')
const OUTPUT = resolve(ROOT, 'graphify-out')
const GRAPH = resolve(OUTPUT, 'graph.json')
/** Hashes of the code files that the graph was built from. Missing while a refresh runs. */
const SNAPSHOT = resolve(OUTPUT, 'code-snapshot.json')
const LOCK = resolve(OUTPUT, 'refresh.lock')
const LOG = resolve(OUTPUT, 'refresh.log')
const CLAUDE_SETTINGS = resolve(ROOT, '.claude/settings.local.json')

const GIT_HOOKS = ['post-commit', 'post-checkout', 'post-merge', 'post-rewrite']
const HOOK_START = '# my-camera-raw graph refresh: start'
const HOOK_END = '# my-camera-raw graph refresh: end'
const HOOK_BLOCK = `${HOOK_START}
# Added by "npm run graph:setup". It does nothing if there is no graph.
if [ -f scripts/graph.mjs ] && [ -f graphify-out/graph.json ]; then
  node scripts/graph.mjs background || true
fi
${HOOK_END}
`

const MAX_ATTEMPTS = 3
const LOCK_WAIT_SECONDS = 90

/**
 * Compares code files with the snapshot of the ones in the graph. Both map paths to hashes.
 *
 * @param {Record<string, string>} current
 * @param {Record<string, string>} snapshot
 */
export function findStaleFiles(current, snapshot) {
  return {
    added: Object.keys(current).filter((path) => !(path in snapshot)),
    changed: Object.keys(current).filter(
      (path) => path in snapshot && current[path] !== snapshot[path]
    ),
    deleted: Object.keys(snapshot).filter((path) => !(path in current))
  }
}

const isSame = (a, b) => Object.values(findStaleFiles(a, b)).every((paths) => paths.length === 0)

/** Adds the refresh to a git hook, or updates it there, keeping the rest of the hook. */
export function addHookBlock(hook) {
  const start = hook.indexOf(HOOK_START)
  const end = hook.indexOf(HOOK_END)
  if (start !== -1 && end !== -1) {
    return hook.slice(0, start) + HOOK_BLOCK + hook.slice(end + HOOK_END.length).replace(/^\n/, '')
  }
  const existing = hook || '#!/bin/sh\n'
  return `${existing}${existing.endsWith('\n') ? '' : '\n'}${HOOK_BLOCK}`
}

/** Adds graphify's Claude Code hooks to local settings, keeping everything else in them. */
export function addClaudeHooks(settings) {
  const guard = (matcher, kind) => ({
    matcher,
    hooks: [{ type: 'command', command: `graphify hook-guard ${kind}`, timeout: 10 }]
  })
  const others = (groups = []) =>
    groups
      .map((group) => ({
        ...group,
        hooks: group.hooks.filter(({ command }) => !command?.includes('graphify hook-guard'))
      }))
      .filter((group) => group.hooks.length > 0)

  const hooks = settings.hooks ?? {}
  return {
    ...settings,
    hooks: {
      ...hooks,
      PreToolUse: [
        ...others(hooks.PreToolUse),
        guard('Bash|Grep', 'search'),
        guard('Read|Glob', 'read')
      ],
      SessionStart: [...others(hooks.SessionStart), guard('compact', 'compact')]
    }
  }
}

async function setup() {
  const version = graphifyVersion()
  if (version !== TESTED_VERSION) {
    console.log(`Note: graphify ${version} is installed; tested with ${TESTED_VERSION}.`)
  }
  // Read this first: if the file is invalid, stop before changing anything.
  const settings = existsSync(CLAUDE_SETTINGS) ? readJson(CLAUDE_SETTINGS) : {}

  await update()

  const hooksFolder = resolve(ROOT, git('rev-parse', '--git-path', 'hooks').trim())
  mkdirSync(hooksFolder, { recursive: true })
  for (const name of GIT_HOOKS) {
    const path = resolve(hooksFolder, name)
    writeFileSync(path, addHookBlock(existsSync(path) ? readFileSync(path, 'utf8') : ''))
    chmodSync(path, 0o755)
  }

  mkdirSync(dirname(CLAUDE_SETTINGS), { recursive: true })
  writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(addClaudeHooks(settings), null, 2)}\n`)
  console.log('Git now refreshes the graph after commits, merges, rebases and checkouts.')
}

/** Builds the graph, after waiting for a refresh that is already running. */
async function update() {
  graphifyVersion()
  for (let waited = 0; !takeLock(); waited++) {
    if (waited === 0) console.log('Waiting for the refresh that is already running…')
    if (waited >= LOCK_WAIT_SECONDS) throw new Error('The other refresh did not finish. Try again.')
    await sleep(1000)
  }
  build()
}

/** Called by the git hooks. Leaves all the work to a separate process, so git does not wait. */
function background() {
  const log = openSync(LOG, 'w')
  spawn(process.execPath, [import.meta.filename, 'refresh'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
    env: withoutGitVariables()
  }).unref()
}

/** The background work. A refresh that is already running will notice the new changes itself. */
function refresh() {
  if (takeLock()) build()
}

/** Builds until the code stays the same from start to end, so the snapshot is always true. */
function build() {
  try {
    let before = hashCode()
    if (isCurrent(before)) {
      console.log('The graph is already current.')
      return
    }
    rmSync(SNAPSHOT, { force: true })
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      // "--force" reads every file again, instead of trusting graphify's own record.
      runGraphify('update', '.', '--force')
      const after = hashCode()
      if (isSame(before, after)) {
        writeFileSync(SNAPSHOT, `${JSON.stringify(after, null, 2)}\n`)
        console.log('The graph is current.')
        return
      }
      before = after
    }
    throw new Error('The code kept changing during the refresh. Run "npm run graph" again later.')
  } finally {
    rmSync(LOCK, { force: true })
  }
}

function status() {
  if (isCurrent()) {
    console.log('Current: the graph matches the code.')
    return
  }
  process.exitCode = 1
  if (isLocked()) {
    console.log('Refreshing: a refresh is running. Check again in a few seconds.')
  } else if (!existsSync(GRAPH)) {
    console.log(
      'Missing: there is no graph. Run "npm run graph:setup", or search the code instead.'
    )
  } else if (!existsSync(SNAPSHOT)) {
    console.log('Unknown: the last refresh did not finish. Run "npm run graph".')
  } else {
    const { added, changed, deleted } = findStaleFiles(hashCode(), readJson(SNAPSHOT))
    console.log('Stale: these files differ from the graph. Run "npm run graph".')
    for (const path of added) console.log(`  new      ${path}`)
    for (const path of changed) console.log(`  changed  ${path}`)
    for (const path of deleted) console.log(`  deleted  ${path}`)
  }
}

function isCurrent(code = hashCode()) {
  return existsSync(GRAPH) && existsSync(SNAPSHOT) && isSame(code, readJson(SNAPSHOT))
}

/** Hashes the code files that are, or could be, committed. */
function hashCode() {
  const paths = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter((path) => /\.(?:ts|tsx|mjs|js)$/.test(path) && existsSync(resolve(ROOT, path)))
  return Object.fromEntries(
    paths.map((path) => {
      const content = readFileSync(resolve(ROOT, path))
      return [path, createHash('sha256').update(content).digest('hex')]
    })
  )
}

function takeLock() {
  if (isLocked()) return false
  mkdirSync(OUTPUT, { recursive: true })
  rmSync(LOCK, { force: true })
  try {
    writeFileSync(LOCK, String(process.pid), { flag: 'wx' })
    return true
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  }
}

/** Whether a refresh is running. A lock left behind by a stopped process does not count. */
function isLocked() {
  try {
    process.kill(Number(readFileSync(LOCK, 'utf8')) || Number.NaN, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function graphifyVersion() {
  const { status, stdout } = spawnSync('graphify', ['--version'], {
    encoding: 'utf8',
    windowsHide: true
  })
  if (status !== 0) {
    throw new Error(
      `graphify is not installed. Install it with "uv tool install graphifyy==${TESTED_VERSION}", ` +
        'then try again. It is optional: everything else works without it.'
    )
  }
  return stdout.trim().replace(/^graphify\s+/, '')
}

function runGraphify(...args) {
  const { status } = spawnSync('graphify', args, {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    // A fixed seed keeps the grouping of files the same between runs.
    env: { ...withoutGitVariables(), PYTHONHASHSEED: '0', GRAPHIFY_NO_TIPS: '1' }
  })
  if (status !== 0) throw new Error(`"graphify ${args.join(' ')}" failed.`)
}

function git(...args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
    env: withoutGitVariables()
  })
}

/** Git sets variables such as GIT_INDEX_FILE for hooks. They are wrong once the hook ends. */
function withoutGitVariables() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/.test(name)))
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error(`Cannot read ${path}: ${error.message}`, { cause: error })
  }
}

if (process.argv[1] === import.meta.filename) {
  const command = { setup, update, status, background, refresh }[process.argv[2]]
  try {
    if (!command) throw new Error('Usage: node scripts/graph.mjs <setup|update|status>')
    await command()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
