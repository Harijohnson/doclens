import type { Ref } from "react"
import { ChevronDown, ExternalLink, FileText, LoaderCircle, MessageSquarePlus, RotateCcw, Search, X } from "lucide-react"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { api, type Evidence, type Excerpt, type Passage } from "@/lib/api"

export type OpenReader = { evidence: Evidence; quote?: string; passage?: Passage; error?: string }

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

function PassageHighlight({ text, quote }: { text: string; quote?: string }) {
  const words = quote?.match(/\S+/g)
  if (!words) return text
  const pattern = words.map(word => word.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")).join("\\s+")
  const match = new RegExp(pattern).exec(text)
  if (!match) return text
  return (
    <>
      {text.slice(0, match.index)}
      <mark>{match[0]}</mark>
      {text.slice(match.index + match[0].length)}
    </>
  )
}

export function EvidenceReader({ reader, titleRef, close, ask, search, retry }: Props) {
  const { passage, quote } = reader
  const original = passage?.original
  const pdf = original?.kind === "pdf" ? original : null
  const text = original?.kind === "txt" ? original : null
  return (
    <div className="reader-panel">
      <div className="rail-heading">
        <h2 ref={titleRef} tabIndex={-1}>Evidence</h2>
        <div className="rail-actions">
          {passage && (
            <>
              <IconButton label="Ask about this passage" variant="secondary" onClick={() => ask(passage)}><MessageSquarePlus aria-hidden="true" /></IconButton>
              <IconButton label="Ask about this document" onClick={() => search(passage)}><Search aria-hidden="true" /></IconButton>
            </>
          )}
          <IconButton label="Close evidence" onClick={close}><X aria-hidden="true" /></IconButton>
        </div>
      </div>
      <div className="reader-document" tabIndex={0} role="region" aria-label="Source passage">
        <div className="reader-source">
          <div className="reader-filename">
            <span className="reader-file-icon"><FileText aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="wrap-break-word">{reader.evidence.name}</p>
              <p className="reader-location">{reader.evidence.locator}</p>
            </div>
          </div>
          {pdf && (
            <Button asChild variant="outline" className="self-start rounded-lg">
              <a href={api.pdfPage(reader.evidence.document_id, pdf.page)} target="_blank" rel="noopener noreferrer"
                aria-label={"Open PDF page " + pdf.page + " in a new tab"}>
                Open PDF page <ExternalLink data-icon="inline-end" aria-hidden="true" />
              </a>
            </Button>
          )}
        </div>
        {reader.error && <div role="alert" className="reader-error">
          <p>{reader.error}</p>
          <IconButton label="Retry passage" onClick={retry}><RotateCcw aria-hidden="true" /></IconButton>
        </div>}
        {!reader.error && !passage && <p className="turn-progress" role="status"><LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> Opening passage…</p>}
        {passage && (
          <div className="excerpt-stack">
            <div className="cited-excerpt">
              <p className="context-label">{text ? "Original text" : "Cited passage"}</p>
              <blockquote className={text ? "original-text" : undefined}>
                {text?.truncated_before && <span aria-hidden="true">…</span>}
                {text?.before}
                <PassageHighlight text={passage.text} quote={quote ?? (text ? passage.text : undefined)} />
                {text?.after}
                {text?.truncated_after && <span aria-hidden="true">…</span>}
              </blockquote>
            </div>
            {!original && <p className="reader-original-hint">Upload the same file again, then reopen this passage to view the original.</p>}
            {passage.before && (!text || passage.before.locator !== passage.locator) && <Neighbor excerpt={passage.before} label="Previous passage" />}
            {passage.after && (!text || passage.after.locator !== passage.locator) && <Neighbor excerpt={passage.after} label="Next passage" />}
          </div>
        )}
      </div>
    </div>
  )
}
