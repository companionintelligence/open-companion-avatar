// Only the exact same-origin paths added to _routes.json by splitPocket.
// The SDK resumes downloads with single ranges. Keep at most one part in
// memory and stop reading when a client cancels a header probe.
function rangeFor(header, size) {
  if (header === null) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start <= end) return [start, end];
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const { origin, pathname } = new URL(request.url);
  const index = await env.ASSETS.fetch(origin + "/pocket/parts.json");
  if (!index.ok) return new Response(null, { status: 503 });
  const manifest = await index.json();
  if (!Object.hasOwn(manifest, pathname))
    return new Response(null, { status: 404 });
  const { id, size, width } = manifest[pathname];
  const range = request.headers.get("Range");
  const bounds = rangeFor(range, size);
  if (!bounds)
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": "bytes */" + size },
    });
  const [first, last] = bounds;
  const length = last - first + 1;
  const headers = new Headers({
    "Content-Type": pathname.endsWith(".wasm")
      ? "application/wasm"
      : "application/octet-stream",
    "Content-Length": String(length),
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=0, must-revalidate, no-transform",
    "X-Content-Type-Options": "nosniff",
    ETag: '"' + id + '"',
  });
  if (range)
    headers.set("Content-Range", "bytes " + first + "-" + last + "/" + size);
  const init = { headers, status: range ? 206 : 200 };
  if (request.method === "HEAD") return new Response(null, init);
  let offset = first;
  const body = new ReadableStream({
    async pull(controller) {
      const i = Math.floor(offset / width);
      const part = await env.ASSETS.fetch(
        origin + "/assets/pocket-parts/" + id + "-" + i + ".bin",
      );
      if (part.status !== 200) throw Error("Pocket part unavailable");
      const bytes = new Uint8Array(await part.arrayBuffer());
      if (bytes.length !== Math.min(width, size - i * width))
        throw Error("Incomplete Pocket part");
      const view = bytes.subarray(offset - i * width, last + 1 - i * width);
      controller.enqueue(view);
      offset += view.length;
      if (offset > last) controller.close();
    },
  });
  // Workers computes Content-Length from the stream type.
  if (typeof globalThis.FixedLengthStream === "function") {
    const pipe = new globalThis.FixedLengthStream(length);
    body.pipeTo(pipe.writable).catch(() => {}); // Canceled client or failed read also aborts the response.
    return new Response(pipe.readable, init);
  }
  return new Response(body, init);
}
