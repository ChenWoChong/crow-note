// Keep recently used items within a byte budget. Oversized documents can be
// opened normally without evicting every small preview on the way in.
export class ByteCache<K, V> {
  private entries = new Map<K, { value: V, bytes: number }>()
  private used = 0
  private limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  get(key: K) {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: K, value: V, bytes: number) {
    this.delete(key)
    if (bytes > this.limit) return
    while (this.used + bytes > this.limit) this.delete(this.entries.keys().next().value!)
    this.entries.set(key, { value, bytes })
    this.used += bytes
  }

  delete(key: K) {
    const old = this.entries.get(key)
    if (old) this.used -= old.bytes
    this.entries.delete(key)
  }
}
