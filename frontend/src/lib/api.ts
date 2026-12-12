export type Problem = { code: string; message: string }
export type Source = {
  id: string
  name: string
  kind: "pdf" | "txt"
  status: "queued" | "indexing" | "ready" | "failed" | "interrupted"
  page_count: number | null
  passage_count: number | null
  warning: string | null
  error: Problem | null
  retryable: boolean
}
export type SourceRef = Pick<Source, "id" | "name">
export type Scope =
  | { mode: "all" }
  | { mode: "selected" | "compare"; document_ids: string[] }
  | { mode: "passage"; passage_id: string }
export type Evidence = {
  id: number
  passage_id: string
  document_id: string
  name: string
  locator: string
  preview: string
  truncated: boolean
}
type AnswerSide = "A" | "B" | null
export type Answer = {
  format?: "source_excerpts" | "direct_answer"
  outcome: "answered" | "insufficient_evidence"
  claims: { text: string; citations: number[]; source: AnswerSide }[]
  gaps: { text: string; source: AnswerSide }[]
}
export type Turn = {
  id: string
  conversation_id: string
  question: string
  scope: { mode: Scope["mode"]; sources: SourceRef[]; passage_id: string | null }
  status: "queued" | "retrieving" | "evidence_ready" | "answered" | "insufficient_evidence" | "failed" | "interrupted" | "removed"
  created_at: string
  error: Problem | null
  answer: Answer | null
  evidence: Evidence[]
}
export type Excerpt = { text: string; locator: string }
export type OriginalPassage =
  | { kind: "pdf"; page: number }
  | { kind: "txt"; before: string; after: string; truncated_before: boolean; truncated_after: boolean }
export type Passage = Excerpt & {
  id: string
  document_id: string
  name: string
  before: Excerpt | null
  after: Excerpt | null
  original: OriginalPassage | null
}
export type Workspace = {
  notebook: { id: string; title: string; created_at: string }
  conversation_id: string
  conversations: { id: string; title: string | null }[]
  documents: Source[]
}
export const defaultChatId = "conversation"
export type Provider = "ollama" | "openrouter"
export type ModelSettings = {
  provider: Provider
  ollama_model: string
  openrouter_model: string
  has_api_key: boolean
}
export type Runtime = { provider: Provider; answer_model: string; state: "ready" | "unavailable" | "models_missing"; missing: string[] }

export const turnActive = (turn: Turn) => ["queued", "retrieving", "evidence_ready"].includes(turn.status)
export const sourceActive = (source: Source) => ["queued", "indexing"].includes(source.status)

class ApiError extends Error {
  code: string

  constructor(error: Problem) {
    super(error.message)
    this.code = error.code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const result = await fetch("/api" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
    ...init,
  })
  if (!result.ok) {
    const body = await result.json().catch(() => null)
    throw new ApiError(body?.error ?? { code: "request_failed", message: "The local app couldn’t complete the request." })
  }
  return result.json()
}

function post<T>(path: string, payload?: object) {
  return request<T>(path, {
    method: "POST",
    ...(payload && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
  })
}

export const api = {
  settings: () => request<ModelSettings>("/settings"),
  models: (provider: Provider) => request<{ models: string[] }>("/settings/models?provider=" + provider),
  saveSettings: (provider: Provider, model: string, key: string) => request<ModelSettings>("/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, model, ...(provider === "openrouter" && key && { api_key: key }) }),
  }),
  workspace: (chatId: string) => request<Workspace & { turns: Turn[] }>("/workspace?conversation_id=" + encodeURIComponent(chatId)),
  createChat: (id: string) => request<{ id: string }>("/conversations/" + id, { method: "PUT" }),
  runtime: () => request<Runtime>("/runtime"),
  upload: (file: File) => {
    const body = new FormData()
    body.append("file", file)
    return request<{ document: Source; duplicate: boolean; restored: boolean }>("/documents", { method: "POST", body })
  },
  samples: () => post<{ documents: Source[] }>("/samples"),
  remove: (id: string) => request<{ affected_turn_ids: string[] }>("/documents/" + id, { method: "DELETE" }),
  retrySource: (id: string) => post<Source>(`/documents/${id}/retry`),
  ask: (conversation_id: string, question: string, scope: Scope, request_id: string) => post<Turn>("/turns", { conversation_id, question, scope, request_id }),
  retryTurn: (id: string) => post<Turn>(`/turns/${id}/retry`),
  passage: (id: string) => request<Passage>("/passages/" + id),
  pdfPage: (id: string, page: number) => `/api/documents/${encodeURIComponent(id)}/original#page=${page}`,
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Can’t reach the local app. Check that DocLens is running."
}
