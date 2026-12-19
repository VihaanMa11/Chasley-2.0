import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrent } from "@/lib/current";
import { resolveKey } from "@/server/storage";

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/)/;

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/files/[...key]">) {
  const cur = await getCurrent();
  if (!cur) return new NextResponse("Unauthorized", { status: 401 });
  const { key } = await ctx.params;
  const joined = key.join("/");
  // files live under the workspace's own folder
  if (!joined.startsWith(`${cur.workspaceId}/`)) return new NextResponse("Not found", { status: 404 });
  const full = resolveKey(joined);
  if (!full) return new NextResponse("Not found", { status: 404 });
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return new NextResponse("Not found", { status: 404 });
  const ext = joined.slice(joined.lastIndexOf(".")).toLowerCase();
  const type = TYPES[ext] ?? "application/octet-stream";
  return new NextResponse(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(info.size),
      "Content-Disposition": INLINE.test(type) ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
