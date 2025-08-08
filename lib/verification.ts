import Tesseract from "tesseract.js"
import type { DiagramElement, ConnectorElement, CircleElement, RectElement, isConnectorElement } from "@/lib/types"

export type OCRWord = { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }
export type OCRResult = { text: string; words: OCRWord[] }

export async function ocrElementToImage(el: HTMLImageElement | HTMLCanvasElement): Promise<OCRResult> {
  const { data } = await Tesseract.recognize(el as any, 'eng')
  const words: OCRWord[] = (data.words ?? []).map((w: any) => ({
    text: (w.text || "").trim(),
    bbox: { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 },
  })).filter(w => w.text.length > 0)
  return { text: data.text || "", words }
}

export function svgFromElements(width: number, height: number, elements: DiagramElement[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const parts: string[] = []
  for (const e of elements) {
    if (e.type === 'connector') {
      const c = e as ConnectorElement
      parts.push(`<polyline points="${c.points.map(p => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="${c.stroke ?? '#2563eb'}" stroke-width="${c.strokeWidth ?? 2}" stroke-linecap="round" stroke-linejoin="round" />`)
    } else if (e.type === 'circle') {
      const ce = e as CircleElement
      parts.push(`<circle cx="${ce.x + ce.r}" cy="${ce.y + ce.r}" r="${ce.r}" fill="${ce.fill ?? 'rgba(0,0,0,0)'}" stroke="${ce.stroke ?? '#333'}" stroke-width="2" />`)
      if ((e as any).label) parts.push(`<text x="${ce.x + ce.r}" y="${ce.y + ce.r + 5}" text-anchor="middle" font-size="${(e as any).fontSize ?? 16}" font-family="system-ui">${esc((e as any).label)}</text>`)
    } else if (e.type === 'rect') {
      const re = e as RectElement
      parts.push(`<rect x="${re.x}" y="${re.y}" width="${re.w}" height="${re.h}" rx="${re.rx ?? 8}" ry="${re.ry ?? 8}" fill="${re.fill ?? 'rgba(0,0,0,0)'}" stroke="${re.stroke ?? '#333'}" stroke-width="2" />`)
      if ((e as any).label) parts.push(`<text x="${re.x + re.w / 2}" y="${re.y + re.h / 2 + 5}" text-anchor="middle" font-size="${(e as any).fontSize ?? 16}" font-family="system-ui">${esc((e as any).label)}</text>`)
    } else if (e.type === 'text') {
      const te = e as any
      parts.push(`<text x="${te.x}" y="${te.y}" font-size="${te.fontSize ?? 16}" font-family="system-ui">${esc(te.text ?? '')}</text>`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`
}

export async function imageFromSVG(svg: string): Promise<HTMLImageElement> {
  const blob = new Blob([svg], { type: 'image/svg+xml' })
  const url = URL.createObjectURL(blob)
  await new Promise<void>(resolve => setTimeout(resolve, 0))
  const img = new Image()
  img.crossOrigin = 'anonymous'
  const done = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = (e) => reject(e)
  })
  img.src = url
  await done
  URL.revokeObjectURL(url)
  return img
}

export type TextMatch = { word: OCRWord; status: 'matched' | 'partial' | 'missing' }
export type CompareTextResult = { left: TextMatch[]; right: TextMatch[] }

export function compareTexts(left: OCRWord[], right: OCRWord[]): CompareTextResult {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  const rUsed = new Set<number>()
  const leftMatches: TextMatch[] = []
  for (const lw of left) {
    const ln = norm(lw.text)
    let bestIdx = -1
    let bestScore = 0
    for (let i = 0; i < right.length; i++) {
      if (rUsed.has(i)) continue
      const rn = norm(right[i].text)
      if (!rn) continue
      if (ln === rn) { bestIdx = i; bestScore = 1; break }
      // partial if one contains the other and length >= 3
      if ((ln.length >= 3 && rn.includes(ln)) || (rn.length >= 3 && ln.includes(rn))) {
        if (bestScore < 0.5) { bestIdx = i; bestScore = 0.5 }
      }
    }
    if (bestIdx >= 0) {
      rUsed.add(bestIdx)
      leftMatches.push({ word: lw, status: bestScore === 1 ? 'matched' : 'partial' })
    } else {
      leftMatches.push({ word: lw, status: 'missing' })
    }
  }
  const rightMatches: TextMatch[] = right.map((w, i) => ({ word: w, status: rUsed.has(i) ? 'matched' : 'missing' }))
  return { left: leftMatches, right: rightMatches }
}

