// Faithful JSON snapshots: neither reads nor writes retain references to client objects.
export function createStore() {
  const blobs = new Map()
  let version = 0
  return {
    async getWithMetadata(key) {
      const blob = blobs.get(key)
      return blob ? { data: JSON.parse(blob.json), etag: blob.etag } : null
    },
    async setJSON(key, data, { onlyIfNew, onlyIfMatch } = {}) {
      const current = blobs.get(key)
      if ((onlyIfNew && current) || (onlyIfMatch !== undefined && current?.etag !== onlyIfMatch)) {
        return { modified: false }
      }
      const etag = '"' + ++version + '"'
      blobs.set(key, { json: JSON.stringify(data), etag })
      return { modified: true, etag }
    },
  }
}
