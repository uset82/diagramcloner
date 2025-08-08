"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Separator } from "@/components/ui/separator"
import { Label } from "@/components/ui/label"
import { AlertCircle, CheckCircle2, FileInput, RefreshCcw, Sparkles, TriangleAlert } from "lucide-react"
import type { DiagramElement } from "@/lib/types"
import { imageFromSVG, ocrElementToImage, svgFromElements, compareTexts, type OCRWord } from "@/lib/verification"
import { autoDetectFromImage } from "@/lib/detection"

export function VerificationPanel({
  bgSrc,
  bgNatural,
  elements,
  imgEl,
  onApplyAutoCorrect,
}: {
  bgSrc: string | null
  bgNatural: { w: number; h: number } | null
  elements: DiagramElement[]
  imgEl: HTMLImageElement | null
  onApplyAutoCorrect: (els: DiagramElement[]) => void
}) {
  const [code, setCode] = useState("")
  const [parsed, setParsed] = useState<{ width: number; height: number; elements: DiagramElement[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [leftOCR, setLeftOCR] = useState<OCRWord[] | null>(null)
  const [rightOCR, setRightOCR] = useState<OCRWord[] | null>(null)
  const [compareStatus, setCompareStatus] = useState<"idle" | "done" | "error">("idle")
  const [error, setError] = useState<string | null>(null)

  const rightSVG = useMemo(() => {
    const w = parsed?.width ?? bgNatural?.w ?? 0
    const h = parsed?.height ?? bgNatural?.h ?? 0
    const els = parsed?.elements ?? elements
    if (!w || !h) return null
    return svgFromElements(w, h, els)
  }, [parsed, bgNatural, elements])

  async function handleParse() {
    setError(null)
    try {
      const data = JSON.parse(code)
      if (Array.isArray(data)) {
        setParsed({ width: bgNatural?.w ?? 0, height: bgNatural?.h ?? 0, elements: data as DiagramElement[] })
      } else if (data && Array.isArray(data.elements)) {
        setParsed({ width: data.width ?? bgNatural?.w ?? 0, height: data.height ?? bgNatural?.h ?? 0, elements: data.elements as DiagramElement[] })
      } else {
        throw new Error("Unsupported JSON format. Provide an array of elements or {width,height,elements}.")
      }
    } catch (e: any) {
      setError(e?.message || String(e))
    }
  }

  async function handleFile(file: File) {
    const text = await file.text()
    setCode(text)
  }

  async function runCompare() {
    if (!bgSrc) return
    setLoading(true)
    setError(null)
    setCompareStatus("idle")
    try {
      // Prepare left image
      const leftImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.crossOrigin = "anonymous"
        img.onload = () => resolve(img)
        img.onerror = (e) => reject(e)
        img.src = bgSrc!
      })
      const left = await ocrElementToImage(leftImg)

      // Prepare right image by rasterizing SVG
      if (!rightSVG) throw new Error("No reconstruction available to compare.")
      const rightImg = await imageFromSVG(rightSVG)
      const right = await ocrElementToImage(rightImg)

      setLeftOCR(left.words)
      setRightOCR(right.words)
      setCompareStatus("done")
    } catch (e: any) {
      setError(e?.message || String(e))
      setCompareStatus("error")
    } finally {
      setLoading(false)
    }
  }

  const compare = useMemo(() => {
    if (!leftOCR || !rightOCR) return null
    return compareTexts(leftOCR, rightOCR)
  }, [leftOCR, rightOCR])

  async function handleAutoCorrect() {
    if (!imgEl) return
    setLoading(true)
    setError(null)
    try {
      const res = await autoDetectFromImage(imgEl, {})
      if (res?.elements?.length) {
        onApplyAutoCorrect(res.elements)
      } else {
        setError("Auto-correct did not produce any elements.")
      }
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-base font-semibold">Reconstruction Verification</div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleParse} disabled={!code}>
            <RefreshCcw className="w-4 h-4 mr-2" /> Render Reconstruction
          </Button>
          <Button variant="default" size="sm" onClick={runCompare} disabled={loading || !bgSrc}>
            <Sparkles className="w-4 h-4 mr-2" /> Compare with OCR
          </Button>
          <Button variant="secondary" size="sm" onClick={handleAutoCorrect} disabled={loading || !imgEl}>
            <TriangleAlert className="w-4 h-4 mr-2" /> Auto-correct
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: Original */}
        <div className="border rounded-md overflow-auto">
          <div className="px-3 py-2 border-b text-sm font-medium">Original</div>
          <div className="p-3 relative">
            {bgSrc ? (
              <img src={bgSrc} alt="Original" className="max-w-full h-auto" crossOrigin="anonymous" />
            ) : (
              <div className="text-sm text-muted-foreground">No image uploaded.</div>
            )}
            {/* Text overlay from OCR (left) */}
            {compare && leftOCR && bgNatural && (
              <OverlayWords words={compare.left} imgW={bgNatural.w} imgH={bgNatural.h} />
            )}
          </div>
        </div>

        {/* Right: Reconstructed */}
        <div className="border rounded-md overflow-auto">
          <div className="px-3 py-2 border-b text-sm font-medium">Reconstructed by AI</div>
          <div className="p-3 relative">
            {rightSVG ? (
              <div
                className="max-w-full"
                dangerouslySetInnerHTML={{ __html: rightSVG }}
              />
            ) : (
              <div className="text-sm text-muted-foreground">Paste JSON and click Render Reconstruction.</div>
            )}
            {compare && rightOCR && (bgNatural || (parsed && (parsed.width && parsed.height))) && (
              <OverlayWords words={compare.right} imgW={parsed?.width ?? bgNatural!.w} imgH={parsed?.height ?? bgNatural!.h} />
            )}
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Paste exported JSON</Label>
          <Textarea value={code} onChange={(e) => setCode(e.target.value)} rows={8} placeholder='{"width":1234,"height":567,"elements":[...]}' />
          <div className="flex items-center gap-2">
            <Input type="file" accept="application/json" onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Status</Label>
          <div className="text-sm">
            {compareStatus === "done" && (
              <div className="flex items-center gap-2 text-emerald-600"><CheckCircle2 className="w-4 h-4" /> OCR compare complete. See colored overlays.</div>
            )}
            {compareStatus === "error" && (
              <div className="flex items-center gap-2 text-red-600"><AlertCircle className="w-4 h-4" /> Comparison failed.</div>
            )}
            {error && <div className="text-red-600 text-sm mt-2">{error}</div>}
          </div>
          <Separator />
          <div className="text-xs text-muted-foreground">
            Notes: This MVP compares text via OCR. Geometry comparison can be extended by extracting polylines and shapes into edge maps and computing IoU. TSX parsing is not yet supported here; export JSON for best results.
          </div>
        </div>
      </div>
    </div>
  )
}

function OverlayWords({ words, imgW, imgH }: { words: { word: OCRWord; status: 'matched' | 'partial' | 'missing' }[]; imgW: number; imgH: number }) {
  // render absolute positioned boxes, colored by status
  return (
    <div className="absolute inset-0 pointer-events-none" style={{ width: imgW, height: imgH }}>
      {words.map((w, i) => {
        const b = w.word.bbox
        const color = w.status === 'matched' ? 'rgba(16,185,129,0.25)' : w.status === 'partial' ? 'rgba(234,179,8,0.25)' : 'rgba(239,68,68,0.25)'
        const border = w.status === 'matched' ? '#10b981' : w.status === 'partial' ? '#f59e0b' : '#ef4444'
        const x = b.x0
        const y = b.y0
        const wdt = Math.max(2, b.x1 - b.x0)
        const hgt = Math.max(2, b.y1 - b.y0)
        return (
          <div key={i} style={{ position: 'absolute', left: x, top: y, width: wdt, height: hgt, background: color, border: `1px solid ${border}` }} />
        )
      })}
    </div>
  )
}

