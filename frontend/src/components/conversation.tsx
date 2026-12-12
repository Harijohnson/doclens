import { useState, type ReactNode } from "react"
import { ArrowUpRight, BookOpen, ChevronDown, CircleAlert, FileText, LoaderCircle, MessageSquareText, Plus, Quote, RotateCcw, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Message, MessageAvatar, MessageContent, MessageHeader } from "@/components/ui/message"
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller"
import { turnActive, type Evidence, type Turn } from "@/lib/api"

type OpenEvidence = (evidence: Evidence, control: HTMLButtonElement) => void

function scopeLabel(turn: Turn) {
  const names = turn.scope.sources.map(source => source.name)
  if (turn.scope.mode === "passage") return "Exact passage" + (names[0] ? " · " + names[0] : "")
  if (turn.scope.mode === "compare") return "Comparison · " + names.join(" + ")
  if (turn.scope.mode === "selected" && names.length === 1) return names[0]
  return names.length ? names.length + (names.length === 1 ? " source" : " sources") : "Source removed"
}

function Citation({ evidence, onOpen }: { evidence: Evidence; onOpen: OpenEvidence }) {
  const label = "Citation " + evidence.id + ", " + evidence.name + ", " + evidence.locator
  return <Button variant="secondary" size="xs" className="citation" title={label} aria-label={label}
    onClick={event => onOpen(evidence, event.currentTarget)}>{evidence.id}</Button>
}

