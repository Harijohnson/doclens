import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { ArrowUp, Check, ChevronDown, CircleAlert, FolderOpen, GitCompareArrows, Layers3, Lightbulb, LoaderCircle, MessageCircleMore, MessageSquareText, Paperclip, Quote, Search, SlidersHorizontal, Trash2, X } from "lucide-react"
import { Conversation, Welcome } from "@/components/conversation"
import { IconButton } from "@/components/icon-button"
import { EvidenceReader, type OpenReader } from "@/components/reader"
import { Sources, type UploadItem } from "@/components/sources"
import { WorkspaceSidebar } from "@/components/workspace-sidebar"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { api, defaultChatId, errorMessage, turnActive, type Evidence, type Passage, type Scope, type Source, type Turn } from "@/lib/api"
import { useWorkspace } from "@/lib/use-workspace"

const readerQuery = "(min-width: 1100px)"
const mobileQuery = "(max-width: 739px)"
const draftsKey = "doclens.workspace.drafts"
const subscribeReaderSize = (callback: () => void) => {
  const query = window.matchMedia(readerQuery)
  query.addEventListener("change", callback)
  return () => query.removeEventListener("change", callback)
}
const desktopReader = () => window.matchMedia(readerQuery).matches
type Focus = { mode: "passage"; passage: Passage } | { mode: "compare"; ids: [string, string] }
type ChatScope = { selected: string[] | null; focus: Focus | null }
const defaultScope: ChatScope = { selected: null, focus: null }

function readDrafts(): Record<string, string> {
  const saved = sessionStorage.getItem(draftsKey)
  if (saved) {
    try { return JSON.parse(saved) ?? {} }
    catch { return {} }
  }
  return { [defaultChatId]: sessionStorage.getItem("doclens.workspace.draft") ?? "" }
}

