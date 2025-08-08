export function randomId(): string {
  // Prefer Web Crypto API if available
  const g: any = (typeof globalThis !== "undefined" ? globalThis : {}) as any
  const cryptoObj: any = g.crypto || g.msCrypto

  if (cryptoObj?.randomUUID) {
    return cryptoObj.randomUUID()
  }

  // Fallback: UUIDv4 using getRandomValues if present
  const getRandomValues: ((arr: Uint8Array) => Uint8Array) | undefined = cryptoObj?.getRandomValues?.bind(cryptoObj)
  if (getRandomValues) {
    const bytes = new Uint8Array(16)
    getRandomValues(bytes)
    // Per RFC 4122 v4
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")
    return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}`
  }

  // Last-resort fallback (not cryptographically strong)
  const rnd = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1)
  return `${rnd()}${rnd()}-${rnd()}-${rnd()}-${rnd()}-${rnd()}${rnd()}${rnd()}`
}

