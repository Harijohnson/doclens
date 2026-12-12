import { useId, useRef, useState } from "react"
import { FileText, FlaskConical, GitCompareArrows, LoaderCircle, MoreHorizontal, Plus, RotateCcw, Search, Trash2, X } from "lucide-react"
import { IconButton } from "@/components/icon-button"
import { Attachment, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Source } from "@/lib/api"
import { cn } from "@/lib/utils"

export type UploadItem = { id: string; filename: string; problem?: string; uploading: boolean }

const stages = {
  queued: "Queued", indexing: "Indexing…", failed: "Indexing failed", interrupted: "Interrupted",
}

type Props = {
  sources: Source[]
  uploads: UploadItem[]
  selected: string[]
  disabled: boolean
  openPicker: () => void
  samples?: () => void
  sampling: boolean
  upload: (files: File[]) => void
  dismiss: (id: string) => void
  toggle: (id: string, checked: boolean) => void
  toggleAll: (checked: boolean) => void
  search: (source: Source) => void
  compare: (source: Source, control: HTMLButtonElement | null) => void
  remove: (source: Source, control: HTMLButtonElement | null) => void
  retry: (source: Source) => void
}

export function Sources(props: Props) {
  const [dragging, setDragging] = useState(false)
  const idPrefix = useId()
  const actionControls = useRef(new Map<string, HTMLButtonElement>())
  const menuAction = useRef<(() => void) | null>(null)
  const ready = props.sources.filter(source => source.status === "ready").length
  const selection = props.selected.length === 0 ? false : props.selected.length === ready ? true : "indeterminate"

  return (
    <div className="source-rail" data-dragging={dragging}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        if (!props.disabled) setDragging(true)
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={event => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        setDragging(false)
        if (!props.disabled) props.upload(Array.from(event.dataTransfer.files))
      }}>
      <div className="rail-heading">
        <h2>Documents</h2>
        <div className="rail-actions">
          {props.samples && (
            <IconButton label={props.sampling ? "Loading example documents" : "Try example documents"} disabled={props.disabled || props.sampling} onClick={props.samples}>
              {props.sampling ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <FlaskConical aria-hidden="true" />}
            </IconButton>
          )}
          <IconButton label="Upload to document library" tooltip="Upload documents" className="source-add" onClick={props.openPicker} disabled={props.disabled}><Plus aria-hidden="true" /></IconButton>
        </div>
      </div>
      {ready > 0 && (
        <div className="source-bulk">
          <Checkbox id={idPrefix + "-all"} aria-label="Select all ready documents" aria-describedby={idPrefix + "-selection"}
            className="data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground"
            checked={selection} onCheckedChange={checked => props.toggleAll(checked === true)} />
          <label htmlFor={idPrefix + "-all"} id={idPrefix + "-selection"} aria-live="polite">{props.selected.length} of {ready} selected</label>
        </div>
      )}
      <div className="rail-scroll" tabIndex={0} role="region" aria-label="Document library">
        {!props.sources.length && !props.uploads.length && (
          <p className="library-empty">Drop PDFs or text files here.</p>
        )}
        {props.sources.length > 0 && (
          <ul className="sources-list" aria-label="Notebook documents">
            {props.sources.map(source => (
              <li key={source.id}>
                <Attachment size="xs" className="source-row w-full gap-1 rounded-lg border-transparent bg-transparent focus-within:bg-muted hover:bg-muted" state={source.status === "ready" ? "done" :
                  source.status === "failed" || source.status === "interrupted" ? "error" : "processing"}>
                  <div className="source-choice">
                    <Checkbox
                      id={idPrefix + source.id}
                      aria-label={"Select " + source.name}
                      checked={props.selected.includes(source.id)}
                      disabled={source.status !== "ready"}
                      onCheckedChange={checked => props.toggle(source.id, checked === true)}
                    />
                    <label htmlFor={idPrefix + source.id} className={cn("source-label", source.status === "ready" && "cursor-pointer")}>
                      <FileText aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <AttachmentTitle className="line-clamp-2 wrap-anywhere whitespace-normal" title={source.name}>{source.name}</AttachmentTitle>
                        {source.status !== "ready" && <AttachmentDescription>{stages[source.status]}</AttachmentDescription>}
                      </span>
                    </label>
                  </div>
                  <AttachmentActions>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <IconButton size="icon" label={"Actions for " + source.name} tooltip="Document actions" ref={control => {
                          if (control) actionControls.current.set(source.id, control)
                          else actionControls.current.delete(source.id)
                        }}><MoreHorizontal aria-hidden="true" /></IconButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-44" onCloseAutoFocus={event => {
                        const action = menuAction.current
                        menuAction.current = null
                        if (action) {
                          event.preventDefault()
                          action()
                        }
                      }}>
                        <DropdownMenuGroup>
                          <DropdownMenuItem disabled={source.status !== "ready"} onSelect={() => { menuAction.current = () => props.search(source) }}>
                            <Search /> Ask about this document
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={source.status !== "ready" || ready < 2} onSelect={() => {
                            menuAction.current = () => props.compare(source, actionControls.current.get(source.id) ?? null)
                          }}>
                            <GitCompareArrows /> Compare documents
                          </DropdownMenuItem>
                          {source.retryable && (
                            <DropdownMenuItem onSelect={() => props.retry(source)}>
                              <RotateCcw /> Retry indexing
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => {
                            menuAction.current = () => props.remove(source, actionControls.current.get(source.id) ?? null)
                          }}>
                            <Trash2 /> Remove document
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
          <Attachment key={item.id} className="source-row w-full gap-1 rounded-lg border-transparent bg-transparent" size="xs" state={item.uploading ? "uploading" : "done"}>
            <AttachmentMedia className="bg-transparent text-muted-foreground">{item.uploading ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <FileText aria-hidden="true" />}</AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle title={item.filename}>{item.filename}</AttachmentTitle>
              <span className="source-note block" role="status">{item.uploading ? "Uploading…" : item.problem}</span>
            </AttachmentContent>
            {!item.uploading && (
              <IconButton size="icon" label={"Dismiss upload notice for " + item.filename} tooltip="Dismiss upload notice" onClick={() => props.dismiss(item.id)}><X aria-hidden="true" /></IconButton>
            )}
          </Attachment>
        ))}
      </div>
    </div>
  )
}
