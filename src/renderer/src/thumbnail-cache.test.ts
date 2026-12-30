import { describe, expect, it, vi } from 'vitest'
import { ThumbnailCache } from './thumbnail-cache'

function setUp(options = { limit: 2, parallel: 1 }) {
  const finish = new Map<string, (ok: boolean) => void>()
  const started: string[] = []
  const load = (id: string) =>
    new Promise<string>((resolve, reject) => {
      started.push(id)
      finish.set(id, (ok) => (ok ? resolve(`url-${id}`) : reject(new Error('damaged'))))
    })
  const release = vi.fn()
  const cache = new ThumbnailCache(load, release, options)
  const done = async (id: string, ok = true) => {
    finish.get(id)?.(ok)
    await new Promise((resolve) => setTimeout(resolve))
  }
  return { cache, started, release, done }
}

describe('ThumbnailCache', () => {
  it('makes a few at a time, newest first, and drops what scrolled away', async () => {
    const { cache, started, done } = setUp()
    cache.request('a', () => undefined)
    const cancelB = cache.request('b', () => undefined)
    cache.request('c', () => undefined)
    cache.request('d', () => undefined)
    expect(started).toEqual(['a'])
    cancelB()
    await done('a')
    await done('d')
    await done('c')
    expect(started).toEqual(['a', 'd', 'c'])
  })

  it('makes a thumbnail only once, and tells everyone who asked', async () => {
    const { cache, started, done } = setUp()
    const listeners = [vi.fn(), vi.fn(), vi.fn()] as const
    cache.request('a', listeners[0])
    cache.request('a', listeners[1])
    await done('a')
    cache.request('a', listeners[2])
    expect(started).toEqual(['a'])
    for (const listener of listeners) expect(listener).toHaveBeenCalledExactlyOnceWith('url-a')
    expect(cache.peek('a')).toBe('url-a')
  })

  it('forgets the oldest ones over the limit, but never one on screen', async () => {
    const { cache, release, done } = setUp()
    cache.request('visible', () => undefined)
    await done('visible')
    for (const id of ['a', 'b', 'c']) {
      const cancel = cache.request(id, () => undefined)
      await done(id)
      cancel()
    }
    expect(release.mock.calls.flat()).toEqual(['url-a', 'url-b'])
    expect(cache.peek('visible')).toBe('url-visible')
    expect(cache.peek('c')).toBe('url-c')
  })

  it('goes on after a damaged photo', async () => {
    const { cache, started, done } = setUp()
    const onReady = vi.fn()
    cache.request('a', onReady)
    cache.request('b', () => undefined)
    await done('a', false)
    expect(onReady).toHaveBeenCalledWith(undefined)
    expect(started).toEqual(['a', 'b'])
  })
})
