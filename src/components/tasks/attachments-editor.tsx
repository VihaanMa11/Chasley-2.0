"use client";

import { FileText, ImageIcon, Link2, Loader2, Mic, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AttachmentInput } from "@/lib/types";

export async function uploadFile(file: Blob, name: string, kind?: "voice"): Promise<AttachmentInput> {
  const fd = new FormData();
  fd.append("file", file, name);
  if (kind) fd.append("kind", kind);
  const res = await fetch("/api/uploads", { method: "POST", body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Upload failed.");
  return data as AttachmentInput;
}

function VoiceRecorder({ onDone }: { onDone: (a: AttachmentInput) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setBusy(true);
        try {
          const type = mr.mimeType || "audio/webm";
          const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
          onDone(await uploadFile(new Blob(chunks, { type }), `voice-note.${ext}`, "voice"));
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      };
      mr.start();
      setRec(mr);
    } catch {
      toast.error("Microphone not available. Allow microphone access in your browser.");
    }
  };
  if (busy)
    return (
      <Button type="button" variant="outline" size="sm" disabled>
        <Loader2 className="animate-spin" /> Saving…
      </Button>
    );
  return rec ? (
    <Button
      type="button"
      variant="destructive"
      size="sm"
      onClick={() => {
        rec.stop();
        setRec(null);
      }}
    >
      <Square /> Stop recording
    </Button>
  ) : (
    <Button type="button" variant="outline" size="sm" onClick={start}>
      <Mic /> Voice note
    </Button>
  );
}

function LinkAdder({ onAdd }: { onAdd: (a: AttachmentInput) => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Link2 /> Link
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2">
        <Input placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Link URL" />
        <Input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Link name" />
        <Button
          type="button"
          size="sm"
          className="w-full"
          onClick={() => {
            try {
              const u = new URL(url.trim());
              if (!/^https?:$/.test(u.protocol)) throw new Error();
              onAdd({ kind: "link", name: name.trim() || u.hostname, url: u.toString() });
              setUrl("");
              setName("");
              setOpen(false);
            } catch {
              toast.error("Enter a full web address starting with http:// or https://");
            }
          }}
        >
          Add link
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function AttachmentChips({ value, onRemove }: { value: AttachmentInput[]; onRemove?: (i: number) => void }) {
  if (!value.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {value.map((a, i) => {
        const Icon = a.kind === "image" ? ImageIcon : a.kind === "voice" ? Mic : a.kind === "link" ? Link2 : FileText;
        return (
          <li key={i} className="inline-flex max-w-60 items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-xs">
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate">{a.name}</span>
            {onRemove && (
              <button type="button" aria-label={`Remove ${a.name}`} onClick={() => onRemove(i)} className="text-muted-foreground hover:text-foreground">
                <X className="size-3" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function AttachmentsEditor({ value, onChange }: { value: AttachmentInput[]; onChange: (v: AttachmentInput[]) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const add = (a: AttachmentInput) => onChange([...value, a]);
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files);
    setUploading((n) => n + list.length);
    const added: AttachmentInput[] = [];
    for (const f of list) {
      try {
        added.push(await uploadFile(f, f.name));
      } catch (e) {
        toast.error(`${f.name}: ${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    onChange([...value, ...added]);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => (onFiles(e.target.files), (e.target.value = ""))} />
        <input ref={imgRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => (onFiles(e.target.files), (e.target.value = ""))} />
        <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
          <FileText /> File
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => imgRef.current?.click()}>
          <ImageIcon /> Image
        </Button>
        <VoiceRecorder onDone={add} />
        <LinkAdder onAdd={add} />
        {uploading > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Uploading {uploading}…
          </span>
        )}
      </div>
      <AttachmentChips value={value} onRemove={(i) => onChange(value.filter((_, j) => j !== i))} />
    </div>
  );
}
