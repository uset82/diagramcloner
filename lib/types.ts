export type BaseElement = {
  id: string
  label?: string
  fontSize?: number
  stroke?: string
  fill?: string
  // Rendering order is the array order; z is optional for external serialization.
  z?: number
}

export type CircleElement = BaseElement & {
  type: "circle"
  x: number
  y: number
  r: number
}

export type RectElement = BaseElement & {
  type: "rect"
  x: number
  y: number
  w: number
  h: number
  rx?: number
  ry?: number
}

export type TextElement = {
  id: string
  type: "text"
  x: number
  y: number
  text: string
  fontSize?: number
}

export type ConnectorElement = {
  id: string
  type: "connector"
  points: { x: number; y: number }[]
  stroke?: string
  strokeWidth?: number
  sourceId?: string
  targetId?: string
}

export type DiagramElement = CircleElement | RectElement | TextElement | ConnectorElement

export type DiagramState = {
  bgSrc: string | null
  elements: DiagramElement[]
}

export function isNodeElement(el: DiagramElement): el is CircleElement | RectElement | TextElement {
  return el.type === "circle" || el.type === "rect" || el.type === "text"
}

export function isConnectorElement(el: DiagramElement): el is ConnectorElement {
  return el.type === "connector"
}

export function getBounds(el: DiagramElement): { x: number; y: number; w: number; h: number } {
  if (el.type === "circle") return { x: el.x, y: el.y, w: el.r * 2, h: el.r * 2 }
  if (el.type === "rect") return { x: el.x, y: el.y, w: el.w, h: el.h }
  if (el.type === "text") {
    const w = Math.max(24, (el.text?.length ?? 0) * ((el.fontSize ?? 16) * 0.6))
    const h = (el.fontSize ?? 16) + 8
    return { x: el.x - 6, y: el.y - (el.fontSize ?? 16), w, h }
  }
  const xs = el.points.map((p) => p.x)
  const ys = el.points.map((p) => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

export function getNodeCenter(el: CircleElement | RectElement | TextElement) {
  if (el.type === "circle") return { x: el.x + el.r, y: el.y + el.r }
  if (el.type === "rect") return { x: el.x + el.w / 2, y: el.y + el.h / 2 }
  return { x: el.x, y: el.y }
}
