"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Separator } from "@/components/ui/separator"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { AlignHorizontalJustifyCenter, Boxes, Circle, Download, FileDown, FileImage, FileJson, FileText, GitBranch, GripHorizontal, ImageIcon, LineChart, Loader2, Maximize2, Pointer, Redo, Scan, Square, TextIcon, Undo, LayersIcon, ChevronUp, ChevronDown, ChevronsUp, ChevronsDown } from 'lucide-react'
import { cn } from "@/lib/utils"
import {
  type DiagramElement,
  type DiagramState,
  type ConnectorElement,
  type CircleElement,
  type RectElement,
  isNodeElement,
  isConnectorElement,
  getBounds,
  getNodeCenter,
} from "@/lib/types"
import {
  downloadAsJSON,
  downloadAsPNG,
  downloadAsSVG,
  downloadAsTSX,
  exportN8NWorkflow,
} from "@/lib/exporters"
import { autoDetectFromImage } from "@/lib/detection"
import { randomId } from "@/lib/id"
import { VerificationPanel } from "@/components/verification-panel"

type Tool = "select" | "circle" | "rect" | "line" | "polyline" | "text" | "pan"
const GRID = 8
const SNAP = (n: number) => Math.round(n / GRID) * GRID

type Guide = { x?: number; y?: number }
type Marquee = { x1: number; y1: number; x2: number; y2: number; active: boolean }

const cursorForTool: Record<Tool, string> = {
  select: "default",
  pan: "grab",
  circle: "crosshair",
  rect: "crosshair",
  line: "crosshair",
  polyline: "crosshair",
  text: "text",
}

