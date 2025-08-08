import {
  type DiagramElement,
  type CircleElement,
  type ConnectorElement,
  type RectElement,
  isNodeElement,
  getNodeCenter,
} from "./types"
import { randomId } from "./id"

type DetectOptions = {
  enableOCR?: boolean
  grid?: number
  blueMinB?: number
  blueDeltaRB?: number
  blueDeltaGB?: number
  minNodeArea?: number
  minCircleRadius?: number
  minCircularity?: number // 0..1
  minConnectorPoints?: number
  joinDistance?: number
}

type DetectResult = {
  elements: DiagramElement[]
}

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  let h = 0, s = 0, l = (max + min) / 2
  const d = max - min
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break
      case g: h = (b - r) / d + 2; break
      case b: h = (r - g) / d + 4; break
    }
    h /= 6
  }
  return { h: h * 360, s, l }
}
function isPastelNode(r: number, g: number, b: number) {
  const { h, s, l } = rgbToHsl(r, g, b)
  const pastel = l > 0.6 && s > 0.25
  const gRange = h >= 80 && h <= 150
  const pRange = (h >= 300 && h <= 360) || (h >= 0 && h <= 20)
  const uRange = h >= 250 && h <= 290
  return pastel && (gRange || pRange || uRange)
}
function isPinkRect(r: number, g: number, b: number) {
  const { h, s, l } = rgbToHsl(r, g, b)
  return l > 0.7 && s > 0.2 && (h < 20 || h > 340)
}

function loadImage(url: string, crossOrigin = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image()
    if (crossOrigin) im.crossOrigin = "anonymous"
    im.onload = () => resolve(im)
    im.onerror = (e) => reject(e)
    im.src = url
  })
}

async function readPixelsOrProxy(img: HTMLImageElement): Promise<{ w: number; h: number; data: ImageData; sourceImage: HTMLImageElement }> {
  try {
    const w = img.naturalWidth, h = img.naturalHeight
    const c = document.createElement("canvas"); c.width = w; c.height = h
    const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, w, h)
    return { w, h, data, sourceImage: img }
  } catch {
    const proxyUrl = `/api/image-proxy?url=${encodeURIComponent(img.src)}`
    const res = await fetch(proxyUrl, { cache: "no-store" })
    if (!res.ok) throw new Error(`Proxy failed ${res.status}`)
    const blob = await res.blob()
    const localUrl = URL.createObjectURL(blob)
    try {
      const safe = await loadImage(localUrl, true)
      const w = safe.naturalWidth, h = safe.naturalHeight
      const c = document.createElement("canvas"); c.width = w; c.height = h
      const ctx = c.getContext("2d")!; ctx.drawImage(safe, 0, 0)
      const data = ctx.getImageData(0, 0, w, h)
      return { w, h, data, sourceImage: safe }
    } finally {
      URL.revokeObjectURL(localUrl)
    }
  }
}

function makeBluePredicate(opts: DetectOptions) {
  const minB = opts.blueMinB ?? 150
  const dRB = opts.blueDeltaRB ?? 35
  const dGB = opts.blueDeltaGB ?? 25
  return (r: number, g: number, b: number) => b >= minB && b >= r + dRB && b >= g + dGB
}

