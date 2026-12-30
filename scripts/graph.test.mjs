import { describe, expect, it } from 'vitest'
import { addClaudeHooks, addHookBlock, findStaleFiles } from './graph.mjs'

describe('findStaleFiles', () => {
  const snapshot = { 'src/a.ts': '1', 'src/b.ts': '2' }

  it('finds nothing when the code matches', () => {
    expect(findStaleFiles({ ...snapshot }, snapshot)).toEqual({
      added: [],
      changed: [],
      deleted: []
    })
  })

  it('finds new, changed and deleted files', () => {
    expect(findStaleFiles({ 'src/a.ts': 'edited', 'src/c.ts': '3' }, snapshot)).toEqual({
      added: ['src/c.ts'],
      changed: ['src/a.ts'],
      deleted: ['src/b.ts']
    })
  })
})

describe('addHookBlock', () => {
  it('creates a hook', () => {
    expect(addHookBlock('')).toMatch(/^#!\/bin\/sh\n# my-camera-raw graph refresh: start\n/)
  })

  it('keeps an existing hook, even without a final line break', () => {
    const hook = '#!/bin/sh\ngit lfs post-commit "$@"'
    expect(addHookBlock(hook).startsWith(`${hook}\n# my-camera-raw`)).toBe(true)
  })

  it('changes nothing the second time, and keeps what comes after it', () => {
    const once = `${addHookBlock('#!/bin/sh\necho before\n')}echo after\n`
    expect(addHookBlock(once)).toBe(once)
  })
})

describe('addClaudeHooks', () => {
  it('adds the hooks to empty settings', () => {
    const { hooks } = addClaudeHooks({})
    expect(hooks.PreToolUse.map((group) => group.matcher)).toEqual(['Bash|Grep', 'Read|Glob'])
    expect(hooks.SessionStart.map((group) => group.matcher)).toEqual(['compact'])
  })

  it('changes nothing the second time', () => {
    const once = addClaudeHooks({})
    expect(addClaudeHooks(once)).toEqual(once)
  })

  it('keeps other settings and hooks', () => {
    const own = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi' }] }
    const stop = [{ hooks: [{ type: 'command', command: 'echo bye' }] }]
    const settings = {
      permissions: { allow: ['Bash(npm test)'] },
      hooks: { PreToolUse: [own], Stop: stop }
    }
    const result = addClaudeHooks(settings)
    expect(result.permissions).toEqual(settings.permissions)
    expect(result.hooks.Stop).toEqual(stop)
    expect(result.hooks.PreToolUse[0]).toEqual(own)
    expect(result.hooks.PreToolUse).toHaveLength(3)
  })
})
