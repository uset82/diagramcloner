export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const target = searchParams.get("url")
  if (!target) {
    return new Response("Missing url", { status: 400 })
  }

  try {
    const res = await fetch(target)
    if (!res.ok) {
      return new Response(`Upstream error: ${res.status}`, { status: 502 })
    }

    const contentType = res.headers.get("content-type") ?? "application/octet-stream"
    const body = await res.arrayBuffer()

    return new Response(body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
      },
    })
  } catch (e: any) {
    return new Response(`Proxy fetch failed: ${e?.message ?? "unknown error"}`, { status: 500 })
  }
}