export async function autoDetectFromImage(img: HTMLImageElement, opts: DetectOptions = {}): Promise<DetectResult> {
  const { w, h, data, sourceImage } = await readPixelsOrProxy(img)
  const px = data.data
  const isBlue = makeBluePredicate(opts)
  const areaMin = opts.minNodeArea ?? 220
  const rMin = opts.minCircleRadius ?? 12
  const circMin = opts.minCircularity ?? 0.7
  const minPts = opts.minConnectorPoints ?? 12
  const joinThr = opts.joinDistance ?? 8

  function idx(x: number, y: number) { return (y * w + x) * 4 }
  function inBounds(x: number, y: number) { return x >= 0 && x < w && y >= 0 && y < h }

  const elements: DiagramElement[] = []

  // 1) Node blobs -> circles
  const visited = new Uint8Array(w * h)
  function flood(x0: number, y0: number, predicate: (r: number, g: number, b: number) => boolean, limit = 200_000) {
    const stack: [number, number][] = [[x0, y0]]
    const pts: [number, number][] = []
    while (stack.length && pts.length < limit) {
      const [x, y] = stack.pop()!
      const pIndex = y * w + x
      if (!inBounds(x, y) || visited[pIndex]) continue
      const i = idx(x, y)
      const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
      if (a < 10 || !predicate(r, g, b)) continue
      visited[pIndex] = 1
      pts.push([x, y])
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
    }
    return pts
  }

  const circleCandidates: { cx: number; cy: number; r: number; area: number }[] = []
  for (let y0 = 0; y0 < h; y0 += 3) {
    for (let x0 = 0; x0 < w; x0 += 3) {
      const pIndex = y0 * w + x0
      if (visited[pIndex]) continue
      const i = idx(x0, y0)
      const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
      if (a < 10 || !isPastelNode(r, g, b)) continue
      const pts = flood(x0, y0, isPastelNode, 200_000)
      if (pts.length < areaMin) continue
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sumX = 0, sumY = 0
      for (const [x, y] of pts) {
        sumX += x; sumY += y
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
      const cx = Math.round(sumX / pts.length)
      const cy = Math.round(sumY / pts.length)
      const wbb = maxX - minX
      const hbb = maxY - minY
      const radius = Math.round(Math.max(wbb, hbb) / 2)
      const bboxArea = wbb * hbb + 1
      const circleArea = Math.PI * radius * radius
      const circularity = circleArea / bboxArea
      if (radius < rMin || circularity < circMin) continue
      circleCandidates.push({ cx, cy, r: radius, area: pts.length })
    }
  }

  // NMS with stricter overlap and containment checks
  circleCandidates.sort((a, b) => b.area - a.area)
  const taken = new Array(circleCandidates.length).fill(false)
  const kept: { cx: number; cy: number; r: number }[] = []
  for (let i = 0; i < circleCandidates.length; i++) {
    if (taken[i]) continue
    const a = circleCandidates[i]
    // Skip tiny circles early
    if (a.r < rMin) { taken[i] = true; continue }
    kept.push({ cx: a.cx, cy: a.cy, r: a.r })
    for (let j = i + 1; j < circleCandidates.length; j++) {
      if (taken[j]) continue
      const b = circleCandidates[j]
      const d = Math.hypot(a.cx - b.cx, a.cy - b.cy)
      // Consider overlap if centers are close compared to radii or one contains the other significantly
      const overlaps = d < Math.min(a.r, b.r) * 0.9 || (d + Math.min(a.r, b.r)) < Math.max(a.r, b.r) * 1.05
      if (overlaps) taken[j] = true
    }
  }
  for (const c of kept) {
    elements.push({
      id: randomId(),
      type: "circle",
      x: c.cx - c.r,
      y: c.cy - c.r,
      r: c.r,
      stroke: "#3b3b3b",
      fill: "rgba(255,255,255,0)",
    } as CircleElement)
  }

  // 2) Blue connectors
  const visitedBlue = new Uint8Array(w * h)
  function blueAt(x: number, y: number) {
    if (!inBounds(x, y)) return false
    const i = idx(x, y); const a = px[i + 3]
    if (a < 10) return false
    return isBlue(px[i], px[i + 1], px[i + 2])
  }
  const DIR8 = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
  function trace(x0: number, y0: number) {
    const pIndex = y0 * w + x0
    if (visitedBlue[pIndex] || !blueAt(x0, y0)) return null
    const path: { x: number; y: number }[] = []
    let cx = x0, cy = y0, prev: { x: number; y: number } | null = null
    while (true) {
      const i = cy * w + cx
      if (!inBounds(cx, cy) || visitedBlue[i] || !blueAt(cx, cy)) break
      visitedBlue[i] = 1
      path.push({ x: cx, y: cy })
      let next: { x: number; y: number } | null = null
      let bestTurn = Infinity
      for (let k = 0; k < DIR8.length; k++) {
        const nx = cx + DIR8[k][0], ny = cy + DIR8[k][1]
        if (!inBounds(nx, ny)) continue
        const j = ny * w + nx
        if (visitedBlue[j] || !blueAt(nx, ny)) continue
        if (!prev) { next = { x: nx, y: ny }; break }
        const vx1 = cx - prev.x, vy1 = cy - prev.y
        const vx2 = nx - cx, vy2 = ny - cy
        const dot = vx1 * vx2 + vy1 * vy2
        const n1 = Math.hypot(vx1, vy1) || 1
        const n2 = Math.hypot(vx2, vy2) || 1
        const turn = 1 - (dot / (n1 * n2))
        if (turn < bestTurn) { bestTurn = turn; next = { x: nx, y: ny } }
      }
      if (!next) break
      prev = { x: cx, y: cy }
      cx = next.x; cy = next.y
    }
    return path.length >= minPts ? path : null
  }
  // Helper: compute total path length
  function pathLength(path: { x: number; y: number }[]) {
    let L = 0
    for (let i = 1; i < path.length; i++) {
      const dx = path[i].x - path[i-1].x
      const dy = path[i].y - path[i-1].y
      L += Math.hypot(dx, dy)
    }
    return L
  }
  const polylines: { x: number; y: number }[][] = []
  for (let y0 = 0; y0 < h; y0 += 1) {
    for (let x0 = 0; x0 < w; x0 += 1) {
      const i = y0 * w + x0
      if (visitedBlue[i]) continue
      if (!blueAt(x0, y0)) continue
      const path = trace(x0, y0)
      if (path) {
        const simplified = simplifyRDP(path, 1.2)
        // Filter out short/noisy paths
        if (simplified.length >= 2 && pathLength(simplified) >= 40) {
          polylines.push(simplified)
        }
      }
    }
  }
  // join
  function dist(a: { x: number; y: number }, b: { x: number; y: number }) { return Math.hypot(a.x - b.x, a.y - b.y) }
  const joined: { x: number; y: number }[][] = []
  const used = new Set<number>()
  for (let i = 0; i < polylines.length; i++) {
    if (used.has(i)) continue
    let cur = polylines[i].slice()
    used.add(i)
    let changed = true
    while (changed) {
      changed = false
      for (let j = 0; j < polylines.length; j++) {
        if (used.has(j) || i === j) continue
        const a1 = cur[0], a2 = cur[cur.length - 1]
        const b1 = polylines[j][0], b2 = polylines[j][polylines[j].length - 1]
        if (dist(a2, b1) < joinThr) { cur = [...cur, ...polylines[j]]; used.add(j); changed = true; break }
        if (dist(a2, b2) < joinThr) { cur = [...cur, ...polylines[j].slice().reverse()]; used.add(j); changed = true; break }
        if (dist(a1, b2) < joinThr) { cur = [...polylines[j], ...cur]; used.add(j); changed = true; break }
        if (dist(a1, b1) < joinThr) { cur = [...polylines[j].slice().reverse(), ...cur]; used.add(j); changed = true; break }
      }
      if (cur.length >= minPts) joined.push(cur)
    }
    for (const pts of joined) {
      elements.push({ id: randomId(), type: "connector", points: pts, stroke: "#2563eb", strokeWidth: 2 } as ConnectorElement)
    }
  }

  // 3) Pink rectangles
  const scanned = new Uint8Array(w * h)
  function floodPink(x0: number, y0: number) {
    const stack: [number, number][] = [[x0, y0]]
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0
    while (stack.length) {
      const [x, y] = stack.pop()!
      const pIndex = y * w + x
      if (!inBounds(x, y) || scanned[pIndex]) continue
      const i = idx(x, y)
      const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
      if (a < 10 || !isPinkRect(r, g, b)) continue
      scanned[pIndex] = 1
      count++
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) stack.push([x + dx, y + dy])
    }
    if (count > 1000) {
      const wbb = maxX - minX, hbb = maxY - minY
      if (wbb > 40 && hbb > 40) {
        return {
          id: randomId(),
          type: "rect" as const,
          x: minX,
          y: minY,
          w: wbb,
          h: hbb,
          rx: 6,
          ry: 6,
          stroke: "#5f0f1f",
          fill: "rgba(255,255,255,0)",
        } as RectElement
      }
    }
    return null
  }
  for (let y0 = 0; y0 < h; y0 += 3) {
    for (let x0 = 0; x0 < w; x0 += 3) {
      const pIndex = y0 * w + x0
      if (scanned[pIndex]) continue
      const i = idx(x0, y0)
      const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
      if (a < 10 || !isPinkRect(r, g, b)) continue
      const rect = floodPink(x0, y0)
      if (rect) elements.push(rect)
    }
  }

  // 4) Anchor connectors to nearest nodes
  const nodes = elements.filter(isNodeElement)
  function closestNode(p: { x: number; y: number }) {
    let best: any = null, minD = Infinity
    for (const n of nodes) {
      const c = getNodeCenter(n as any)
      const d = Math.hypot(c.x - p.x, c.y - p.y)
      if (d < minD) { minD = d; best = n }
    }
    return minD < 40 ? best : null
  }
  for (const el of elements) {
    if (el.type !== "connector") continue
    const pts = (el as ConnectorElement).points
    const a = pts[0], b = pts[pts.length - 1]
    const src = closestNode(a), dst = closestNode(b)
    if (src) (el as ConnectorElement).sourceId = (src as any).id
    if (dst) (el as ConnectorElement).targetId = (dst as any).id
  }

  // OCR optional
  if (opts.enableOCR) {
    try {
      const tesseract = await import("tesseract.js")
      for (const el of elements) {
        if (el.type !== "circle" && el.type !== "rect") continue
        let x = 0, y = 0, wbb = 0, hbb = 0
        if (el.type === "circle") { x = Math.max(0, (el as any).x); y = Math.max(0, (el as any).y); wbb = Math.min(w, (el as any).r * 2); hbb = Math.min(h, (el as any).r * 2) }
        else { x = Math.max(0, (el as any).x); y = Math.max(0, (el as any).y); wbb = Math.min(w, (el as any).w); hbb = Math.min(h, (el as any).h) }
        if (wbb < 12 || hbb < 12) continue
        const crop = document.createElement("canvas"); crop.width = wbb; crop.height = hbb
        const ctx = crop.getContext("2d")!; ctx.drawImage(sourceImage, x, y, wbb, hbb, 0, 0, wbb, hbb)
        const res = await tesseract.recognize(crop, "eng", { logger: () => {} })
        const text = (res?.data?.text || "").trim().replace(/\s+/g, "")
        if (text) (el as any).label = text
      }
    } catch (e) {
      console.warn("OCR failed or unavailable", e)
    }
  }

  return { elements }
}

function simplifyRDP(points: { x: number; y: number }[], epsilon: number) {
  if (points.length < 3) return points
  const dmax = { d: 0, idx: 0 }
  const start = points[0], end = points[points.length - 1]
  function perp(p: any, a: any, b: any) {
    const num = Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x)
    const den = Math.hypot(b.y - a.y, b.x - a.x)
    return den === 0 ? 0 : num / den
  }
  for (let i = 1; i < points.length - 1; i++) {
    const d = perp(points[i], start, end)
    if (d > dmax.d) { dmax.d = d; dmax.idx = i }
  }
  if (dmax.d > epsilon) {
    const p1 = simplifyRDP(points.slice(0, dmax.idx + 1), epsilon)
    const p2 = simplifyRDP(points.slice(dmax.idx), epsilon)
    return [...p1.slice(0, -1), ...p2]
  }
  return [start, end]
}
