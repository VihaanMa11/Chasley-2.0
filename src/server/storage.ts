import path from "node:path";

export function uploadRoot(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./data/uploads");
}

/** Resolve a storage key to a path inside the upload root, refusing anything that escapes it. */
export function resolveKey(key: string): string | null {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes("..")) return null;
  const full = path.resolve(uploadRoot(), key);
  return full.startsWith(uploadRoot() + path.sep) ? full : null;
}

export const fileUrl = (key: string) => `/api/files/${key}`;
