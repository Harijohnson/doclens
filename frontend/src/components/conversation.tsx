import type { ReactNode } from "react"
import { BookOpen, CircleAlert, FileUp, Link2, LoaderCircle, MessageCircleMore, RotateCcw, Search } from "lucide-react"
import { IconButton } from "@/components/icon-button"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Message, MessageAvatar, MessageContent, MessageHeader } from "@/components/ui/message"
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller"
import { turnActive, type Evidence, type Turn } from "@/lib/api"

type OpenEvidence = (evidence: Evidence, control: HTMLButtonElement, quote?: string) => void

function scopeLabel(turn: Turn) {
  const names = turn.scope.sources.map(source => source.name)
  if (turn.scope.mode === "passage") return "Passage in " + (names[0] ?? "removed document")
  if (turn.scope.mode === "compare") return "Comparison · " + names.join(" + ")
  if (turn.scope.mode === "selected" && names.length === 1) return names[0]
  return names.length ? names.length + (names.length === 1 ? " document" : " documents") : "Document removed"
}

function Citation({ evidence, quote, onOpen }: { evidence: Evidence; quote?: string; onOpen: OpenEvidence }) {
  const label = "Open cited passage from " + evidence.name + ", " + evidence.locator
  return <IconButton label={label} tooltip={evidence.name + " · " + evidence.locator} size="icon-sm" className="citation"
    onClick={event => onOpen(evidence, event.currentTarget, quote)}><Link2 aria-hidden="true" /></IconButton>
}

function MatchedPassages({ evidence, onOpen }: { evidence: Evidence[]; onOpen: OpenEvidence }) {
  return (
    <div className="matched-passages" role="group" aria-label="Matched passages">
      <span>Review passages</span>
      {evidence.map(item => {
        const location = item.name + " · " + item.locator
        return <Button key={item.id} variant="outline" size="sm" title={location} aria-label={"Open matched passage from " + location}
          onClick={event => onOpen(item, event.currentTarget)}>
          <Link2 data-icon="inline-start" aria-hidden="true" /> {item.locator}
        </Button>
      })}
    </div>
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
      {!format && claims.length > 0 && (
        <p className="text-xs font-medium text-muted-foreground">
          Earlier AI answer. Check against the documents.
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
                  return evidence && <Citation key={id} evidence={evidence} quote={excerpts ? item.text : undefined} onOpen={onOpen} />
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
  queued: "Waiting in queue…", retrieving: "Searching documents…", evidence_ready: "Preparing your answer…",
}

function TurnEntry({ turn, onOpen, retry, widen }: {
  turn: Turn; onOpen: OpenEvidence; retry: (turn: Turn) => void; widen: (turn: Turn) => void
}) {
  const pending = pendingStatus[turn.status]
  const retryable = turn.status === "failed" || turn.status === "interrupted"
  return (
    <article className="turn-entry" aria-label="Research turn">
      <Message align="end">
        <MessageContent>
          <MessageHeader><span className="sr-only">You · </span><span className="truncate" title={scopeLabel(turn)}>{scopeLabel(turn)}</span></MessageHeader>
          <Bubble align="end" variant="secondary"><BubbleContent className="whitespace-pre-wrap">{turn.question}</BubbleContent></Bubble>
        </MessageContent>
      </Message>
      {turn.status === "removed" ? (
        <Marker variant="border" role="status"><MarkerContent>Answer removed with its document</MarkerContent></Marker>
      ) : (
        <Message align="start">
          <MessageAvatar className="self-start"><span className="assistant-mark"><MessageCircleMore aria-hidden="true" /></span></MessageAvatar>
          <MessageContent className="flex-1">
            <MessageHeader className="sr-only">DocLens</MessageHeader>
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
                    <IconButton className="self-start" label="Search all ready documents" onClick={() => widen(turn)}><Search aria-hidden="true" /></IconButton>
                  )}
                  {retryable && (
                    <div className="turn-failure">
                      <p className="answer-gap" role="status"><CircleAlert aria-hidden="true" />{turn.error?.message ?? "This answer was interrupted."}</p>
                      <IconButton label="Retry answer" onClick={() => retry(turn)}><RotateCcw aria-hidden="true" /></IconButton>
                    </div>
                  )}
                  {(pending || retryable) && turn.evidence.length > 0 && <MatchedPassages evidence={turn.evidence} onOpen={onOpen} />}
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

type WelcomeProps = {
  ready: boolean
  processing: boolean
  disabled: boolean
  sampling: boolean
  showSuggestions: boolean
  onUpload: () => void
  onSample: () => void
  onSuggest: (question: string) => void
}

export function Welcome({ ready, processing, disabled, sampling, showSuggestions, onUpload, onSample, onSuggest }: WelcomeProps) {
  return (
    <Empty className="m-auto gap-5 px-0 py-7">
      <EmptyHeader className="max-w-lg gap-3">
        <EmptyMedia variant="icon" className="size-14 rounded-2xl bg-secondary text-primary [&_svg]:size-7">
          <BookOpen strokeWidth={1.6} aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={1} className="text-balance text-[clamp(1.75rem,3.4vw,2.75rem)] leading-tight font-semibold tracking-[-0.05em]">
          {ready ? "Ask about your documents" : processing ? "Preparing your documents" : "Start with a document"}
        </EmptyTitle>
        <EmptyDescription className="max-w-[42ch]">
          {ready ? "Follow a citation in an answer to read the original passage."
            : processing ? "You can draft a question while your documents are being indexed."
            : "Add a PDF or text file to ask questions and see where each answer comes from."}
        </EmptyDescription>
      </EmptyHeader>
      {!ready && !processing && <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onUpload} disabled={disabled}><FileUp data-icon="inline-start" />Upload documents</Button>
        <Button onClick={onSample} disabled={disabled || sampling} variant="outline">{sampling ? "Loading examples..." : "Try example documents"}</Button>
      </div>}
      {ready && showSuggestions && <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => onSuggest("What are the main findings?")}>Explore main findings</Button>
        <Button variant="outline" onClick={() => onSuggest("What limitations are mentioned?")}>Find limitations</Button>
      </div>}
    </Empty>
  )
}