function EvidenceCards({ evidence, onOpen }: { evidence: Evidence[]; onOpen: OpenEvidence }) {
  return (
    <ul className="evidence-grid">
      {evidence.map(item => (
        <li key={item.id} className="min-w-0">
          <Button variant="outline" className="evidence-card h-full min-h-24 w-full flex-col items-stretch justify-start text-left whitespace-normal"
            onClick={event => onOpen(item, event.currentTarget)}>
            <span className="evidence-card-heading"><span className="card-index">{item.id}</span><span className="truncate">{item.name}</span><ArrowUpRight /></span>
            <span className="evidence-location">{item.locator}</span>
            <span className="evidence-quote">{item.preview}{item.truncated ? "…" : ""}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

function TurnAnswer({ turn, onOpen }: { turn: Turn; onOpen: OpenEvidence }) {
  if (!turn.answer) return null
  const { claims, gaps, outcome, format } = turn.answer
  const excerpts = format === "source_excerpts"
  const comparison = turn.scope.mode === "compare"
  const groups = comparison ? (["A", "B", null] as const) : ([null] as const)

  return (
    <div className="answer-text">
      {outcome === "insufficient_evidence" && (
        <p className="answer-gap"><CircleAlert aria-hidden="true" /> Insufficient evidence</p>
      )}
      {claims.length > 0 && (
        <p className="text-xs font-medium text-muted-foreground">
          {excerpts ? "Source excerpts" : "Earlier AI answer. Check against the sources."}
        </p>
      )}
      {groups.map((side, index) => {
        const groupClaims = claims.filter(entry => entry.source === side)
        const groupGaps = gaps.filter(entry => entry.source === side)
        if (!groupClaims.length && !groupGaps.length) return null
        return (
          <section key={side ?? "summary"} className="answer-section">
            {comparison && <h3>{side ? turn.scope.sources[index]?.name : "Comparison"}</h3>}
            {groupClaims.map((item, order) => (
              <p key={order}>
                {excerpts ? <q>{item.text}</q> : item.text}
                {item.citations.map(id => {
                  const evidence = turn.evidence.find(entry => entry.id === id)
                  return evidence && <Citation key={id} evidence={evidence} onOpen={onOpen} />
                })}
              </p>
            ))}
            {groupGaps.map((item, order) => <p key={"gap-" + order}>{item.text}</p>)}
          </section>
        )
      })}
    </div>
  )
}

const pendingStatus: Partial<Record<Turn["status"], string>> = {
  queued: "Queued…", retrieving: "Searching sources…", evidence_ready: "Selecting source excerpts…",
}

function TurnEntry({ turn, onOpen, retry, widen }: {
  turn: Turn; onOpen: OpenEvidence; retry: (turn: Turn) => void; widen: (turn: Turn) => void
}) {
  const pending = pendingStatus[turn.status]
  const retryable = turn.status === "failed" || turn.status === "interrupted"
  const [reviewed, setReviewed] = useState<boolean>()
  return (
    <article className="turn-entry" aria-label="Research turn">
      <Message align="end">
        <MessageContent>
          <MessageHeader><span>You</span><Badge variant="outline" className="max-w-60"><span className="truncate">{scopeLabel(turn)}</span></Badge></MessageHeader>
          <Bubble align="end" variant="secondary"><BubbleContent className="whitespace-pre-wrap">{turn.question}</BubbleContent></Bubble>
        </MessageContent>
      </Message>
      {turn.status === "removed" ? (
        <Marker variant="border" role="status"><MarkerContent>Answer removed with a source</MarkerContent></Marker>
      ) : (
        <Message align="start">
          <MessageAvatar className="self-start"><span className="assistant-mark"><BookOpen aria-hidden="true" /></span></MessageAvatar>
          <MessageContent className="flex-1">
            <MessageHeader><span className="font-semibold text-foreground">DocLens</span></MessageHeader>
            <Bubble variant="ghost" className="w-full">
              <BubbleContent className="w-full">
                <div className="flex flex-col gap-3">
                  {pending && (
                    <p className="turn-progress" role="status"><LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
                      {pending}
                    </p>
                  )}
                  <TurnAnswer turn={turn} onOpen={onOpen} />
                  {turn.status === "insufficient_evidence" && turn.scope.mode !== "all" && (
                    <Button className="self-start" variant="outline" size="sm" onClick={() => widen(turn)}>Search all ready sources</Button>
                  )}
                  {retryable && (
                    <div className="turn-failure" role="status">
                      <CircleAlert aria-hidden="true" />
                      <div><p>{turn.error?.message ?? "This answer was interrupted."}</p>
                        <Button variant="outline" size="sm" className="mt-2" onClick={() => retry(turn)}>
                          <RotateCcw data-icon="inline-start" /> Retry answer
                        </Button>
                      </div>
                    </div>
                  )}
                  {turn.evidence.length > 0 && (
                    <Collapsible className="flex flex-col gap-2" open={reviewed ?? Boolean(pending || retryable)}
                      onOpenChange={setReviewed}>
                      {pending ? (
                        <p className="evidence-status" role="status"><Quote aria-hidden="true" /> Evidence found</p>
                      ) : (
                      <CollapsibleTrigger asChild>
                        <Button variant="outline" size="sm" className="reviewed-trigger">
                          <Quote data-icon="inline-start" /> Retrieved evidence <span>({turn.evidence.length})</span>
                          <ChevronDown data-icon="inline-end" />
                        </Button>
                      </CollapsibleTrigger>
                      )}
                      <CollapsibleContent>
                        <EvidenceCards evidence={turn.evidence} onOpen={(item, control) => {
                          setReviewed(true)
                          onOpen(item, control)
                        }} />
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </div>
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      )}
    </article>
  )
}

export function Conversation({ turns, onOpen, retry, widen, children }: {
  turns: Turn[]; onOpen: OpenEvidence; retry: (turn: Turn) => void; widen: (turn: Turn) => void; children: ReactNode
}) {
  if (!turns.length) return <div className="welcome-scroll">{children}</div>
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="flex-1">
        <MessageScrollerViewport aria-label="Conversation history">
          <MessageScrollerContent className="thread">
            {turns.map((turn, index) => (
              <MessageScrollerItem key={turn.id} messageId={turn.id}
                scrollAnchor={index === turns.length - 1 && turnActive(turn)}>
                <TurnEntry turn={turn} onOpen={onOpen} retry={retry} widen={widen} />
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

export function Welcome({ ready, add, samples, loading, prompt }: {
  ready: boolean; add: () => void; samples: () => void; loading: boolean;
  prompt: (text: string) => void
}) {
  return (
    <div className="welcome">
      <div className="welcome-symbol" aria-hidden="true"><BookOpen strokeWidth={1.55} /></div>
      <h1>Ask your documents.</h1>
      <p>{ready ? "Ask a question about your sources. Open a citation to read the passage behind an answer."
        : "Upload papers and notes, ask a question, and trace answers back to the passages that support them."}</p>
      {ready ? (
        <div className="starter-prompts">
          <Button variant="outline" onClick={() => prompt("What are the main findings in these sources?")}>
            <MessageSquareText data-icon="inline-start" /> Explore the main findings
          </Button>
          <Button variant="outline" onClick={() => prompt("What limitations do the sources mention?")}>
            <Search data-icon="inline-start" /> Find the limitations
          </Button>
        </div>
      ) : (
        <div className="welcome-actions">
          <Button size="lg" onClick={add} disabled={loading}><Plus data-icon="inline-start" /> Add sources</Button>
          <Button size="lg" variant="outline" onClick={samples} disabled={loading}>
            {loading ? <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" /> : <FileText data-icon="inline-start" />}
            Try sample sources
          </Button>
        </div>
      )}
    </div>
  )
}

