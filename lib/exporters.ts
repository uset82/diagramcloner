import { type DiagramElement } from "./types"

// JSON
export function downloadAsJSON(data: any, filename = "diagram.json") {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

// TSX
export function downloadAsTSX({
  width,
  height,
  elements,
  filename = "ClonedDiagram.tsx",
}: {
  width: number
  height: number
  elements: DiagramElement[]
  filename?: string
}) {
  const tsx = `import React from "react"

export default function ClonedDiagram() {
  return (
    <svg width={${width}} height={${height}} viewBox="0 0 ${width} ${height}">
      ${elements
        .map((e) => {
          if (e.type === "circle") {
            return `<g>
  <circle cx="${(e as any).x + (e as any).r}" cy="${(e as any).y + (e as any).r}" r="${(e as any).r}" fill="${e.fill ?? "transparent"}" stroke="${e.stroke ?? "#333"}" strokeWidth="2" />
  ${e.label ? `<text x="${(e as any).x + (e as any).r}" y="${(e as any).y + (e as any).r + 5}" textAnchor="middle" fontSize="${e.fontSize ?? 16}" fontFamily="system-ui">${e.label}</text>` : ""}
</g>`
          }
          if (e.type === "rect") {
            return `<g>
  <rect x="${(e as any).x}" y="${(e as any).y}" width="${(e as any).w}" height="${(e as any).h}" rx="${(e as any).rx ?? 8}" ry="${(e as any).ry ?? 8}" fill="${e.fill ?? "transparent"}" stroke="${e.stroke ?? "#333"}" strokeWidth="2" />
  ${e.label ? `<text x="${(e as any).x + (e as any).w / 2}" y="${(e as any).y + (e as any).h / 2 + 5}" textAnchor="middle" fontSize="${e.fontSize ?? 16}" fontFamily="system-ui">${e.label}</text>` : ""}
</g>`
          }
          if (e.type === "connector") {
            return `<polyline points="${(e as any).points.map((p: any) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${(e as any).stroke ?? "#2563eb"}" strokeWidth="${(e as any).strokeWidth ?? 2}" strokeLinecap="round" strokeLinejoin="round" />`
          }
          if (e.type === "text") {
            return `<text x="${(e as any).x}" y="${(e as any).y}" fontSize="${(e as any).fontSize ?? 16}" fontFamily="system-ui">${(e as any).text}</text>`
          }
          return ""
        })
        .join("\n      ")}
    </svg>
  )
}
`
  const blob = new Blob([tsx], { type: "text/plain" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

// SVG
export function downloadAsSVG({
  width,
  height,
  elements,
  filename = "diagram.svg",
}: {
  width: number
  height: number
  elements: DiagramElement[]
  filename?: string
}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${elements
  .map((e) => {
    if (e.type === "circle") {
      return `<circle cx="${(e as any).x + (e as any).r}" cy="${(e as any).y + (e as any).r}" r="${(e as any).r}" fill="${e.fill ?? "transparent"}" stroke="${e.stroke ?? "#333"}" stroke-width="2" />${
        e.label
          ? `\n<text x="${(e as any).x + (e as any).r}" y="${(e as any).y + (e as any).r + 5}" text-anchor="middle" font-size="${e.fontSize ?? 16}" font-family="system-ui">${e.label}</text>`
          : ""
      }`
    }
    if (e.type === "rect") {
      return `<rect x="${(e as any).x}" y="${(e as any).y}" width="${(e as any).w}" height="${(e as any).h}" rx="${(e as any).rx ?? 8}" ry="${(e as any).ry ?? 8}" fill="${e.fill ?? "transparent"}" stroke="${e.stroke ?? "#333"}" stroke-width="2" />${
        e.label
          ? `\n<text x="${(e as any).x + (e as any).w / 2}" y="${(e as any).y + (e as any).h / 2 + 5}" text-anchor="middle" font-size="${e.fontSize ?? 16}" font-family="system-ui">${e.label}</text>`
          : ""
      }`
    }
    if (e.type === "connector") {
      return `<polyline points="${(e as any).points.map((p: any) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="${(e as any).stroke ?? "#2563eb"}" stroke-width="${(e as any).strokeWidth ?? 2}" stroke-linecap="round" stroke-linejoin="round" />`
    }
    if (e.type === "text") {
      return `<text x="${(e as any).x}" y="${(e as any).y}" font-size="${(e as any).fontSize ?? 16}" font-family="system-ui">${(e as any).text}</text>`
    }
    return ""
  })
  .join("\n")}
