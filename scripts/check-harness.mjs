// Fails when the docs that guide AI tools and contributors no longer match the code.
// Run with `npm run check:harness`. It checks facts only, not whether explanations are right.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import process from 'node:process'

const AGENTS = 'AGENTS.md'
const API = 'src/shared/api.ts'

/** Paths starting with these are checked even if the whole folder is gone. */
const KNOWN_FOLDERS = ['src', 'tests', 'scripts', 'docs', 'example', '.github', '.claude']
const FILE_NAME = /^[\w.-]+\.(?:md|ts|tsx|mjs|js|json|yml|css|html|xmp|arw)$/i
const LOCAL_PATH = /(?<![A-Za-z])[A-Za-z]:[\\/]|\/(?:Users|home)\/[\w.-]+/

const isDoc = (file) => /^[^/]+\.md$/.test(file) || /^(?:docs|\.github)\/.+\.md$/.test(file)
const isHarnessFile = (file) => isDoc(file) || /^(?:scripts|\.github|\.claude)\//.test(file)

/**
 * @typedef {object} Repo
 * @property {string[]} files Paths of the files that are, or could be, committed.
 * @property {(file: string) => string} read
 * @property {(path: string) => boolean} isIgnored Whether git ignores the path.
 *
 * @typedef {{ file: string, line: number, message: string }} Problem
 */

/** @param {Repo} repo @returns {Problem[]} */
export function checkHarness(repo) {
  return [
    ...checkReferences(repo),
    ...checkSourceFolders(repo),
    ...checkIpcCalls(repo),
    ...checkFailureNotes(repo),
    ...checkLocalPaths(repo)
  ]
}

