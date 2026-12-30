type Listener = (url: string | undefined) => void

interface Options {
  /** How many thumbnails to keep. Those on screen are always kept. */
  limit: number
  /** How many to make at the same time. */
  parallel: number
}

/**
 * Makes thumbnails a few at a time and keeps the most recent ones. The newest request goes first,
 * because it is for what is on screen now. Requests for photos that scrolled away are dropped.
 */
export class ThumbnailCache {
  /** Oldest first. `undefined` means that the photo has no usable preview. */
  private readonly ready = new Map<string, string | undefined>()
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly waiting = new Set<string>()
  private readonly running = new Set<string>()

  constructor(
    private readonly load: (id: string) => Promise<string>,
    private readonly release: (url: string) => void,
    private readonly options: Options
  ) {}

  /** The thumbnail, if it is ready now. */
  peek(id: string): string | undefined {
    return this.ready.get(id)
  }

  /** Calls `onReady` with the thumbnail, and returns a function that ends the request. */
  request(id: string, onReady: Listener): () => void {
    const listeners = this.listeners.get(id) ?? new Set()
    this.listeners.set(id, listeners.add(onReady))

    if (this.ready.has(id)) {
      const url = this.ready.get(id)
      this.keep(id, url)
      onReady(url)
    } else if (!this.running.has(id)) {
      this.waiting.delete(id)
      this.waiting.add(id)
      this.start()
    }
    return () => {
      listeners.delete(onReady)
      if (listeners.size > 0) return
      if (this.listeners.get(id) === listeners) this.listeners.delete(id)
      this.waiting.delete(id)
      this.evict()
    }
  }

  private start(): void {
    while (this.running.size < this.options.parallel) {
      const id = [...this.waiting].at(-1)
      if (id === undefined) return
      this.waiting.delete(id)
      this.running.add(id)
      void this.load(id)
        .catch(() => undefined)
        .then((url) => {
          this.running.delete(id)
          this.keep(id, url)
          for (const listener of this.listeners.get(id) ?? []) listener(url)
          this.evict()
          this.start()
        })
    }
  }

  /** Marks a thumbnail as the most recent one. */
  private keep(id: string, url: string | undefined): void {
    this.ready.delete(id)
    this.ready.set(id, url)
  }

  private evict(): void {
    for (const [id, url] of this.ready) {
      if (this.ready.size <= this.options.limit) return
      if (this.listeners.has(id)) continue
      this.ready.delete(id)
      if (url !== undefined) this.release(url)
    }
  }
}
