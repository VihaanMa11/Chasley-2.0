import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrent } from "@/lib/current";
import { uploadRoot } from "@/server/storage";

const MAX_BYTES = Number(process.env.UPLOAD_MAX_MB ?? 25) * 1024 * 1024;

export async function POST(req: NextRequest) {
  const cur = await getCurrent();
  if (!cur) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (file.size > MAX_BYTES)
    return NextResponse.json({ error: `Files can be up to ${MAX_BYTES / 1024 / 1024} MB.` }, { status: 413 });

  const ext = (path.extname(file.name).toLowerCase().match(/^\.[a-z0-9]{1,8}$/)?.[0] ?? "").replace("..", ".");
  const now = new Date();
  const dir = `${cur.workspaceId}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const key = `${dir}/${randomUUID()}${ext}`;
  await mkdir(path.join(uploadRoot(), dir), { recursive: true });
  await writeFile(path.join(uploadRoot(), key), Buffer.from(await file.arrayBuffer()));

  const mime = file.type || "application/octet-stream";
  const hinted = String(form?.get("kind") ?? "");
  const kind = hinted === "voice" ? "voice" : mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "voice" : "file";
  return NextResponse.json({ storageKey: key, name: file.name.slice(0, 200) || "file", mime, size: file.size, kind });
}
