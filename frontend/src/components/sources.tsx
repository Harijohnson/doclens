import { useState } from "react"
import { FileText, GitCompareArrows, Library, LockKeyhole, MoreHorizontal, Plus, RotateCcw, Search, Trash2, UploadCloud } from "lucide-react"
import { Attachment, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Source } from "@/lib/api"
import { cn } from "@/lib/utils"

export type UploadItem = { id: string; filename: string; problem?: string; uploading: boolean }

const stages = {
  queued: "Queued", indexing: "Indexing…", ready: "Ready", failed: "Indexing failed", interrupted: "Interrupted",
}

type Props = {
  sources: Source[]
  uploads: UploadItem[]
  selected: string[]
  disabled: boolean
  openPicker: () => void
  upload: (files: File[]) => void
  dismiss: (id: string) => void
  toggle: (id: string, checked: boolean) => void
  search: (source: Source) => void
  compare: (source: Source) => void
  remove: (source: Source) => void
  retry: (source: Source) => void
}

export function Sources(props: Props) {
  const [dragging, setDragging] = useState(false)
  const ready = props.sources.filter(source => source.status === "ready").length

  return (
    <div className="source-rail">
      <div className="rail-heading">
        <div className="flex items-center gap-2.5"><Library aria-hidden="true" /><h2>Sources</h2></div>
        <Badge variant="secondary" aria-label={ready + " ready sources"}>{ready} ready</Badge>
      </div>
      <div className="rail-scroll">
        <Button
          variant="outline"
          className={cn("drop-zone border-dashed", dragging && "drop-zone-active")}
          disabled={props.disabled}
          onClick={props.openPicker}
          onDragOver={event => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault()
            setDragging(false)
            if (!props.disabled) props.upload(Array.from(event.dataTransfer.files))
          }}
        >
          <span className="drop-icon" aria-hidden="true">
            {props.sources.length ? <Plus /> : <UploadCloud />}
          </span>
          <span>{props.sources.length ? "Add sources" : "Upload sources"}</span>
          <span className="drop-formats">PDF or TXT · Up to 15 MB</span>
        </Button>
        {props.sources.length > 0 && (
          <ul className="sources-list" aria-label="Notebook sources">
            {props.sources.map(source => (
              <li key={source.id}>
                <Attachment size="xs" className="w-full" state={source.status === "ready" ? "done" :
                  source.status === "failed" || source.status === "interrupted" ? "error" : "processing"}>
                  <AttachmentMedia><FileText aria-hidden="true" /></AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle title={source.name}>{source.name}</AttachmentTitle>
                    <AttachmentDescription>
                      {source.kind.toUpperCase()} · {stages[source.status]}
                    </AttachmentDescription>
                  </AttachmentContent>
                  <AttachmentActions className="gap-1">
                    <Checkbox
                      aria-label={"Select " + source.name}
                      checked={props.selected.includes(source.id)}
                      disabled={source.status !== "ready"}
                      onCheckedChange={checked => props.toggle(source.id, checked === true)}
                    />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-xs" aria-label={"Actions for " + source.name}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          <DropdownMenuItem disabled={source.status !== "ready"} onSelect={() => props.search(source)}>
                            <Search /> Search this source
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={source.status !== "ready" || ready < 2} onSelect={() => props.compare(source)}>
                            <GitCompareArrows /> Compare with another source
                          </DropdownMenuItem>
                          {source.retryable && (
                            <DropdownMenuItem onSelect={() => props.retry(source)}>
                              <RotateCcw /> Retry indexing
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => props.remove(source)}>
                            <Trash2 /> Remove source
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </AttachmentActions>
                  {(source.error || source.warning) && (
                    <p className={cn("source-note", source.error && "text-destructive")} role="status">
                      {source.error?.message || source.warning}
                    </p>
                  )}
                </Attachment>
              </li>
            ))}
          </ul>
        )}
        {props.uploads.map(item => (
          <Attachment key={item.id} className="mt-2 w-full" size="xs" state={item.uploading ? "uploading" : "done"}>
            <AttachmentMedia><FileText aria-hidden="true" /></AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle title={item.filename}>{item.filename}</AttachmentTitle>
              <span className="source-note block" role="status">{item.uploading ? "Uploading…" : item.problem}</span>
            </AttachmentContent>
            {!item.uploading && (
              <Button variant="ghost" size="icon-xs" aria-label={"Dismiss upload notice for " + item.filename} onClick={() => props.dismiss(item.id)}>×</Button>
            )}
          </Attachment>
        ))}
      </div>
      <div className="rail-footer">
        <span className="lock-mark"><LockKeyhole aria-hidden="true" /></span>
        <div><strong>Local workspace</strong><p>Files stay on this device.</p></div>
      </div>
    </div>
  )
}
