import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ArrowUp, BookOpen, ChevronDown, ChevronRight, CircleAlert, FolderOpen, GitCompareArrows, Layers3, LoaderCircle, MessageSquareText, PanelLeft, Quote, X } from "lucide-react"
import { Conversation, Welcome } from "@/components/conversation"
import { EvidenceReader, type OpenReader } from "@/components/reader"
import { Sources, type UploadItem } from "@/components/sources"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { api, errorMessage, turnActive, type Evidence, type Passage, type Scope, type Source, type Turn } from "@/lib/api"
import { useWorkspace } from "@/lib/use-workspace"

const readerQuery = "(min-width: 1100px)"
const draftKey = "doclens.workspace.draft"
const subscribeReaderSize = (callback: () => void) => {
  const query = window.matchMedia(readerQuery)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}
const desktopReader = () => window.matchMedia(readerQuery).matches
type Focus = { mode: "passage"; passage: Passage } | { mode: "compare"; ids: [string, string] }

export default function App() {
  const state = useWorkspace()
  const { workspace, turns, runtime, disconnected } = state
  const sources = workspace?.documents ?? []
  const ready = sources.filter(source => source.status === "ready")
  const wide = useSyncExternalStore(subscribeReaderSize, desktopReader)
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey) ?? "")
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [selected, setSelected] = useState<string[] | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [reader, setReader] = useState<OpenReader | null>(null)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [comparison, setComparison] = useState<Source | null>(null)
  const [compareWith, setCompareWith] = useState("")
  const [removal, setRemoval] = useState<Source | null>(null)
  const [removing, setRemoving] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [sending, setSending] = useState(false)
  const [actionError, setActionError] = useState("")
  const filePicker = useRef<HTMLInputElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const citeInitiator = useRef<HTMLButtonElement>(null)
  const eventSequence = useRef(0)
  const nextCloseFocus = useRef<HTMLElement | null>(null)
  const submission = useRef<{ signature: string; id: string }>(null)
  const isWorking = turns.some(turnActive)
  const selectedReady = ready.filter(item => selected === null || selected.includes(item.id))
  const activeFocus = focus && (focus.mode === "passage"
    ? ready.some(source => source.id === focus.passage.document_id)
    : focus.ids.every(id => ready.some(source => source.id === id))) ? focus : null
  const shownReader = reader && sources.some(source => source.id === reader.evidence.document_id) ? reader : null
  const scope: Scope = activeFocus
    ? activeFocus.mode === "passage"
      ? { mode: "passage", passage_id: activeFocus.passage.id }
      : { mode: "compare", document_ids: activeFocus.ids }
    : selected === null
      ? { mode: "all" }
      : { mode: "selected", document_ids: selectedReady.map(item => item.id) }
  const eligible = activeFocus || selectedReady.length > 0
  const canSend = Boolean(eligible && draft.trim() && !isWorking && !sending && !disconnected)
  const scopeText = activeFocus?.mode === "passage" ? activeFocus.passage.locator + " only"
    : activeFocus?.mode === "compare" ? "Comparing 2 sources"
    : selected === null ? "All ready sources"
    : selectedReady.length === 1 ? selectedReady[0].name
    : selectedReady.length + " selected sources"
  const scopeDetail = activeFocus?.mode === "compare"
    ? activeFocus.ids.map(id => ready.find(source => source.id === id)?.name).join(" + ")
    : activeFocus?.mode === "passage" ? activeFocus.passage.name + " · " + activeFocus.passage.locator
    : scopeText

  useEffect(() => { sessionStorage.setItem(draftKey, draft) }, [draft])

  function focusComposer() {
    requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }))
  }

  function updateFocus(next: Focus | null, ids: string[] | null) {
    setFocus(next)
    setSelected(ids)
  }

  function closeSourcesToComposer() {
    if (sourcesOpen) {
      nextCloseFocus.current = composer.current
      setSourcesOpen(false)
    } else {
      focusComposer()
    }
  }

  function showSearch(ids: string[] | null) {
    updateFocus(null, ids)
    closeSourcesToComposer()
  }

  async function upload(files: File[]) {
    if (!workspace || disconnected) return
    setActionError("")
    const entries = files.map(file => ({ id: crypto.randomUUID(), filename: file.name, uploading: true }))
    setUploads(current => [...current.filter(item => item.uploading), ...entries])
    for (const [index, file] of files.entries()) {
      const entry = entries[index]
      try {
        const result = await api.upload(file)
        state.saveSources([result.document])
        setUploads(current => result.duplicate
          ? current.map(item => item.id !== entry.id ? item : {
            ...item, uploading: false, problem: "Already in Sources as " + result.document.name + ".",
          })
          : current.filter(item => item.id !== entry.id))
      } catch (error) {
        setUploads(current => current.map(item => item.id === entry.id
          ? { ...item, uploading: false, problem: errorMessage(error) } : item))
      }
    }
  }

  async function loadSamples() {
    setSampling(true)
    setActionError("")
    try {
      state.saveSources((await api.samples()).documents)
    } catch (error) {
      setActionError(errorMessage(error))
      state.refresh()
    } finally {
      setSampling(false)
    }
  }

  async function loadPassage(evidence: Evidence) {
    const ticket = ++eventSequence.current
    setReader({ evidence })
    try {
      const passage = await api.passage(evidence.passage_id)
      if (eventSequence.current === ticket) setReader({ evidence, passage })
    } catch (error) {
      if (eventSequence.current === ticket) setReader({ evidence, error: errorMessage(error) })
    }
  }

  function openEvidence(evidence: Evidence, control: HTMLButtonElement) {
    citeInitiator.current = control
    void loadPassage(evidence)
    if (wide) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".desktop-reader [aria-label='Close evidence']")?.focus({ preventScroll: true }))
  }

  function returnFromReader() {
    const control = nextCloseFocus.current ?? citeInitiator.current
    nextCloseFocus.current = null
    if (control?.isConnected) control.focus({ preventScroll: true })
    else focusComposer()
  }

  function closeReader(toComposer = false) {
    ++eventSequence.current
    if (toComposer) nextCloseFocus.current = composer.current
    setReader(null)
    if (wide) returnFromReader()
  }

  async function send() {
    if (!canSend) return
    const question = draft.trim()
    const signature = JSON.stringify([question, scope])
    if (submission.current?.signature !== signature) submission.current = { signature, id: crypto.randomUUID() }
    setSending(true)
    setActionError("")
    try {
      const turn = await api.ask(question, scope, submission.current.id)
      state.saveTurn(turn)
      setDraft(current => current === draft ? "" : current)
      submission.current = null
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setSending(false)
    }
  }

  async function retryTurn(turn: Turn) {
    setActionError("")
    try { state.saveTurn(await api.retryTurn(turn.id)) }
    catch (error) { setActionError(errorMessage(error)) }
  }

  async function retrySource(source: Source) {
    setActionError("")
    try { state.saveSources([await api.retrySource(source.id)]) }
    catch (error) { setActionError(errorMessage(error)) }
  }

  async function removeSource() {
    if (!removal || removing) return
    setRemoving(true)
    setActionError("")
    try {
      const id = removal.id
      state.removeSource(id, (await api.remove(id)).affected_turn_ids)
      if (reader?.evidence.document_id === id) closeReader(true)
      if (focus?.mode === "passage" && focus.passage.document_id === id) setFocus(null)
      if (focus?.mode === "compare" && focus.ids.includes(id)) setFocus(null)
      setSelected(current => current?.filter(value => value !== id) ?? null)
      setRemoval(null)
    } catch (error) {
      setActionError(errorMessage(error))
      setRemoval(null)
    } finally {
      setRemoving(false)
    }
  }

  const picker = () => filePicker.current?.click()
  const startCompare = (source: Source) => {
    setCompareWith("")
    setComparison(source)
  }
  const sourcePanel = (
    <Sources sources={sources} selected={selectedReady.map(source => source.id)} uploads={uploads}
      disabled={!workspace || disconnected} openPicker={picker} upload={files => void upload(files)}
      dismiss={id => setUploads(current => current.filter(item => item.id !== id))}
      toggle={(id, checked) => updateFocus(null, checked
        ? [...selectedReady.map(item => item.id), id] : selectedReady.map(item => item.id).filter(value => value !== id))}
      search={source => showSearch([source.id])} compare={startCompare} remove={setRemoval}
      retry={source => void retrySource(source)} />
  )
  const readerProps = {
    reader: shownReader,
    close: () => closeReader(),
    ask: (passage: Passage) => { setFocus({ mode: "passage", passage }); closeReader(true) },
    search: (passage: Passage) => { updateFocus(null, [passage.document_id]); closeReader(true) },
    retry: () => { if (shownReader) void loadPassage(shownReader.evidence) },
  }
  const runtimeLabel = runtime?.state === "ready" ? "Local models ready"
    : runtime?.state === "models_missing" ? "Models needed"
    : runtime?.state === "unavailable" ? "Ollama offline" : "Checking runtime"
  const hint = disconnected ? "Reconnecting to your local workspace…"
    : isWorking ? "You can draft while the current answer runs."
    : !eligible ? (ready.length ? "Select a ready source to send a question." : "Add a source to start asking questions.")
    : "Enter to send · Shift + Enter for a new line"

  return (
    <div className="workspace-shell">
      <input ref={filePicker} type="file" accept=".pdf,.txt,application/pdf,text/plain" multiple hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ""
          void upload(files)
        }} />
      <header className="app-header">
        <div className="app-identity">
          <span className="brand-icon"><BookOpen strokeWidth={1.9} aria-hidden="true" /></span>
          <span className="brand-name">DocLens</span>
          <ChevronRight className="breadcrumb-arrow" aria-hidden="true" />
          <span className="notebook-name">{workspace?.notebook.title ?? "Research notebook"}</span>
        </div>
        <div className="header-actions">
          <Badge variant="outline" className="runtime-badge" title={runtime?.missing.join(", ") || runtimeLabel} role="status">
            <span className="status-light" data-state={runtime?.state} /> <span>{runtimeLabel}</span>
          </Badge>
          <Sheet open={sourcesOpen} onOpenChange={setSourcesOpen}>
            <SheetTrigger asChild>
              <Button size="icon" variant="outline" className="mobile-sources" aria-label="Open sources"><PanelLeft /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="mobile-source-sheet w-full max-w-[22rem] gap-0"
              onCloseAutoFocus={event => {
                if (nextCloseFocus.current) {
                  event.preventDefault()
                  const control = nextCloseFocus.current
                  nextCloseFocus.current = null
                  control.focus({ preventScroll: true })
                }
              }}>
              <SheetTitle className="sr-only">Notebook sources</SheetTitle>
              <SheetDescription className="sr-only">Upload and choose the sources to search.</SheetDescription>
              {sourcePanel}
            </SheetContent>
          </Sheet>
        </div>
      </header>
      <div className="workspace-grid">
        <aside className="desktop-sources" aria-label="Source library">{sourcePanel}</aside>
        <main className="chat-panel" aria-label="Research conversation">
          <div className="chat-heading">
            <div className="flex items-center gap-2.5"><MessageSquareText aria-hidden="true" /><h2>Conversation</h2></div>
          </div>
          {(disconnected || actionError) && (
            <Alert variant="destructive" className="workspace-notice">
              <CircleAlert /><AlertDescription>{actionError || "Connection interrupted. Reconnecting…"}</AlertDescription>
              {actionError && <Button size="icon-xs" variant="ghost" onClick={() => setActionError("")} aria-label="Dismiss error"><X /></Button>}
            </Alert>
          )}
          <Conversation turns={turns} onOpen={openEvidence} retry={turn => void retryTurn(turn)}
            widen={turn => { setDraft(current => current || turn.question); showSearch(null) }}>
            <Welcome ready={ready.length > 0} add={picker} samples={() => void loadSamples()}
              loading={sampling} prompt={text => { setDraft(current => current || text); focusComposer() }} />
          </Conversation>
          <div className="composer-area">
            <form onSubmit={event => { event.preventDefault(); void send() }} aria-label="Ask a question">
              <FieldGroup>
                <Field className="composer">
                  <FieldLabel htmlFor="question" className="sr-only">Question</FieldLabel>
                  <div className="composer-scope">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="secondary" size="sm" className="scope-button"
                          aria-label={"Search scope: " + scopeDetail} title={scopeDetail}>
                          {activeFocus?.mode === "passage" ? <Quote data-icon="inline-start" />
                            : activeFocus?.mode === "compare" ? <GitCompareArrows data-icon="inline-start" />
                            : <Layers3 data-icon="inline-start" />}
                          <span className="truncate">{scopeText}</span><ChevronDown data-icon="inline-end" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuGroup>
                          <DropdownMenuItem onSelect={() => showSearch(null)}><Layers3 /> All ready sources</DropdownMenuItem>
                          <DropdownMenuItem disabled={!ready.length} onSelect={() => {
                            updateFocus(null, selectedReady.map(source => source.id))
                            if (window.matchMedia("(max-width: 739px)").matches) setSourcesOpen(true)
                          }}><FolderOpen /> Select sources in library</DropdownMenuItem>
                          <DropdownMenuItem disabled={ready.length < 2} onSelect={() => startCompare(ready[0])}>
                            <GitCompareArrows /> Compare two sources
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {activeFocus && <Button size="icon-xs" variant="ghost" aria-label="Clear focused scope" onClick={() => updateFocus(null, null)}><X /></Button>}
                  </div>
                  <div className="compose-input-row">
                    <Textarea ref={composer} id="question" rows={2} maxLength={1200} value={draft} aria-describedby="composer-hint"
                      className="border-0 bg-transparent shadow-none focus-visible:ring-0"
                      placeholder="Ask a question about your sources…"
                      onChange={event => setDraft(event.currentTarget.value)}
                      onKeyDown={event => {
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault()
                          void send()
                        }
                      }} />
                    <Button size="icon-lg" type="submit" disabled={!canSend} aria-label="Send question" title="Send question">
                      {sending ? <LoaderCircle className="motion-safe:animate-spin" /> : <ArrowUp />}
                    </Button>
                  </div>
                </Field>
              </FieldGroup>
            </form>
            <p className="composer-hint" id="composer-hint" aria-live="polite">{hint}</p>
          </div>
        </main>
        {wide && <aside className="desktop-reader" aria-label="Evidence reader"><EvidenceReader {...readerProps} desktop /></aside>}
      </div>
      {!wide && (
        <Sheet open={Boolean(shownReader)} onOpenChange={open => { if (!open) closeReader() }}>
          <SheetContent className="w-full max-w-[26rem] gap-0" onCloseAutoFocus={event => { event.preventDefault(); returnFromReader() }}>
            <SheetTitle className="sr-only">Evidence reader</SheetTitle>
            <SheetDescription className="sr-only">The selected passage and its surrounding context.</SheetDescription>
            <EvidenceReader {...readerProps} />
          </SheetContent>
        </Sheet>
      )}
      <Dialog open={Boolean(comparison)} onOpenChange={open => { if (!open) setComparison(null) }}>
        <DialogContent onCloseAutoFocus={event => {
          if (nextCloseFocus.current === composer.current) {
            event.preventDefault()
            focusComposer()
          }
        }}>
          <DialogHeader>
            <DialogTitle>Compare two sources</DialogTitle>
            <DialogDescription>Choose a second source, then enter the comparison topic in the conversation.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="first-source">First source</FieldLabel>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button id="first-source" variant="outline" className="justify-between">
                    <span className="truncate">{comparison?.name ?? "Choose a source"}</span>
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup value={comparison?.id} onValueChange={id => {
                    const source = ready.find(candidate => candidate.id === id)
                    if (source) setComparison(source)
                    if (id === compareWith) setCompareWith("")
                  }}>
                    {ready.map(source =>
                      <DropdownMenuRadioItem key={source.id} value={source.id}>{source.name}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>
            <Field>
              <FieldLabel htmlFor="second-source">Second source</FieldLabel>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button id="second-source" variant="outline" className="justify-between">
                    <span className="truncate">{ready.find(source => source.id === compareWith)?.name ?? "Choose a source"}</span>
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup value={compareWith} onValueChange={setCompareWith}>
                    {ready.filter(source => source.id !== comparison?.id).map(source =>
                      <DropdownMenuRadioItem key={source.id} value={source.id}>{source.name}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setComparison(null)}>Cancel</Button>
            <Button disabled={!comparison || !ready.some(source => source.id === compareWith) || !ready.some(source => source.id === comparison.id)}
              onClick={() => {
                if (!comparison || !compareWith) return
                setFocus({ mode: "compare", ids: [comparison.id, compareWith] })
                setComparison(null)
                closeSourcesToComposer()
              }}>Use these sources</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(removal)} onOpenChange={open => { if (!open && !removing) setRemoval(null) }}>
        <AlertDialogContent onCloseAutoFocus={event => {
          event.preventDefault()
          const action = [...document.querySelectorAll<HTMLButtonElement>("button[aria-label]")].find(button =>
            removal && button.getAttribute("aria-label") === "Actions for " + removal.name && button.offsetWidth > 0)
          if (action) action.focus()
          else if (sourcesOpen) document.querySelector<HTMLButtonElement>(".mobile-source-sheet .drop-zone")?.focus()
          else focusComposer()
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this source?</AlertDialogTitle>
            <AlertDialogDescription>
              DocLens will remove {removal?.name} and any answers that used it. Your questions and the original file will be kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void removeSource()} disabled={removing}>
              {removing ? "Removing…" : "Remove source"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
