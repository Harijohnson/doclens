import type { Ref } from "react"
import { ChevronDown, FileText, LoaderCircle, MessageSquarePlus, RotateCcw, Search, X } from "lucide-react"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { Evidence, Excerpt, Passage } from "@/lib/api"

export type OpenReader = { evidence: Evidence; passage?: Passage; error?: string }

type Props = {
  reader: OpenReader
  titleRef: Ref<HTMLHeadingElement>
  close: () => void
  ask: (passage: Passage) => void
  search: (passage: Passage) => void
  retry: () => void
}

function Neighbor({ excerpt, label }: { excerpt: Excerpt; label: string }) {
  return (
    <Collapsible className="flex flex-col gap-2">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="reviewed-trigger">
          {label} · {excerpt.locator} <ChevronDown data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent><p className="context-text">{excerpt.text}</p></CollapsibleContent>
    </Collapsible>
  )
}

export function EvidenceReader({ reader, titleRef, close, ask, search, retry }: Props) {
  const { passage } = reader
  return (
    <div className="reader-panel">
      <div className="rail-heading">
        <h2 ref={titleRef} tabIndex={-1}>Evidence</h2>
        <div className="rail-actions">
          {passage && (
            <>
              <IconButton label="Ask about this passage" variant="secondary" onClick={() => ask(passage)}><MessageSquarePlus aria-hidden="true" /></IconButton>
              <IconButton label="Search this source" onClick={() => search(passage)}><Search aria-hidden="true" /></IconButton>
            </>
          )}
          <IconButton label="Close evidence" onClick={close}><X aria-hidden="true" /></IconButton>
        </div>
      </div>
      <div className="reader-document" tabIndex={0} role="region" aria-label="Source passage">
        <div className="reader-filename">
          <FileText aria-hidden="true" />
          <div className="min-w-0">
            <p className="wrap-break-word">{reader.evidence.name}</p>
            <p className="reader-location">{reader.evidence.locator}</p>
          </div>
        </div>
        {reader.error && <div role="alert" className="reader-error">
          <p>{reader.error}</p>
          <IconButton label="Retry passage" onClick={retry}><RotateCcw aria-hidden="true" /></IconButton>
        </div>}
        {!reader.error && !passage && <p className="turn-progress" role="status"><LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> Opening passage…</p>}
        {passage && (
          <div className="excerpt-stack">
            {passage.before && <Neighbor excerpt={passage.before} label="Earlier context" />}
            <div className="cited-excerpt">
              <p className="context-label">Cited passage</p>
              <blockquote>{passage.text}</blockquote>
            </div>
            {passage.after && <Neighbor excerpt={passage.after} label="Later context" />}
          </div>
        )}
      </div>
    </div>
  )
}
