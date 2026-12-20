import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrent } from "@/lib/current";
import { resolveKey } from "@/server/storage";
import { canOpenFile } from "@/server/tasks";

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
  // only files in the user's own workspace, and a task's files only for people who can see the task;
  // "Not found" either way, so a refusal doesn't confirm that the file exists
  if (!(await canOpenFile(cur, joined))) return new NextResponse("Not found", { status: 404 });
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
