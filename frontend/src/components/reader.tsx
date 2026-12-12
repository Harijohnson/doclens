import { BookOpen, ChevronDown, FileText, MessageSquarePlus, Quote, Search, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import type { Evidence, Excerpt, Passage } from "@/lib/api"

export type OpenReader = { evidence: Evidence; passage?: Passage; error?: string }

type Props = {
  reader: OpenReader | null
  close: () => void
  ask: (passage: Passage) => void
  search: (passage: Passage) => void
  retry: () => void
  desktop?: boolean
}

function Neighbor({ excerpt, label }: { excerpt: Excerpt; label: string }) {
  return (
    <Collapsible className="flex flex-col gap-2">
      <CollapsibleTrigger asChild>
        <Button variant="outline" size="sm" className="reviewed-trigger">
          {label} · {excerpt.locator} <ChevronDown data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent><p className="context-text">{excerpt.text}</p></CollapsibleContent>
    </Collapsible>
  )
}

export function EvidenceReader({ reader, close, ask, search, retry, desktop }: Props) {
  const passage = reader?.passage
  return (
    <div className="reader-panel">
      <div className="rail-heading">
        <div className="flex items-center gap-2.5"><BookOpen aria-hidden="true" /><h2>Evidence</h2></div>
        {reader && desktop && (
          <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close evidence">
            <X />
          </Button>
        )}
      </div>
      {!reader ? (
        <Empty className="reader-empty">
          <EmptyHeader>
            <div className="quote-mark"><Quote aria-hidden="true" /></div>
            <EmptyTitle className="font-sans">No passage selected</EmptyTitle>
            <EmptyDescription>Open a citation or evidence preview to read the original passage in context.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="reader-document" tabIndex={0} aria-label="Source passage">
            <div className="reader-filename">
              <span className="reader-file-icon"><FileText aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="break-words">{reader.evidence.name}</p>
                <Badge variant="secondary">{reader.evidence.locator}</Badge>
              </div>
            </div>
            {reader.error && <div role="alert" className="reader-error">
              {reader.error} <Button variant="link" size="sm" onClick={retry}>Retry</Button>
            </div>}
            {!reader.error && !passage && <p className="text-sm text-muted-foreground" role="status">Opening passage…</p>}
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
          {passage && (
            <div className="reader-actions">
              <Button onClick={() => ask(passage)}><MessageSquarePlus data-icon="inline-start" /> Ask about this passage</Button>
              <Button variant="outline" onClick={() => search(passage)}><Search data-icon="inline-start" /> Search this paper</Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
