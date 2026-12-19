"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import { useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { createGroupAction, updateGroupAction } from "@/app/(app)/groups/actions";
import { MultiSelect, type Option } from "@/components/multi-select";
import { uploadFile } from "@/components/tasks/attachments-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useWorkspace } from "@/components/workspace-context";
import { ROLE_LABEL } from "@/lib/types";
import type { GroupSummary } from "@/server/groups";
import { GroupAvatar } from "./group-avatar";

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const MAX_IMAGE_MB = 5;

export function GroupDialog({
  open,
  onOpenChange,
  group,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** the group to edit; leave out to create one */
  group?: GroupSummary | null;
  onSaved?: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        {/* the form mounts each time the dialog opens, so it always starts from the group's current values */}
        <GroupForm key={group?.id ?? "new"} group={group ?? null} onSaved={onSaved} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function GroupForm({ group, onSaved, onClose }: { group: GroupSummary | null; onSaved?: (id: string) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [isPublic, setIsPublic] = useState(group?.isPublic ?? false);
  const [imageUrl, setImageUrl] = useState<string | null>(group?.imageUrl ?? null);
  const [memberIds, setMemberIds] = useState<string[]>(group?.memberIds ?? [ws.me.id]);
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const options: Option[] = useMemo(
    () => ws.members.map((m) => ({ value: m.id, label: m.id === ws.me.id ? `${m.name} (me)` : m.name, hint: ROLE_LABEL[m.role] })),
    [ws.members, ws.me.id],
  );

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    const ext = IMAGE_TYPES[file.type];
    if (!ext) return void toast.error("Use a PNG, JPG, GIF or WebP image.");
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) return void toast.error(`Images can be up to ${MAX_IMAGE_MB} MB.`);
    setUploading(true);
    try {
      const a = await uploadFile(file, `group.${ext}`);
      setImageUrl(`/api/files/${a.storageKey}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = { name, description: description || null, isPublic, imageUrl, memberIds };
    start(async () => {
      if (group) {
        const res = await updateGroupAction(group.id, input);
        if (!res.ok) return void toast.error(res.error);
        toast.success("Group saved");
        onSaved?.(group.id);
      } else {
        const res = await createGroupAction(input);
        if (!res.ok) return void toast.error(res.error);
        toast.success("Group created");
        onSaved?.(res.data);
      }
      onClose();
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{group ? "Edit group" : "New group"}</DialogTitle>
        <DialogDescription>Members see the group and its tasks. A public group is open to everyone.</DialogDescription>
      </DialogHeader>
      <form id="group-form" onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-3">
          <GroupAvatar name={name || "?"} id={group?.id ?? "new"} src={imageUrl} className="size-14" />
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              id="group-image"
              onChange={(e) => pickImage(e.target.files?.[0])}
            />
            <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              {imageUrl ? "Change picture" : "Add picture"}
            </Button>
            {imageUrl && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setImageUrl(null)}>
                <X /> Remove
              </Button>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="g-name">Name *</Label>
            <span className="text-xs text-muted-foreground">{name.length}/100</span>
          </div>
          <Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoFocus />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="g-desc">Description</Label>
            <span className="text-xs text-muted-foreground">{description.length}/500</span>
          </div>
          <Textarea id="g-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="g-members">Members</Label>
          <MultiSelect id="g-members" options={options} value={memberIds} onChange={setMemberIds} placeholder="Choose people" />
          {!group && <p className="text-xs text-muted-foreground">You are added as a member.</p>}
        </div>
        <label className="flex items-start justify-between gap-4 rounded-lg border px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium">Public group</span>
            <span className="block text-xs text-muted-foreground">Everyone in the workspace can see it and add tasks to it.</span>
          </span>
          <Switch checked={isPublic} onCheckedChange={setIsPublic} aria-label="Public group" className="mt-0.5" />
        </label>
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form="group-form" disabled={pending || uploading}>
          {pending && <Loader2 className="animate-spin" />}
          {group ? "Save changes" : "Create group"}
        </Button>
      </DialogFooter>
    </>
  );
}