/** Links, file paths and npm commands in the docs must exist. */
function checkReferences({ files, read, isIgnored }) {
  const paths = new Set(files.flatMap(withParents))
  const names = new Set(files.map((file) => posix.basename(file)))
  const roots = new Set([...KNOWN_FOLDERS, ...files.map((file) => file.split('/')[0])])
  const scripts = new Set(Object.keys(JSON.parse(read('package.json')).scripts ?? {}))
  const exists = (path) => paths.has(path) || isIgnored(path)
  const problems = []

  for (const file of files.filter(isDoc)) {
    forEachLine(read(file), (text, line, isFenced) => {
      const report = (message) => problems.push({ file, line, message })

      for (const [, script] of text.matchAll(/\bnpm run ([\w:-]+)/g)) {
        if (!scripts.has(script)) {
          report(`"npm run ${script}" is not a script in package.json. Update the command.`)
        }
      }
      for (const [, script] of text.matchAll(/\bnpm (test|start)\b/g)) {
        if (!scripts.has(script)) {
          report(`"npm ${script}" is not a script in package.json. Update the command.`)
        }
      }
      if (isFenced) return

      for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:[a-z]+:|#)/i.test(target)) continue
        const path = posix.join(posix.dirname(file), target.replace(/#.*$/, ''))
        if (!exists(path.replace(/\/$/, ''))) {
          report(`The link to "${target}" leads nowhere. Fix or remove it.`)
        }
      }
      for (const [, code] of text.matchAll(/`([^`]+)`/g)) {
        const path = code.replace(/:\d+$/, '').replace(/\/$/, '')
        if (/[\s*<>{}]/.test(path)) continue
        const isPath = path.includes('/') && roots.has(path.split('/')[0])
        const isMissing = isPath
          ? !exists(path)
          : FILE_NAME.test(path) && !names.has(path) && !isIgnored(path)
        if (isMissing) {
          report(`"${code}" does not exist. Update the path, or remove the mention.`)
        }
      }
    })
  }
  return problems
}

/** Every folder directly under src/ must be described in AGENTS.md. */
function checkSourceFolders({ files, read }) {
  const folders = new Set(files.flatMap((file) => /^src\/[^/]+(?=\/)/.exec(file) ?? []))
  const agents = files.includes(AGENTS) ? read(AGENTS) : ''
  return [...folders]
    .filter((folder) => !agents.includes(`\`${folder}\``))
    .map((folder) => ({
      file: AGENTS,
      line: 1,
      message: `\`${folder}\` is not described. Add a row for it to the project layout.`
    }))
}

/** The list under the "IPC calls" heading must match the IPC object in the code. */
function checkIpcCalls({ files, read }) {
  if (!files.includes(API)) return []
  const source = /export const IPC = \{([^}]*)\}/.exec(read(API))
  if (!source) {
    const message = 'Cannot find "export const IPC = {…}". Update scripts/check-harness.mjs.'
    return [{ file: API, line: 1, message }]
  }
  const actual = new Set([...source[1].matchAll(/^\s*(\w+):/gm)].map(([, name]) => name))

  const documented = new Map()
  let headingLine = 1
  let isInSection = false
  forEachLine(files.includes(AGENTS) ? read(AGENTS) : '', (text, line, isFenced) => {
    if (!isFenced && /^#+ /.test(text)) {
      isInSection = /^#+ IPC calls\s*$/.test(text)
      if (isInSection) headingLine = line
    }
    const name = isInSection && /^[-*] `(\w+)`/.exec(text)?.[1]
    if (name) documented.set(name, line)
  })

  return [
    ...[...actual]
      .filter((name) => !documented.has(name))
      .map((name) => ({
        file: AGENTS,
        line: headingLine,
        message: `The IPC call \`${name}\` from ${API} is not listed. Add it under "IPC calls".`
      })),
    ...[...documented]
      .filter(([name]) => !actual.has(name))
      .map(([name, line]) => ({
        file: AGENTS,
        line,
        message: `The IPC call \`${name}\` is not in ${API}. Remove or rename it.`
      }))
  ]
}

/** Every failure note must say how the failure is detected. */
function checkFailureNotes({ files, read }) {
  return files
    .filter((file) => /^docs\/failures\/.+\.md$/.test(file))
    .filter((file) => !/^## Detection[ \t]*\n+(?!#)\S/m.test(read(file).replaceAll('\r\n', '\n')))
    .map((file) => ({
      file,
      line: 1,
      message: 'There is no "## Detection" section with text. Say how this failure is noticed.'
    }))
}

/** This repository is public, so paths from someone's computer must not be committed. */
function checkLocalPaths({ files, read }) {
  const problems = []
  for (const file of files.filter(isHarnessFile)) {
    forEachLine(read(file), (text, line) => {
      const match = LOCAL_PATH.exec(text)
      if (match) {
        const message = `"${match[0]}…" is a path from someone's computer. Use a relative path.`
        problems.push({ file, line, message })
      }
    })
  }
  return problems
}

function withParents(file) {
  const parts = file.split('/')
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'))
}

/** Calls back with each line, its number from 1, and whether it is in a fenced code block. */
function forEachLine(content, callback) {
  let isFenced = false
  content.split(/\r?\n/).forEach((text, index) => {
    const isFence = /^\s*```/.test(text)
    callback(text, index + 1, isFenced || isFence)
    if (isFence) isFenced = !isFenced
  })
}

/** @returns {Repo} */
export function openRepo(root) {
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const list = (...args) =>
    git('ls-files', '-z', ...args)
      .split('\0')
      .filter(Boolean)
  const deleted = new Set(list('--deleted'))

  return {
    files: list('--cached', '--others', '--exclude-standard').filter((file) => !deleted.has(file)),
    read: (file) => readFileSync(resolve(root, file), 'utf8'),
    // The second form matches rules for folders that do not exist yet, such as "out/".
    isIgnored: (path) =>
      [path, `${path}/`].some((form) => {
        try {
          git('check-ignore', '--quiet', '--', form)
          return true
        } catch {
          return false
        }
      })
  }
}

if (process.argv[1] === import.meta.filename) {
  const problems = checkHarness(openRepo(resolve(import.meta.dirname, '..')))
  for (const { file, line, message } of problems) console.error(`${file}:${line}  ${message}`)
  if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s): the docs and the code do not match.`)
    process.exitCode = 1
  } else {
    console.log('The docs match the code.')
  }
}
