import { describe, expect, it } from 'vitest'
import { IPC } from './api'

describe('IPC channels', () => {
  it('uses a distinct channel name for each call', () => {
    const names = Object.values(IPC)
    expect(names.length).toBeGreaterThan(0)
    expect(new Set(names).size).toBe(names.length)
  })
})