export default function App() {
  const state = useWorkspace()
  const { workspace, chatId, turns, loadingChat, runtime, disconnected } = state
  const sources = workspace?.documents ?? []
  const ready = sources.filter(source => source.status === "ready")
  const wide = useSyncExternalStore(subscribeReaderSize, desktopReader)
  const [drafts, setDrafts] = useState(readDrafts)
  const draft = drafts[chatId] ?? ""
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [chatScopes, setChatScopes] = useState<Record<string, ChatScope>>({})
  const { selected, focus } = chatScopes[chatId] ?? defaultScope
  const [reader, setReader] = useState<OpenReader | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [comparison, setComparison] = useState<Source | null>(null)
  const [compareWith, setCompareWith] = useState("")
  const [removal, setRemoval] = useState<Source | null>(null)
  const [removing, setRemoving] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [sending, setSending] = useState(false)
  const [creatingChat, setCreatingChat] = useState(false)
  const [actionError, setActionError] = useState("")
  const filePicker = useRef<HTMLInputElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const readerTitle = useRef<HTMLHeadingElement>(null)
  const sidebarTitle = useRef<HTMLHeadingElement>(null)
  const citeInitiator = useRef<HTMLButtonElement>(null)
  const eventSequence = useRef(0)
  const readerToComposer = useRef(false)
  const sidebarToComposer = useRef(false)
  const sidebarReturnControl = useRef<HTMLButtonElement>(null)
  const comparisonApplied = useRef(false)
  const sourceAction = useRef<HTMLButtonElement>(null)
  const scopeControl = useRef<HTMLButtonElement>(null)
  const menuAction = useRef<(() => void) | null>(null)
  const submissions = useRef(new Map<string, { signature: string; id: string }>())
  const pendingChat = useRef<string>(null)
  const isWorking = turns.some(turnActive)
  const selectedReady = ready.filter(item => selected === null || selected.includes(item.id))
  const activeFocus = focus && (focus.mode === "passage"
    ? ready.some(source => source.id === focus.passage.document_id)
    : focus.ids.every(id => ready.some(source => source.id === id))) ? focus : null
  const sidebarSelected = activeFocus?.mode === "passage" ? [activeFocus.passage.document_id]
    : activeFocus?.mode === "compare" ? activeFocus.ids : selectedReady.map(source => source.id)
  const shownReader = reader && sources.some(source => source.id === reader.evidence.document_id) ? reader : null
  const scope: Scope = activeFocus
    ? activeFocus.mode === "passage"
      ? { mode: "passage", passage_id: activeFocus.passage.id }
      : { mode: "compare", document_ids: activeFocus.ids }
    : selected === null
      ? { mode: "all" }
      : { mode: "selected", document_ids: selectedReady.map(item => item.id) }
  const eligible = activeFocus || selectedReady.length > 0
  const canSend = Boolean(eligible && draft.trim() && !isWorking && !sending && !disconnected && !loadingChat)
  const scopeText = activeFocus?.mode === "passage" ? activeFocus.passage.locator + " only"
    : activeFocus?.mode === "compare" ? "Comparing 2 sources"
    : selected === null ? ready.length ? "All ready sources" : "No ready sources"
    : selectedReady.length === 1 ? selectedReady[0].name
    : selectedReady.length + " selected sources"
  const scopeDetail = activeFocus?.mode === "compare"
    ? activeFocus.ids.map(id => ready.find(source => source.id === id)?.name).join(" + ")
    : activeFocus?.mode === "passage" ? activeFocus.passage.name + " · " + activeFocus.passage.locator
    : scopeText

  useEffect(() => { sessionStorage.setItem(draftsKey, JSON.stringify(drafts)) }, [drafts])

  useEffect(() => {
    const query = window.matchMedia(mobileQuery)
    function closeDrawerOnDesktop(event: MediaQueryListEvent) {
      if (!event.matches) setSidebarOpen(false)
    }
    query.addEventListener("change", closeDrawerOnDesktop)
    return () => query.removeEventListener("change", closeDrawerOnDesktop)
  }, [])

  function setDraft(update: string | ((current: string) => string)) {
    setDrafts(current => ({
      ...current,
      [chatId]: typeof update === "function" ? update(current[chatId] ?? "") : update,
    }))
  }

  function focusComposer() {
    requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }))
  }

  function updateFocus(next: Focus | null, ids: string[] | null) {
    setChatScopes(current => ({ ...current, [chatId]: { selected: ids, focus: next } }))
  }

  function closeSidebarToComposer() {
    if (sidebarOpen) {
      sidebarToComposer.current = true
      setSidebarOpen(false)
    } else {
      focusComposer()
    }
  }

  function showSearch(ids: string[] | null) {
    updateFocus(null, ids)
    closeSidebarToComposer()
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
    if (wide) requestAnimationFrame(() => readerTitle.current?.focus({ preventScroll: true }))
  }

  function returnFromReader() {
    const control = readerToComposer.current ? composer.current : citeInitiator.current
    readerToComposer.current = false
    if (control?.isConnected) control.focus({ preventScroll: true })
    else focusComposer()
  }

  function closeReader(toComposer = false) {
    ++eventSequence.current
    readerToComposer.current = toComposer
    setReader(null)
    if (wide) returnFromReader()
  }

  function openChat(id: string) {
    ++eventSequence.current
    readerToComposer.current = true
    setReader(null)
    setActionError("")
    state.selectChat(id)
    closeSidebarToComposer()
  }

  async function newChat() {
    setCreatingChat(true)
    setActionError("")
    pendingChat.current ??= crypto.randomUUID()
    try {
      const result = await api.createChat(pendingChat.current)
      pendingChat.current = null
      openChat(result.id)
    } catch (error) {
      setActionError(errorMessage(error))
    } finally {
      setCreatingChat(false)
    }
  }

  async function send() {
    if (!canSend) return
    const question = draft.trim()
    const signature = JSON.stringify([question, scope])
    const prior = submissions.current.get(chatId)
    const attempt = prior?.signature === signature ? prior : { signature, id: crypto.randomUUID() }
    submissions.current.set(chatId, attempt)
    setSending(true)
    setActionError("")
    try {
      const turn = await api.ask(chatId, question, scope, attempt.id)
      state.saveTurn(turn)
      setDraft(current => current === draft ? "" : current)
      submissions.current.delete(chatId)
    } catch (error) {
      if (state.isActiveChat(chatId)) setActionError(errorMessage(error))
    } finally {
      setSending(false)
    }
  }

  async function retryTurn(turn: Turn) {
    setActionError("")
    try { state.saveTurn(await api.retryTurn(turn.id)) }
    catch (error) { if (state.isActiveChat(turn.conversation_id)) setActionError(errorMessage(error)) }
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
      setRemoval(null)
    } catch (error) {
      setActionError(errorMessage(error))
      setRemoval(null)
    } finally {
      setRemoving(false)
    }
  }

  const picker = () => filePicker.current?.click()
  const startCompare = (source: Source, control: HTMLButtonElement | null) => {
    sourceAction.current = control
    setCompareWith("")
    setComparison(source)
  }
  const renderSidebar = (close?: () => void) => (
    <WorkspaceSidebar chats={workspace?.conversations ?? []} activeChat={chatId} runtime={runtime}
      disabled={!workspace || disconnected} creating={creatingChat} newChat={() => void newChat()} openChat={openChat}
      close={close} titleRef={close ? sidebarTitle : undefined}>
      <Sources sources={sources} selected={sidebarSelected} uploads={uploads}
        disabled={!workspace || disconnected} openPicker={picker} upload={files => void upload(files)}
        samples={!loadingChat && !turns.length && !ready.length ? () => void loadSamples() : undefined} sampling={sampling}
        dismiss={id => setUploads(current => current.filter(item => item.id !== id))}
        toggle={(id, checked) => updateFocus(null, checked ? [...sidebarSelected, id] : sidebarSelected.filter(value => value !== id))}
        toggleAll={checked => updateFocus(null, checked ? null : [])}
        search={source => showSearch([source.id])} compare={startCompare} remove={(source, control) => {
          sourceAction.current = control
          setRemoval(source)
        }}
        retry={source => void retrySource(source)} />
    </WorkspaceSidebar>
  )
  const readerProps = {
    titleRef: readerTitle,
    close: () => closeReader(),
    ask: (passage: Passage) => { updateFocus({ mode: "passage", passage }, selected); closeReader(true) },
    search: (passage: Passage) => { updateFocus(null, [passage.document_id]); closeReader(true) },
    retry: () => { if (shownReader) void loadPassage(shownReader.evidence) },
  }
  const hint = disconnected ? "Reconnecting to your local workspace…"
    : isWorking ? "You can draft while the current answer runs."
    : !eligible ? (ready.length ? "Select a ready source to send a question." : "PDF or TXT · Up to 15 MB per file")
    : "Enter to send · Shift + Enter for a new line"
  const suggestions = (question: string) => {
    setDraft(current => current || question)
    focusComposer()
  }

  function runMenuAction(event: Event) {
    const action = menuAction.current
    menuAction.current = null
    if (action) {
      event.preventDefault()
      action()
    }
  }

  const brand = <><span className="brand-icon"><MessageCircleMore strokeWidth={1.9} aria-hidden="true" /></span><span className="brand-name">DocLens</span></>

  return (
    <div className="workspace-shell">
      <input ref={filePicker} type="file" accept=".pdf,.txt,application/pdf,text/plain" multiple hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ""
          void upload(files)
        }} />
      <header className="app-header">
        <div className="app-identity desktop-brand">{brand}</div>
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetTrigger asChild>
            <Button type="button" variant="ghost" className="app-identity mobile-brand h-11 rounded-lg px-1.5"
              aria-label="DocLens, open sidebar" title="Open sidebar">{brand}</Button>
          </SheetTrigger>
          <SheetContent side="left" showCloseButton={false}
            className="mobile-sidebar gap-0 data-[side=left]:w-full data-[side=left]:max-w-[22rem] data-[side=left]:sm:max-w-[22rem]"
            onOpenAutoFocus={event => {
              event.preventDefault()
              const sourceSelection = sidebarReturnControl.current && document.querySelector<HTMLButtonElement>(".mobile-sidebar .source-bulk [role='checkbox']")
              const target = sourceSelection || sidebarTitle.current
              target?.focus()
            }}
            onCloseAutoFocus={event => {
              if (sidebarToComposer.current) {
                event.preventDefault()
                sidebarToComposer.current = false
                focusComposer()
              } else if (sidebarReturnControl.current) {
                event.preventDefault()
                sidebarReturnControl.current.focus({ preventScroll: true })
              } else if (!window.matchMedia(mobileQuery).matches) {
                event.preventDefault()
                document.querySelector<HTMLButtonElement>(".desktop-sidebar button[aria-current='true']")?.focus({ preventScroll: true })
              }
              sidebarReturnControl.current = null
            }}>
            <SheetTitle className="sr-only">Workspace sidebar</SheetTitle>
            <SheetDescription className="sr-only">Switch chats and manage notebook sources.</SheetDescription>
            {renderSidebar(() => setSidebarOpen(false))}
          </SheetContent>
        </Sheet>
      </header>
      <div className="workspace-grid" data-reader={wide && Boolean(shownReader)}>
        <aside className="desktop-sidebar" aria-label="Workspace sidebar">{renderSidebar()}</aside>
        <main className="chat-panel" aria-label="Research conversation">
          {(disconnected || actionError) && (
            <Alert variant="destructive" className="workspace-notice">
              <CircleAlert /><AlertDescription>{actionError || "Connection interrupted. Reconnecting…"}</AlertDescription>
              {actionError && <IconButton size="icon" onClick={() => setActionError("")} label="Dismiss error"><X aria-hidden="true" /></IconButton>}
            </Alert>
          )}
          {loadingChat ? (
            <div className="chat-loading" role="status"><LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> Opening chat…</div>
          ) : (
            <Conversation key={chatId} turns={turns} onOpen={openEvidence} retry={turn => void retryTurn(turn)}
              widen={turn => { setDraft(current => current || turn.question); showSearch(null) }}>
              <Welcome ready={ready.length > 0} />
            </Conversation>
          )}
          <div className="composer-area">
            <form onSubmit={event => { event.preventDefault(); void send() }} aria-label="Ask a question">
              <FieldGroup>
                <Field className="composer gap-1">
                  <FieldLabel htmlFor="question" className="sr-only">Question</FieldLabel>
                  <Textarea ref={composer} id="question" rows={1} maxLength={1200} value={draft} aria-describedby="composer-hint"
                    className="min-h-10 max-h-35 border-0 bg-transparent px-2.5 pt-2 pb-1 text-base/6 shadow-none focus-visible:ring-0 md:text-sm/6"
                    placeholder="Ask a question about your sources…"
                    onChange={event => setDraft(event.currentTarget.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        void send()
                      }
                    }} />
                  <div className="composer-toolbar">
                    <IconButton label="Upload documents" tooltip="Upload PDF or TXT files" disabled={!workspace || disconnected} onClick={picker}>
                      <Paperclip aria-hidden="true" />
                    </IconButton>
                    {!loadingChat && !turns.length && ready.length > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton label="Suggested questions"><Lightbulb aria-hidden="true" /></IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="top" onCloseAutoFocus={runMenuAction}>
                          <DropdownMenuGroup>
                            <DropdownMenuItem onSelect={() => { menuAction.current = () => suggestions("What are the main findings in these sources?") }}>
                              <MessageSquareText /> Explore the main findings
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => { menuAction.current = () => suggestions("What limitations do the sources mention?") }}>
                              <Search /> Find the limitations
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    <div className="composer-scope">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton ref={scopeControl} label={"Search scope: " + scopeDetail} tooltip="Change search scope"
                            variant={activeFocus || selected !== null ? "secondary" : "ghost"} disabled={!ready.length}>
                            {activeFocus?.mode === "passage" ? <Quote aria-hidden="true" />
                              : activeFocus?.mode === "compare" ? <GitCompareArrows aria-hidden="true" />
                              : <SlidersHorizontal aria-hidden="true" />}
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="top" onCloseAutoFocus={runMenuAction}>
                          <DropdownMenuGroup>
                            <DropdownMenuItem onSelect={() => { menuAction.current = () => showSearch(null) }}><Layers3 /> All ready sources</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => {
                              menuAction.current = () => {
                                updateFocus(null, sidebarSelected)
                                if (window.matchMedia(mobileQuery).matches) {
                                  sidebarReturnControl.current = scopeControl.current
                                  setSidebarOpen(true)
                                } else document.querySelector<HTMLButtonElement>(".desktop-sidebar .source-bulk [role='checkbox']")?.focus()
                              }
                            }}><FolderOpen /> Select sources in library</DropdownMenuItem>
                            <DropdownMenuItem disabled={ready.length < 2} onSelect={() => {
                              menuAction.current = () => startCompare(ready[0], scopeControl.current)
                            }}><GitCompareArrows /> Compare two sources</DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <span className="scope-caption" title={scopeDetail} aria-live="polite">{scopeText}</span>
                      {activeFocus && <IconButton label="Clear focused scope" onClick={() => { updateFocus(null, null); scopeControl.current?.focus() }}><X aria-hidden="true" /></IconButton>}
                    </div>
                    <IconButton className="composer-send" variant="default" type="submit" disabled={!canSend} label="Send question">
                      {sending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowUp aria-hidden="true" />}
                    </IconButton>
                  </div>
                </Field>
              </FieldGroup>
            </form>
            <p className="composer-hint" id="composer-hint" aria-live="polite">{hint}</p>
          </div>
        </main>
        {wide && shownReader && (
          <aside className="desktop-reader" aria-label="Evidence reader" onKeyDown={event => {
            if (event.key === "Escape") closeReader()
          }}><EvidenceReader {...readerProps} reader={shownReader} /></aside>
        )}
      </div>
      {!wide && (
        <Sheet open={Boolean(shownReader)} onOpenChange={open => { if (!open) closeReader() }}>
          <SheetContent showCloseButton={false} className="gap-0 data-[side=right]:w-full data-[side=right]:max-w-[27rem] data-[side=right]:sm:max-w-[27rem]"
            onOpenAutoFocus={event => { event.preventDefault(); readerTitle.current?.focus() }}
            onCloseAutoFocus={event => { event.preventDefault(); returnFromReader() }}>
            <SheetTitle className="sr-only">Evidence reader</SheetTitle>
            <SheetDescription className="sr-only">The selected passage and its surrounding context.</SheetDescription>
            {shownReader && <EvidenceReader {...readerProps} reader={shownReader} />}
          </SheetContent>
        </Sheet>
      )}
      <Dialog open={Boolean(comparison)} onOpenChange={open => { if (!open) setComparison(null) }}>
        <DialogContent onCloseAutoFocus={event => {
          event.preventDefault()
          if (comparisonApplied.current) {
            comparisonApplied.current = false
            if (!sidebarToComposer.current) focusComposer()
          } else sourceAction.current?.focus({ preventScroll: true })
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
            <IconButton label="Use these sources" variant="default"
              disabled={!comparison || !ready.some(source => source.id === compareWith) || !ready.some(source => source.id === comparison.id)}
              onClick={() => {
                if (!comparison || !compareWith) return
                comparisonApplied.current = true
                updateFocus({ mode: "compare", ids: [comparison.id, compareWith] }, selected)
                setComparison(null)
                closeSidebarToComposer()
              }}><Check aria-hidden="true" /></IconButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(removal)} onOpenChange={open => { if (!open && !removing) setRemoval(null) }}>
        <AlertDialogContent onCloseAutoFocus={event => {
          event.preventDefault()
          if (sourceAction.current?.isConnected) sourceAction.current.focus()
          else if (sidebarOpen) document.querySelector<HTMLButtonElement>(".mobile-sidebar .source-add:not(:disabled), .mobile-sidebar [aria-label='Close sidebar']")?.focus()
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
              {removing ? <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" /> : <Trash2 data-icon="inline-start" />}
              {removing ? "Removing…" : "Remove source"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