export default function Page() {
  const [bgSrc, setBgSrc] = useState<string | null>("/images/PINACULO.jpg")
  const [bgNatural, setBgNatural] = useState<{ w: number; h: number } | null>(null)
  const [elements, setElements] = useState<DiagramElement[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>("select")
  const [overlayOpacity, setOverlayOpacity] = useState(70)
  const [sideBySide, setSideBySide] = useState(false)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [showGrid, setShowGrid] = useState(true)
  const [showGuides, setShowGuides] = useState(true)
  const [guides, setGuides] = useState<Guide[]>([])
  const [loadingDetect, setLoadingDetect] = useState(false)
  const [enableOCR, setEnableOCR] = useState(false)

  // Detection tuning controls
  const [blueMinB, setBlueMinB] = useState(155)
  const [blueDeltaRB, setBlueDeltaRB] = useState(35)
  const [blueDeltaGB, setBlueDeltaGB] = useState(25)
  const [minNodeArea, setMinNodeArea] = useState(180)
  const [minCircleRadius, setMinCircleRadius] = useState(14)
  const [minCircularity, setMinCircularity] = useState(60) // percent
  const [minConnectorPoints, setMinConnectorPoints] = useState(24)
  const [joinDistance, setJoinDistance] = useState(8)

  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const [textEdit, setTextEdit] = useState<{ id: string; x: number; y: number; fontSize: number; value: string } | null>(null)

  // Polyline draft with live preview
  const [polyDraft, setPolyDraft] = useState<{
    active: boolean
    anchors: { x: number; y: number }[]
    cursor?: { x: number; y: number } | null
  } | null>(null)

  // Undo/redo
  const historyRef = useRef<DiagramElement[][]>([])
  const futureRef = useRef<DiagramElement[][]>([])
  function pushHistory(prev: DiagramElement[]) {
    historyRef.current.push(structuredClone(prev))
    futureRef.current = []
  }
  function undo() {
    if (!historyRef.current.length) return
    const prev = historyRef.current.pop()!
    futureRef.current.push(structuredClone(elements))
    setElements(prev)
  }
  function redo() {
    if (!futureRef.current.length) return
    const next = futureRef.current.pop()!
    historyRef.current.push(structuredClone(elements))
    setElements(next)
  }

  // Autosave
  useEffect(() => {
    const saved = localStorage.getItem("diagram-cloner")
    if (saved) {
      try {
        const state: DiagramState = JSON.parse(saved)
        setBgSrc(state.bgSrc ?? null)
        setElements(state.elements ?? [])
      } catch {}
    }
  }, [])
  useEffect(() => {
    const state: DiagramState = { bgSrc, elements }
    localStorage.setItem("diagram-cloner", JSON.stringify(state))
  }, [bgSrc, elements])

  // refs
  const svgRef = useRef<SVGSVGElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)

  const onImgLoad = useCallback((img: HTMLImageElement) => {
    setBgNatural({ w: img.naturalWidth, h: img.naturalHeight })
  }, [])

  // helpers
  function getMouse(evt: React.PointerEvent | PointerEvent) {
    if (!svgRef.current) return { x: 0, y: 0 }
    const svg = svgRef.current
    const pt = (svg as any).createSVGPoint()
    pt.x = (evt as PointerEvent).clientX
    pt.y = (evt as PointerEvent).clientY
    const ctm = svg.getScreenCTM()
    if (!ctm) return { x: 0, y: 0 }
    const p = pt.matrixTransform(ctm.inverse())
    const x = snapToGrid ? SNAP(p.x) : p.x
    const y = snapToGrid ? SNAP(p.y) : p.y
    return { x, y }
  }

  function computeGuides(x: number, y: number, w = 0, h = 0): Guide[] {
    if (!showGuides) return []
    const G: Guide[] = []
    const centersX = elements.filter(isNodeElement).map((e) => e.x + (e.w ?? (e as any).r * 2 ?? 0) / 2)
    const centersY = elements.filter(isNodeElement).map((e) => e.y + (e.h ?? (e as any).r * 2 ?? 0) / 2)
    const cx = x + w / 2
    const cy = y + h / 2
    const nearX = centersX.find((v) => Math.abs(v - cx) <= 6)
    const nearY = centersY.find((v) => Math.abs(v - cy) <= 6)
    if (nearX !== undefined) G.push({ x: nearX })
    if (nearY !== undefined) G.push({ y: nearY })
    return G
  }

  // Angle snapping (0/45/90) relative to the last anchor
  function snapAngle(p: { x: number; y: number }, origin: { x: number; y: number }) {
    const dx = p.x - origin.x
    const dy = p.y - origin.y
    const ang = Math.atan2(dy, dx)
    const step = Math.PI / 4 // 45 degrees
    const snapped = Math.round(ang / step) * step
    const len = Math.hypot(dx, dy)
    return { x: origin.x + Math.cos(snapped) * len, y: origin.y + Math.sin(snapped) * len }
  }

  // drag sessions
  const dragRef = useRef<{
    type: "nodes" | "connectors" | "endpoint"
    ids: string[]
    start: { x: number; y: number }
    origNodePos?: Record<string, { x: number; y: number }>
    origPoints?: Record<string, { x: number; y: number }[]>
    connId?: string
    endpoint?: "start" | "end"
    snapshot?: DiagramElement[]
  } | null>(null)

  // keyboard
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const meta = e.metaKey || e.ctrlKey
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (meta && e.key.toLowerCase() === "y") {
        e.preventDefault()
        redo()
        return
      }
      if (polyDraft?.active) {
        if (e.key === "Enter") {
          commitPolyline()
        } else if (e.key === "Escape") {
          cancelPolyline()
        }
        return
      }
      if (meta && e.key.toLowerCase() === "a") {
        e.preventDefault()
        setSelectedIds(elements.map((el) => el.id))
        return
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length) {
        setElements((prev) => {
          pushHistory(prev)
          return prev.filter((el) => !selectedIds.includes(el.id))
        })
        setSelectedIds([])
        return
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && selectedIds.length) {
        e.preventDefault()
        const step = (e.shiftKey ? 10 : 1) * (snapToGrid ? GRID : 1)
        const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0
        const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0
        setElements((prev) => {
          pushHistory(prev)
          const next = prev.map((el) => {
            if (!selectedIds.includes(el.id)) return el
            if (isNodeElement(el)) {
              const nx = snapToGrid ? SNAP(el.x + dx) : el.x + dx
              const ny = snapToGrid ? SNAP(el.y + dy) : el.y + dy
              return { ...el, x: nx, y: ny } as DiagramElement
            }
            if (isConnectorElement(el)) {
              const c = el as ConnectorElement
              const pts = c.points.map((p, i) => {
                const isEnd = i === 0 || i === c.points.length - 1
                if (isEnd && (c.sourceId || c.targetId)) return p
                return { x: p.x + dx, y: p.y + dy }
              })
              return { ...c, points: pts }
            }
            return el
          })
          return applyAnchors(next)
        })
      }

      // Smart alignment shortcuts: Ctrl/Cmd+Alt+Arrows (edges), +C for center X, +M for middle Y
      if ((e.ctrlKey || e.metaKey) && e.altKey) {
        const k = e.key
        if (k === "ArrowLeft") { e.preventDefault(); alignSelectedX("left"); return }
        if (k === "ArrowRight") { e.preventDefault(); alignSelectedX("right"); return }
        if (k === "ArrowUp") { e.preventDefault(); alignSelectedY("top"); return }
        if (k === "ArrowDown") { e.preventDefault(); alignSelectedY("bottom"); return }
        if (k.toLowerCase() === "c") { e.preventDefault(); alignSelectedX("center"); return }
        if (k.toLowerCase() === "m") { e.preventDefault(); alignSelectedY("middle"); return }
      }

      // Auto-select by axis: Ctrl/Cmd+Shift+Arrows (edges), +X for centerX, +Y for centerY
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
        const k = e.key
        if (k === "ArrowLeft") { e.preventDefault(); selectAligned("left"); return }
        if (k === "ArrowRight") { e.preventDefault(); selectAligned("right"); return }
        if (k === "ArrowUp") { e.preventDefault(); selectAligned("top"); return }
        if (k === "ArrowDown") { e.preventDefault(); selectAligned("bottom"); return }
        if (k.toLowerCase() === "x") { e.preventDefault(); selectAligned("centerX"); return }
        if (k.toLowerCase() === "y") { e.preventDefault(); selectAligned("centerY"); return }
      }

      // Z-order shortcuts: Ctrl/Cmd+] forward, Ctrl/Cmd+[ backward, with Shift for front/back
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "]") { e.preventDefault(); if (e.shiftKey) bringToFront(); else bringForward(); return }
        if (e.key === "[") { e.preventDefault(); if (e.shiftKey) sendToBack(); else sendBackward(); return }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [elements, selectedIds, polyDraft, snapToGrid])

    const isSelected = useCallback((id: string) => selectedIds.includes(id), [selectedIds])
    const singleSelected = selectedIds.length === 1 ? elements.find((e) => e.id === selectedIds[0]) ?? null : null

    // add/update
    const addElement = useCallback((el: DiagramElement) => {
      setElements((prev) => {
        pushHistory(prev)
        return [...prev, el]
      })
      setSelectedIds([el.id])
    }, [])
    const updateElement = useCallback((id: string, patch: Partial<DiagramElement>) => {
      setElements((prev) => {
        pushHistory(prev)
        return prev.map((e) => (e.id === id ? ({ ...e, ...patch } as DiagramElement) : e))
      })
    }, [])

    // anchors
    function renderConnectorPoints(c: ConnectorElement, els: DiagramElement[]) {
      let pts = c.points.slice()
      const map = new Map(els.map((e) => [e.id, e] as const))
      if (c.sourceId) {
        const src = map.get(c.sourceId)
        if (src && isNodeElement(src)) pts[0] = getNodeCenter(src)
      }
      if (c.targetId) {
        const dst = map.get(c.targetId)
        if (dst && isNodeElement(dst)) pts[pts.length - 1] = getNodeCenter(dst)
      }
      return pts
    }
    function applyAnchors(els: DiagramElement[]) {
      return els.map((el) => {
        if (!isConnectorElement(el)) return el
        const pts = renderConnectorPoints(el as ConnectorElement, els)
        return { ...(el as ConnectorElement), points: pts }
      })
    }

    // canvas handlers
    const onCanvasPointerDown = (e: React.PointerEvent) => {
      if (!bgNatural) return
      const p = getMouse(e)

      // Only start marquee if clicking true empty space (prevents selection wipe)
      const isEmptySpace = e.currentTarget === e.target

      // Polyline tool
      if (tool === "polyline") {
        setPolyDraft((draft) => {
          const np = draft?.anchors?.length && (e as any).shiftKey ? snapAngle(p, draft.anchors[draft.anchors.length - 1]) : p
          if (!draft || !draft.active) return { active: true, anchors: [np], cursor: null }
          return { active: true, anchors: [...draft.anchors, np], cursor: null }
        })
        return
      }

      // Straight line as 2-click polyline
      if (tool === "line") {
        setPolyDraft({ active: true, anchors: [p], cursor: null })
        return
      }

      if (tool === "select" && isEmptySpace) {
        setMarquee({ x1: p.x, y1: p.y, x2: p.x, y2: p.y, active: true })
        if (!e.shiftKey) setSelectedIds([])
        return
      }

      if (tool === "circle") {
        const id = randomId()
        addElement({
          id,
          type: "circle",
          x: p.x - 24,
          y: p.y - 24,
          r: 24,
          stroke: "#333",
          fill: "rgba(0,0,0,0)",
        } as CircleElement)
      } else if (tool === "rect") {
        const id = randomId()
        addElement({
          id,
          type: "rect",
          x: p.x - 40,
          y: p.y - 24,
          w: 80,
          h: 48,
          rx: 8,
          ry: 8,
          stroke: "#333",
          fill: "rgba(0,0,0,0)",
        } as RectElement)
      } else if (tool === "text") {
        const id = randomId()
        addElement({ id, type: "text", x: p.x, y: p.y, text: "Text", fontSize: 16 } as any)
      }
    }

    const onCanvasPointerMove = (e: React.PointerEvent) => {
      const p = getMouse(e)
      // marquee
      if (marquee?.active) {
        setMarquee((m) => (m ? { ...m, x2: p.x, y2: p.y } : m))
        return
      }

      // polyline live cursor preview
      if (polyDraft?.active) {
        const np = (e as any).shiftKey && polyDraft.anchors.length ? snapAngle(p, polyDraft.anchors[polyDraft.anchors.length - 1]) : p
        setPolyDraft((d) => (d ? { ...d, cursor: np } : d))
        return
      }

      // dragging
      if (dragRef.current) {
        const d = dragRef.current
        const dx = p.x - d.start.x
        const dy = p.y - d.start.y
        if (d.type === "nodes" && d.origNodePos) {
          setElements((prev) => {
            const next = prev.map((el) => {
              if (!d.ids.includes(el.id) || !isNodeElement(el)) return el
              const orig = d.origNodePos![el.id]
              const w = (el as any).w ?? (el as any).r * 2 ?? 0
              const h = (el as any).h ?? (el as any).r * 2 ?? 0
              const nx = snapToGrid ? SNAP(orig.x + dx) : orig.x + dx
              const ny = snapToGrid ? SNAP(orig.y + dy) : orig.y + dy
              const G = computeGuides(nx, ny, w, h)
              setGuides(G)
              const gx = G.find((g) => g.x !== undefined)?.x
              const gy = G.find((g) => g.y !== undefined)?.y
              const finalX = gx !== undefined ? gx - w / 2 : nx
              const finalY = gy !== undefined ? gy - h / 2 : ny
              return { ...el, x: finalX, y: finalY } as DiagramElement
            })
            return applyAnchors(next)
          })
        } else if (d.type === "connectors" && d.origPoints) {
          setElements((prev) =>
            prev.map((el) => {
              if (!d.ids.includes(el.id) || !isConnectorElement(el)) return el
              const orig = d.origPoints![el.id]
              const c = el as ConnectorElement
              const pts = orig.map((pt, i) => {
                const isEnd = i === 0 || i === orig.length - 1
                if (isEnd && (c.sourceId || c.targetId)) return pt
                return { x: pt.x + dx, y: pt.y + dy }
              })
              return { ...el, points: pts }
            }),
          )
        } else if (d.type === "endpoint" && d.connId && d.endpoint) {
          setElements((prev) =>
            prev.map((el) => {
              if (el.id !== d.connId || !isConnectorElement(el)) return el
              const c = el as ConnectorElement
              const pts = c.points.slice()
              const idx = d.endpoint === "start" ? 0 : pts.length - 1
              pts[idx] = { x: p.x, y: p.y }
              const patch = d.endpoint === "start" ? { sourceId: undefined } : { targetId: undefined }
              return { ...c, ...patch, points: pts }
            }),
          )
        }
      }
    }

    const onCanvasPointerUp = (e: React.PointerEvent) => {
      const p = getMouse(e)
      // finish marquee
      if (marquee?.active) {
        const x = Math.min(marquee.x1, marquee.x2)
        const y = Math.min(marquee.y1, marquee.y2)
        const w = Math.abs(marquee.x2 - marquee.x1)
        const h = Math.abs(marquee.y2 - marquee.y1)
        const rect = { x, y, w, h }
        const hits = elements
          .filter((el) => {
            const b = getBounds(el)
            return !(b.x + b.w < rect.x || b.x > rect.x + rect.w || b.y + b.h < rect.y || b.y > rect.y + rect.h)
          })
          .map((el) => el.id)
        setSelectedIds((prev) => {
          if ((e as any).shiftKey) {
            const s = new Set([...prev, ...hits])
            return Array.from(s)
          }
          return hits
        })
        setMarquee(null)
        return
      }

      // finish straight line
      if (tool === "line" && polyDraft?.active) {
        const pts = [...polyDraft.anchors, p]
        setPolyDraft(null)
        addElement({
          id: randomId(),
          type: "connector",
          points: pts,
          stroke: "#2563eb",
          strokeWidth: 2,
        } as ConnectorElement)
        return
      }

      // end drag
      if (dragRef.current?.snapshot) {
        historyRef.current.push(dragRef.current.snapshot)
        futureRef.current = []
        if (dragRef.current.type === "nodes") {
          setElements((prev) => applyAnchors(prev))
        }
        dragRef.current = null
        setGuides([])
      }
    }

    // polyline commit/cancel
    function commitPolyline() {
      if (!polyDraft?.anchors || polyDraft.anchors.length < 2) {
        setPolyDraft(null)
        return
      }
      const points = polyDraft.cursor
        ? [...polyDraft.anchors, polyDraft.cursor]
        : polyDraft.anchors.slice()
      const id = randomId()
      const el: ConnectorElement = {
        id,
        type: "connector",
        points,
        stroke: "#2563eb",
        strokeWidth: 2,
      }
      setPolyDraft(null)
      addElement(el)
    }
    function cancelPolyline() {
      setPolyDraft(null)
    }

    // element pointer down (nodes)
    const onNodePointerDown = (e: React.PointerEvent, id: string) => {
      e.stopPropagation()
      if (tool !== "select") return
      const isSel = selectedIds.includes(id)
      let ids = selectedIds
      if (e.shiftKey) {
        const next = new Set(selectedIds)
        if (isSel) next.delete(id)
        else next.add(id)
        ids = Array.from(next)
        setSelectedIds(ids)
      } else if (!isSel) {
        ids = [id]
        setSelectedIds(ids)
      }
      const start = getMouse(e)
      const origNodePos: Record<string, { x: number; y: number }> = {}
      elements.forEach((el) => {
        if (ids.includes(el.id) && isNodeElement(el)) {
          origNodePos[el.id] = { x: el.x, y: el.y }
        }
      })
      dragRef.current = {
        type: "nodes",
        ids,
        start,
        origNodePos,
        snapshot: structuredClone(elements),
      }
    }

    // connectors
    const onConnectorPointerDown = (e: React.PointerEvent, id: string) => {
      e.stopPropagation()
      if (tool !== "select") return
      const isSel = selectedIds.includes(id)
      let ids = selectedIds
      if (e.shiftKey) {
        const next = new Set(selectedIds)
        if (isSel) next.delete(id)
        else next.add(id)
        ids = Array.from(next)
        setSelectedIds(ids)
      } else if (!isSel) {
        ids = [id]
        setSelectedIds(ids)
      }
      const start = getMouse(e)
      const origPoints: Record<string, { x: number; y: number }[]> = {}
      elements.forEach((el) => {
        if (ids.includes(el.id) && isConnectorElement(el)) {
          origPoints[el.id] = (el as ConnectorElement).points.map((p) => ({ ...p }))
        }
      })
      dragRef.current = {
        type: "connectors",
        ids,
        start,
        origPoints,
        snapshot: structuredClone(elements),
      }
    }

    // endpoint handles
    const onConnectorHandleDown = (e: React.PointerEvent, id: string, endpoint: "start" | "end") => {
      e.stopPropagation()
      setSelectedIds([id])
      dragRef.current = {
        type: "endpoint",
        ids: [id],
        connId: id,
        endpoint,
        start: getMouse(e),
        snapshot: structuredClone(elements),
      }
    }

    // upload
    const onUpload = async (file: File) => {
      if (!file) return
      const url = URL.createObjectURL(file)
      setBgSrc(url)
      setElements([])
      setSelectedIds([])
    }

    // detection with tuning
    const runDetect = async () => {
      if (!imgRef.current || !bgNatural) return
      setLoadingDetect(true)
      try {
        const result = await autoDetectFromImage(imgRef.current, {
          enableOCR,
          blueMinB,
          blueDeltaRB,
          blueDeltaGB,
          minNodeArea,
          minCircleRadius,
          minCircularity: (minCircularity || 60) / 100,
          minConnectorPoints,
          joinDistance,
        } as any)
        if (result?.elements?.length) {
          setElements((prev) => {
            pushHistory(prev)
            return applyAnchors([...prev, ...result.elements])
          })
        }
      } finally {
        setLoadingDetect(false)
      }
    }

    // Align utilities
    function alignSelectedX(mode: "left" | "center" | "right") {
      const ids = selectedIds.filter((id) => isNodeElement(elements.find((e) => e.id === id)!))
      if (ids.length < 2) return
      const boxes = ids.map((id) => getBounds(elements.find((e) => e.id === id)!))
      const minX = Math.min(...boxes.map((b) => b.x))
      const maxX = Math.max(...boxes.map((b) => b.x + b.w))
      const cx = (minX + maxX) / 2
      setElements((prev) => {
        pushHistory(prev)
        return applyAnchors(
          prev.map((el) => {
            if (!ids.includes(el.id) || !isNodeElement(el)) return el
            const b = getBounds(el)
            if (mode === "left") return { ...el, x: minX } as DiagramElement
            if (mode === "right") return { ...el, x: maxX - b.w } as DiagramElement
            return { ...el, x: Math.round(cx - b.w / 2) } as DiagramElement
          }),
        )
      })
    }
    function alignSelectedY(mode: "top" | "middle" | "bottom") {
      const ids = selectedIds.filter((id) => isNodeElement(elements.find((e) => e.id === id)!))
      if (ids.length < 2) return
      const boxes = ids.map((id) => getBounds(elements.find((e) => e.id === id)!))
      const minY = Math.min(...boxes.map((b) => b.y))
      const maxY = Math.max(...boxes.map((b) => b.y + b.h))
      const cy = (minY + maxY) / 2
      setElements((prev) => {
        pushHistory(prev)
        return applyAnchors(
          prev.map((el) => {
            if (!ids.includes(el.id) || !isNodeElement(el)) return el
            const b = getBounds(el)
            if (mode === "top") return { ...el, y: minY } as DiagramElement
            if (mode === "bottom") return { ...el, y: maxY - b.h } as DiagramElement
            return { ...el, y: Math.round(cy - b.h / 2) } as DiagramElement
          }),
        )
      })
    }

    function selectAligned(mode: "left" | "right" | "top" | "bottom" | "centerX" | "centerY", tolerance = 4) {
      if (!elements.length) return
      const nodes = elements.filter(isNodeElement)
      if (!nodes.length) return
      const coords = nodes.map((n) => {
        const b = getBounds(n)
        switch (mode) {
          case "left":
            return b.x
          case "right":
            return b.x + b.w
          case "top":
            return b.y
          case "bottom":
            return b.y + b.h
          case "centerX":
            return b.x + b.w / 2
          case "centerY":
            return b.y + b.h / 2
        }
      })
      const bins = new Map<number, number>()
      for (const c of coords) {
        const key = Math.round(c)
        bins.set(key, (bins.get(key) ?? 0) + 1)
      }
      const target = Array.from(bins.entries()).sort((a, b) => b[1] - a[1])[0][0]
      const hits = nodes
        .filter((n) => {
          const b = getBounds(n)
          const val =
            mode === "left"
              ? b.x
              : mode === "right"
              ? b.x + b.w
              : mode === "top"
              ? b.y
              : mode === "bottom"
              ? b.y + b.h
              : mode === "centerX"
              ? b.x + b.w / 2
              : b.y + b.h / 2
          return Math.abs(val - target) <= tolerance
        })
        .map((n) => n.id)
      setSelectedIds(hits)
    }

    // z-order
    function bringToFront() {
      if (!selectedIds.length) return
      setElements((prev) => {
        pushHistory(prev)
        const keep = prev.filter((e) => !selectedIds.includes(e.id))
        const sel = prev.filter((e) => selectedIds.includes(e.id))
        return applyAnchors([...keep, ...sel])
      })
    }
    function sendToBack() {
      if (!selectedIds.length) return
      setElements((prev) => {
        pushHistory(prev)
        const keep = prev.filter((e) => !selectedIds.includes(e.id))
        const sel = prev.filter((e) => selectedIds.includes(e.id))
        return applyAnchors([...sel, ...keep])
      })
    }
    function bringForward() {
      if (!selectedIds.length) return
      setElements((prev) => {
        pushHistory(prev)
        const arr = prev.slice()
        for (let i = arr.length - 2; i >= 0; i--) {
          if (selectedIds.includes(arr[i].id) && !selectedIds.includes(arr[i + 1].id)) {
            const tmp = arr[i]
            arr[i] = arr[i + 1]
            arr[i + 1] = tmp
          }
        }
        return applyAnchors(arr)
      })
    }
    function sendBackward() {
      if (!selectedIds.length) return
      setElements((prev) => {
        pushHistory(prev)
        const arr = prev.slice()
        for (let i = 1; i < arr.length; i++) {
          if (selectedIds.includes(arr[i].id) && !selectedIds.includes(arr[i - 1].id)) {
            const tmp = arr[i]
            arr[i] = arr[i - 1]
            arr[i - 1] = tmp
          }
        }
        return applyAnchors(arr)
      })
    }

    // exports
    const onExportJSON = () => downloadAsJSON({ bgSrc, elements: applyAnchors(elements) })
    const onExportTSX = () => bgNatural && downloadAsTSX({ width: bgNatural.w, height: bgNatural.h, elements: applyAnchors(elements) })
    const onExportSVG = () => bgNatural && downloadAsSVG({ width: bgNatural.w, height: bgNatural.h, elements: applyAnchors(elements) })
    const onExportPNG = () => bgNatural && bgSrc && downloadAsPNG({ width: bgNatural.w, height: bgNatural.h, elements: applyAnchors(elements), bgSrc })
    const onExportN8N = () => {
      if (!bgNatural) return
      const json = exportN8NWorkflow({ width: bgNatural.w, height: bgNatural.h, elements: applyAnchors(elements) })
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: "application/json" })
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = "workflow-n8n.json"
      a.click()
      URL.revokeObjectURL(a.href)
    }

    return (
      <main className="min-h-screen">
        <header className="sticky top-0 z-20 border-b bg-white">
          <div className="mx-auto max-w-7xl px-4 py-2 flex items-center gap-2">
            <div className="font-semibold text-lg flex items-center gap-2">
              <Boxes className="w-5 h-5" />
              Diagram Cloner
            </div>
            <Separator orientation="vertical" className="mx-2 h-6" />
            <div className="flex items-center gap-2">
              <label htmlFor="upload" className="sr-only">Upload diagram image</label>
              <Input id="upload" type="file" accept="image/png,image/jpeg,image/svg+xml" className="w-[220px]" onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
              <Button variant="outline" onClick={runDetect} disabled={!bgSrc || loadingDetect} className="gap-2">
                {loadingDetect ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scan className="w-4 h-4" />} Auto-detect
              </Button>
              <div className="flex items-center gap-2 pl-2">
                <Switch id="ocr" checked={enableOCR} onCheckedChange={setEnableOCR} />
                <Label htmlFor="ocr" className="text-xs">Enable OCR (beta)</Label>
              </div>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="icon" aria-label="Undo" onClick={undo}><Undo className="w-4 h-4" /></Button>
              <Button variant="outline" size="icon" aria-label="Redo" onClick={redo}><Redo className="w-4 h-4" /></Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="gap-2"><Download className="w-4 h-4" />Export</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={onExportJSON}><FileJson className="w-4 h-4 mr-2" />JSON</DropdownMenuItem>
                  <DropdownMenuItem onClick={onExportTSX}><FileText className="w-4 h-4 mr-2" />React TSX</DropdownMenuItem>
                  <DropdownMenuItem onClick={onExportSVG}><FileDown className="w-4 h-4 mr-2" />SVG</DropdownMenuItem>
                  <DropdownMenuItem onClick={onExportPNG}><FileImage className="w-4 h-4 mr-2" />PNG</DropdownMenuItem>
                  <DropdownMenuItem onClick={onExportN8N}><GitBranch className="w-4 h-4 mr-2" />n8n workflow JSON</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Align dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="gap-2"><LayersIcon className="w-4 h-4" />Align</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => alignSelectedX("left")}>Align Left</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => alignSelectedX("center")}>Align Center X</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => alignSelectedX("right")}>Align Right</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => alignSelectedY("top")}>Align Top</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => alignSelectedY("middle")}>Align Middle Y</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => alignSelectedY("bottom")}>Align Bottom</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Auto-select dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="gap-2"><Pointer className="w-4 h-4" />Auto-select</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => selectAligned("left")}>Select Left Aligned</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => selectAligned("centerX")}>Select Center X</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => selectAligned("right")}>Select Right Aligned</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => selectAligned("top")}>Select Top Aligned</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => selectAligned("centerY")}>Select Center Y</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => selectAligned("bottom")}>Select Bottom Aligned</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <div className="flex">
          {/* Toolbar */}
          <aside className="w-16 border-r min-h-[calc(100vh-49px)] py-3 flex flex-col items-center gap-2">
            <ToolButton active={tool === "select"} onClick={() => setTool("select")} icon={Pointer} label="Select" />
            <ToolButton active={tool === "pan"} onClick={() => setTool("pan")} icon={Maximize2} label="Pan" />
            <Separator className="my-2 w-10" />
            <ToolButton active={tool === "circle"} onClick={() => setTool("circle")} icon={Circle} label="Circle" />
            <ToolButton active={tool === "rect"} onClick={() => setTool("rect")} icon={Square} label="Rect" />
            <ToolButton active={tool === "line"} onClick={() => setTool("line")} icon={LineChart} label="Line" />
            <ToolButton active={tool === "polyline"} onClick={() => setTool("polyline")} icon={AlignHorizontalJustifyCenter} label="Polyline" />
            <ToolButton active={tool === "text"} onClick={() => setTool("text")} icon={TextIcon} label="Text" />
          </aside>

          {/* Canvas */}
          <section className="flex-1 overflow-auto">
            <div className="relative mx-auto">
              <div className="flex">
                <div className={cn("relative", sideBySide ? "mr-4" : "mr-0")}>
                  {bgSrc && (
                    <img
                      ref={imgRef as any}
                      src={bgSrc || "/placeholder.svg"}
                      alt="Background"
                      onLoad={(e) => onImgLoad(e.currentTarget)}
                      className="block"
                      draggable={false}
                      crossOrigin="anonymous"
                      style={{ maxWidth: "none", userSelect: "none" }}
                    />
                  )}
                  {bgNatural && (
                    <svg
                      ref={svgRef}
                      width={bgNatural.w}
                      height={bgNatural.h}
                      className="absolute inset-0"
                      style={{ opacity: overlayOpacity / 100, cursor: cursorForTool[tool] }}
                      onPointerDown={onCanvasPointerDown}
                      onPointerMove={onCanvasPointerMove}
                      onPointerUp={onCanvasPointerUp}
                      onDoubleClick={() => tool === "polyline" && commitPolyline()}
                    >
                      {/* grid */}
                      {showGrid && (
                        <defs>
                          <pattern id="grid8" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
                            <path d={`M ${GRID} 0 L 0 0 0 ${GRID}`} fill="none" stroke="#e5e7eb" strokeWidth="1" />
                          </pattern>
                        </defs>
                      )}
                      {showGrid && <rect width="100%" height="100%" fill="url(#grid8)" pointerEvents="none" />}

                      {/* Render ALL elements strictly by array order to honor z-index controls */}
                      {elements.map((e) => {
                        const sel = isSelected(e.id)
                        if (e.type === "connector") {
                          const c = e as ConnectorElement
                          const pts = renderConnectorPoints(c, elements)
                          return (
                            <g key={e.id}>
                              <polyline
                                points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                                fill="none"
                                stroke={c.stroke ?? "#2563eb"}
                                strokeWidth={c.strokeWidth ?? 2}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                onPointerDown={(evt) => onConnectorPointerDown(evt, e.id)}
                                style={{ cursor: tool === "select" ? "move" : "default" }}
                                opacity={sel ? 1 : 0.95}
                              />
                              {sel && (
                                <>
                                  <rect
                                    x={Math.min(...pts.map((p) => p.x)) - 4}
                                    y={Math.min(...pts.map((p) => p.y)) - 4}
                                    width={Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)) + 8}
                                    height={Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) + 8}
                                    fill="none"
                                    stroke="#22c55e"
                                    strokeDasharray="4 3"
                                  />
                                  <circle cx={pts[0].x} cy={pts[0].y} r={6} fill="#22c55e" stroke="white" strokeWidth={2} onPointerDown={(evt) => onConnectorHandleDown(evt, e.id, "start")} cursor="pointer" />
                                  <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={6} fill="#22c55e" stroke="white" strokeWidth={2} onPointerDown={(evt) => onConnectorHandleDown(evt, e.id, "end")} cursor="pointer" />
                                </>
                              )}
                            </g>
                          )
                        }
                        if (e.type === "circle") {
                          const ce = e as CircleElement
                          return (
                            <g key={e.id} onPointerDown={(evt) => onNodePointerDown(evt, e.id)} cursor={tool === "select" ? "move" : "default"}>
                              <circle cx={ce.x + ce.r} cy={ce.y + ce.r} r={ce.r} fill={ce.fill ?? "rgba(0,0,0,0)"} stroke={ce.stroke ?? "#333"} strokeWidth={2} opacity={sel ? 1 : 0.95} />
                              {e.label && <text x={ce.x + ce.r} y={ce.y + ce.r + 5} textAnchor="middle" fontSize={e.fontSize ?? 16} fontFamily="system-ui">{e.label}</text>}
                              {sel && <rect x={ce.x} y={ce.y} width={ce.r * 2} height={ce.r * 2} fill="none" stroke="#22c55e" strokeDasharray="4 3" />}
                            </g>
                          )
                        }
                        if (e.type === "rect") {
                          const re = e as RectElement
                          return (
                            <g key={e.id} onPointerDown={(evt) => onNodePointerDown(evt, e.id)} cursor={tool === "select" ? "move" : "default"}>
                              <rect x={re.x} y={re.y} width={re.w} height={re.h} rx={re.rx ?? 8} ry={re.ry ?? 8} fill={re.fill ?? "rgba(0,0,0,0)"} stroke={re.stroke ?? "#333"} strokeWidth={2} opacity={sel ? 1 : 0.95} />
                              {e.label && <text x={re.x + re.w / 2} y={re.y + re.h / 2 + 5} textAnchor="middle" fontSize={e.fontSize ?? 16} fontFamily="system-ui">{e.label}</text>}
                              {sel && <rect x={re.x} y={re.y} width={re.w} height={re.h} fill="none" stroke="#22c55e" strokeDasharray="4 3" />}
                            </g>
                          )
                        }
                        if (e.type === "text") {
                          const te = e as any
                          return (
                            <g
                              key={e.id}
                              onPointerDown={(evt) => onNodePointerDown(evt, e.id)}
                              onDoubleClick={(evt) => {
                                evt.stopPropagation()
                                setTextEdit({ id: e.id, x: te.x, y: te.y, fontSize: te.fontSize ?? 16, value: te.text ?? "" })
                              }}
                              cursor={tool === "select" ? "move" : "default"}
                            >
                              <text x={te.x} y={te.y} fontSize={te.fontSize ?? 16} fontFamily="system-ui">{te.text}</text>
                              {sel && (
                                <rect
                                  x={te.x - 6}
                                  y={te.y - (te.fontSize ?? 16)}
                                  width={Math.max(24, (te.text?.length ?? 0) * ((te.fontSize ?? 16) * 0.6))}
                                  height={(te.fontSize ?? 16) + 8}
                                  fill="none"
                                  stroke="#22c55e"
                                  strokeDasharray="4 3"
                                />
                              )}
                            </g>
                          )
                        }
                        return null
                      })}

                      {/* polyline live preview */}
                      {polyDraft?.active && (polyDraft.anchors.length > 0) && (
                        <>
                          <polyline
                            points={[...polyDraft.anchors, ...(polyDraft.cursor ? [polyDraft.cursor] : [])].map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="none"
                            stroke="#0ea5e9"
                            strokeWidth={2}
                            strokeDasharray="4 2"
                          />
                          {polyDraft.anchors.map((pt, idx) => (
                            <circle key={`anchor-${idx}`} cx={pt.x} cy={pt.y} r={3} fill="#0ea5e9" stroke="white" strokeWidth={1} />
                          ))}
                        </>
                      )}

                      {/* guides */}
                      {guides.map((g, i) =>
                        g.x !== undefined ? (
                          <line key={`gx-${i}`} x1={g.x} x2={g.x} y1={0} y2={bgNatural.h} stroke="#10b981" strokeWidth={1} />
                        ) : g.y !== undefined ? (
                          <line key={`gy-${i}`} y1={g.y} y2={g.y} x1={0} x2={bgNatural.w} stroke="#10b981" strokeWidth={1} />
                        ) : null,
                      )}

                      {/* marquee */}
                      {marquee?.active && (
                        <rect
                          x={Math.min(marquee.x1, marquee.x2)}
                          y={Math.min(marquee.y1, marquee.y2)}
                          width={Math.abs(marquee.x2 - marquee.x1)}
                          height={Math.abs(marquee.y2 - marquee.y1)}
                          fill="rgba(59,130,246,0.1)"
                          stroke="#3b82f6"
                          strokeDasharray="4 3"
                        />
                      )}
                    </svg>
                  )}
                </div>

                {/* Side-by-side */}
                {sideBySide && bgNatural && (
                  <div className="relative" aria-label="Reconstruction preview">
                    <svg width={bgNatural.w} height={bgNatural.h} className="block">
                      {applyAnchors(elements).map((e) => {
                        if (e.type === "connector") {
                          const c = e as ConnectorElement
                          return (
                            <polyline
                              key={e.id}
                              points={c.points.map((p) => `${p.x},${p.y}`).join(" ")}
                              fill="none"
                              stroke={c.stroke ?? "#2563eb"}
                              strokeWidth={c.strokeWidth ?? 2}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )
                        }
                        if (e.type === "circle") {
                          const ce = e as CircleElement
                          return (
                            <g key={e.id}>
                              <circle cx={ce.x + ce.r} cy={ce.y + ce.r} r={ce.r} fill={ce.fill ?? "rgba(0,0,0,0)"} stroke={ce.stroke ?? "#333"} strokeWidth={2} />
                              {e.label && <text x={ce.x + ce.r} y={ce.y + ce.r + 5} textAnchor="middle" fontSize={e.fontSize ?? 16} fontFamily="system-ui">{e.label}</text>}
                            </g>
                          )
                        }
                        if (e.type === "rect") {
                          const re = e as RectElement
                          return (
                            <g key={e.id}>
                              <rect x={re.x} y={re.y} width={re.w} height={re.h} rx={re.rx ?? 8} ry={re.ry ?? 8} fill={re.fill ?? "rgba(0,0,0,0)"} stroke={re.stroke ?? "#333"} strokeWidth={2} />
                              {e.label && <text x={re.x + re.w / 2} y={re.y + re.h / 2 + 5} textAnchor="middle" fontSize={e.fontSize ?? 16} fontFamily="system-ui">{e.label}</text>}
                            </g>
                          )
                        }
                        if (e.type === "text") {
                          const te = e as any
                          return <text key={e.id} x={te.x} y={te.y} fontSize={te.fontSize ?? 16} fontFamily="system-ui">{te.text}</text>
                        }
                        return null
                      })}
                    </svg>
                  </div>
                )}
              </div>

              {/* Inline text editor overlay */}
              {textEdit && (
                <input
                  autoFocus
                  value={textEdit.value}
                  onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      updateElement(textEdit.id, { text: textEdit.value } as any)
                      setTextEdit(null)
                    } else if (e.key === "Escape") {
                      setTextEdit(null)
                    }
                  }}
                  onBlur={() => {
                    updateElement(textEdit.id, { text: textEdit.value } as any)
                    setTextEdit(null)
                  }}
                  style={{
                    position: "absolute",
                    left: textEdit.x,
                    top: textEdit.y - textEdit.fontSize,
                    fontSize: textEdit.fontSize,
                    fontFamily: "system-ui",
                    padding: 2,
                    border: "1px solid #d1d5db",
                    borderRadius: 4,
                    background: "white",
                  }}
                />
              )}
            </div>
          </section>

          {/* Inspector */}
          <aside className="w-80 border-l min-h-[calc(100vh-49px)] p-4 space-y-4">
            <div className="space-y-2">
              <div className="text-sm font-medium">Verification</div>
              <div className="flex items-center gap-3">
                <ImageIcon className="w-4 h-4 text-muted-foreground" />
                <Slider value={[overlayOpacity]} onValueChange={(v) => setOverlayOpacity(v[0] ?? 70)} min={0} max={100} step={1} className="w-40" />
                <span className="text-xs w-9">{overlayOpacity}%</span>
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={sideBySide} onCheckedChange={setSideBySide} id="side-by-side" />
                <Label htmlFor="side-by-side" className="text-xs">Side-by-side</Label>
              </div>
              <div className="flex items-center gap-2">
                <GripHorizontal className="w-4 h-4 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">Grid</span>
                <Switch checked={showGrid} onCheckedChange={setShowGrid} />
                <span className="text-xs text-muted-foreground ml-2">Snap</span>
                <Switch checked={snapToGrid} onCheckedChange={setSnapToGrid} />
                <span className="text-xs text-muted-foreground ml-2">Guides</span>
                <Switch checked={showGuides} onCheckedChange={setShowGuides} />
              </div>
            </div>

            <Separator />

            {/* Detection tuning */}
            <div className="space-y-2">
              <div className="text-sm font-medium">Detection Tuning</div>
              <SmallSlider label="Blue min B" value={blueMinB} min={80} max={255} step={1} onChange={setBlueMinB} />
              <SmallSlider label="Blue delta RB" value={blueDeltaRB} min={10} max={80} step={1} onChange={setBlueDeltaRB} />
              <SmallSlider label="Blue delta GB" value={blueDeltaGB} min={5} max={80} step={1} onChange={setBlueDeltaGB} />
              <SmallSlider label="Min node area" value={minNodeArea} min={60} max={1000} step={10} onChange={setMinNodeArea} />
              <SmallSlider label="Min circle radius" value={minCircleRadius} min={6} max={80} step={1} onChange={setMinCircleRadius} />
              <SmallSlider label="Min circularity (%)" value={minCircularity} min={40} max={95} step={1} onChange={setMinCircularity} />
              <SmallSlider label="Min connector points" value={minConnectorPoints} min={10} max={200} step={1} onChange={setMinConnectorPoints} />
              <SmallSlider label="Join distance" value={joinDistance} min={2} max={24} step={1} onChange={setJoinDistance} />
            </div>

            <Separator />

            {/* Alignment and auto-select */}
            <div className="space-y-2">
              <div className="text-sm font-medium">Align</div>
              <div className="grid grid-cols-3 gap-2">
                <Button variant="outline" size="sm" onClick={() => alignSelectedX("left")}>Left</Button>
                <Button variant="outline" size="sm" onClick={() => alignSelectedX("center")}>Center X</Button>
                <Button variant="outline" size="sm" onClick={() => alignSelectedX("right")}>Right</Button>
                <Button variant="outline" size="sm" onClick={() => alignSelectedY("top")}>Top</Button>
                <Button variant="outline" size="sm" onClick={() => alignSelectedY("middle")}>Middle</Button>
                <Button variant="outline" size="sm" onClick={() => alignSelectedY("bottom")}>Bottom</Button>
              </div>
              <div className="text-xs text-muted-foreground pt-1">Auto-select aligned:</div>
              <div className="grid grid-cols-3 gap-2">
                <Button variant="secondary" size="sm" onClick={() => selectAligned("left")}>Left</Button>
                <Button variant="secondary" size="sm" onClick={() => selectAligned("centerX")}>Center X</Button>
                <Button variant="secondary" size="sm" onClick={() => selectAligned("right")}>Right</Button>
                <Button variant="secondary" size="sm" onClick={() => selectAligned("top")}>Top</Button>
                <Button variant="secondary" size="sm" onClick={() => selectAligned("centerY")}>Center Y</Button>
                <Button variant="secondary" size="sm" onClick={() => selectAligned("bottom")}>Bottom</Button>
              </div>
            </div>

            <Separator />

            {/* Z-order */}
            <div className="space-y-2">
              <div className="text-sm font-medium flex items-center gap-2"><LayersIcon className="w-4 h-4" /> Layer Order</div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" onClick={bringToFront}><ChevronsUp className="w-4 h-4 mr-1" />Front</Button>
                <Button variant="outline" size="sm" onClick={sendToBack}><ChevronsDown className="w-4 h-4 mr-1" />Back</Button>
                <Button variant="outline" size="sm" onClick={bringForward}><ChevronUp className="w-4 h-4 mr-1" />Forward</Button>
                <Button variant="outline" size="sm" onClick={sendBackward}><ChevronDown className="w-4 h-4 mr-1" />Backward</Button>
              </div>
            </div>

            <Separator />

            <div className="text-xs text-muted-foreground">
              Tips: Shift-click to multi-select. Drag on empty canvas to marquee. Double-click/Enter to finish polyline. Esc cancels. Z-order follows list order.
            </div>
          </aside>
        </div>

        {/* Verification Panel */}
        <section className="border-t bg-white">
          <div className="mx-auto max-w-7xl px-4 py-6">
            <VerificationPanel
              bgSrc={bgSrc}
              bgNatural={bgNatural}
              elements={applyAnchors(elements)}
              imgEl={imgRef.current}
              onApplyAutoCorrect={(els) => {
                setElements((prev) => {
                  pushHistory(prev)
                  return applyAnchors(els)
                })
              }}
            />
          </div>
        </section>
      </main>
    )

    function ToolButton({
      active,
      onClick,
      icon: Icon,
      label,
    }: {
      active?: boolean
      onClick?: () => void
      icon: (props: any) => JSX.Element
      label: string
    }) {
      return (
        <button
          className={cn(
            "w-10 h-10 inline-flex items-center justify-center rounded-md border text-xs",
            active ? "bg-emerald-50 border-emerald-300 text-emerald-700" : "bg-white hover:bg-muted",
          )}
          onClick={onClick}
          aria-label={label}
          title={label}
          type="button"
        >
          <Icon className="w-4 h-4" />
        </button>
      )
    }

    function SmallSlider({
      label,
      value,
      min,
      max,
      step,
      onChange,
    }: {
      label: string
      value: number
      min: number
      max: number
      step: number
      onChange: (n: number) => void
    }) {
      return (
        <div className="flex items-center gap-3">
          <div className="w-32 text-xs text-muted-foreground">{label}</div>
          <Slider value={[value]} onValueChange={(v) => onChange(v[0] ?? value)} min={min} max={max} step={step} className="flex-1" />
          <div className="w-10 text-xs text-right">{value}</div>
        </div>
      )
    }
}