</svg>`
  const blob = new Blob([svg], { type: "image/svg+xml" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

// PNG (Canvas2D), includes background
export async function downloadAsPNG({
  width,
  height,
  elements,
  bgSrc,
  filename = "diagram.png",
}: {
  width: number
  height: number
  elements: DiagramElement[]
  bgSrc: string
  filename?: string
}) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")!
  // background
  const img = new Image()
  img.crossOrigin = "anonymous"
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = reject
    img.src = bgSrc
  })
  ctx.drawImage(img, 0, 0, width, height)
  // draw vectors
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  for (const e of elements) {
    if (e.type === "connector") {
      ctx.beginPath()
      e.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.strokeStyle = e.stroke ?? "#2563eb"
      ctx.lineWidth = e.strokeWidth ?? 2
      ctx.stroke()
    } else if (e.type === "circle") {
      ctx.beginPath()
      const cx = (e as any).x + (e as any).r
      const cy = (e as any).y + (e as any).r
      ctx.arc(cx, cy, (e as any).r, 0, Math.PI * 2)
      if (e.fill && e.fill !== "transparent" && !e.fill?.startsWith("rgba(0,0,0,0)")) {
        ctx.fillStyle = e.fill as any
        ctx.fill()
      }
      ctx.strokeStyle = e.stroke ?? "#333"
      ctx.lineWidth = 2
      ctx.stroke()
      if (e.label) {
        ctx.fillStyle = "#111"
        ctx.font = `${e.fontSize ?? 16}px system-ui, sans-serif`
        ctx.textAlign = "center"
        ctx.textBaseline = "middle"
        ctx.fillText(e.label, cx, cy)
      }
    } else if (e.type === "rect") {
      const r = { rx: (e as any).rx ?? 8, ry: (e as any).ry ?? 8 }
      const x = (e as any).x, y = (e as any).y, w = (e as any).w, h = (e as any).h
      roundRect(ctx, x, y, w, h, r)
      if (e.fill && e.fill !== "transparent" && !e.fill?.startsWith("rgba(0,0,0,0)")) {
        ctx.fillStyle = e.fill as any
        ctx.fill()
      }
      ctx.strokeStyle = e.stroke ?? "#333"
      ctx.lineWidth = 2
      ctx.stroke()
      if (e.label) {
        ctx.fillStyle = "#111"
        ctx.font = `${e.fontSize ?? 16}px system-ui, sans-serif`
        ctx.textAlign = "center"
        ctx.textBaseline = "middle"
        ctx.fillText(e.label, x + w / 2, y + h / 2)
      }
    } else if (e.type === "text") {
      ctx.fillStyle = "#111"
      ctx.font = `${(e as any).fontSize ?? 16}px system-ui, sans-serif`
      ctx.textAlign = "left"
      ctx.textBaseline = "alphabetic"
      ctx.fillText((e as any).text, (e as any).x, (e as any).y)
    }
  }
  canvas.toBlob((blob) => {
    if (!blob) return
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = filename
    a.click()
    URL.revokeObjectURL(a.href)
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: { rx: number; ry: number }) {
  const rx = Math.min(r.rx, w / 2)
  const ry = Math.min(r.ry, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rx, y)
  ctx.lineTo(x + w - rx, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + ry)
  ctx.lineTo(x + w, y + h - ry)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rx, y + h)
  ctx.lineTo(x + rx, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - ry)
  ctx.lineTo(x, y + ry)
  ctx.quadraticCurveTo(x, y, x + rx, y)
}

// n8n export (basic mapping)
export function exportN8NWorkflow({
  width,
  height,
  elements,
}: {
  width: number
  height: number
  elements: DiagramElement[]
}) {
  const nodes = elements
    .filter((e) => e.type === "circle" || e.type === "rect")
    .map((e, idx) => {
      const pos = e.type === "circle"
        ? [(e as any).x + (e as any).r, (e as any).y + (e as any).r]
        : [(e as any).x + (e as any).w / 2, (e as any).y + (e as any).h / 2]
      return {
        parameters: {},
        id: (idx + 1).toString(),
        name: e.label || `Node ${idx + 1}`,
        type: "n8n-nodes-base.set", // placeholder, user can change in n8n
        typeVersion: 2,
        position: pos as [number, number],
      }
    })

  const nameToNode = new Map<string, any>()
  nodes.forEach((n) => nameToNode.set(n.name, n))

  // simple nearest-node mapping by endpoints of connectors
  function closestNode(x: number, y: number) {
    let minD = Infinity, best: any = null
    for (const n of nodes) {
      const dx = n.position[0] - x
      const dy = n.position[1] - y
      const d = Math.hypot(dx, dy)
      if (d < minD) {
        minD = d
        best = n
      }
    }
    return best
  }

  const connections: Record<string, { main: { node: string; type: "main"; index: number }[][] }> = {}

  for (const e of elements) {
    if (e.type !== "connector" || e.points.length < 2) continue
    const a = e.points[0]
    const b = e.points[e.points.length - 1]
    const src = closestNode(a.x, a.y)
    const dst = closestNode(b.x, b.y)
    if (!src || !dst || src.name === dst.name) continue
    if (!connections[src.name]) connections[src.name] = { main: [[]] }
    connections[src.name].main[0].push({ node: dst.name, type: "main", index: 0 })
  }

  return {
    name: "Cloned Workflow",
    nodes,
    connections,
  }
}
