import type { ReactNode, Ref } from "react"
import { CircleAlert, CircleCheck, CircleDashed, LoaderCircle, MessageSquare, SquarePen, Settings, X } from "lucide-react"
import { IconButton } from "@/components/icon-button"
import { Button } from "@/components/ui/button"
import { defaultChatId, type Runtime, type Workspace } from "@/lib/api"

type Props = {
  chats: Workspace["conversations"]
  activeChat: string
  runtime?: Runtime
  disabled: boolean
  creating: boolean
  newChat: () => void
  openChat: (id: string) => void
  close?: () => void
  titleRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}

function titleFromQuestion(question: string) {
  const text = question.trim().replace(/\s+/g, " ").replace(/[.!?]+$/, "")
  const request = text.replace(/^(?:please[,\s]+)?(?:(?:can|could|would) you\s+)?(?:tell me about|help me understand|explain|summari[sz]e)\s+/i, "")
  const count = request.match(/^how many (.+?)(?:\s+(?:did|do|does|are|were|have|has|can)\s+.+)?$/i)
  const subject = count?.[1] ?? request
    .replace(/^what (?:is|are|was|were)\s+/i, "")
    .replace(/\s+(?:in|from) (?:these|the|my) (?:sources|documents|papers)$/i, "")
  const title = subject.trim().replace(/^the\s+/, "") || text
  const formatted = title.charAt(0).toLocaleUpperCase() + title.slice(1)
  const characters = Array.from(formatted)
  if (characters.length <= 44) return formatted
  const preview = characters.slice(0, 43).join("")
  const wordEnd = preview.lastIndexOf(" ")
  return (wordEnd > 24 ? preview.slice(0, wordEnd) : preview) + "…"
}

export function WorkspaceSidebar({ chats, activeChat, runtime, disabled, creating, newChat, openChat, close, titleRef, children }: Props) {
  const runtimeLabel = runtime?.state === "ready" ? (runtime.provider === "openrouter" ? "OpenRouter selected" : "Local models ready")
    : runtime?.state === "models_missing" ? "Models needed"
    : runtime?.state === "unavailable" ? "Ollama offline" : "Checking runtime"
  const StatusIcon = runtime?.state === "ready" ? CircleCheck : runtime ? CircleAlert : CircleDashed

  return (
    <div className="workspace-sidebar">
      <nav className="sidebar-chats" aria-label="Chat history">
        <div className="rail-heading">
          <h2 ref={titleRef} tabIndex={close ? -1 : undefined}>Chat history</h2>
          <div className="rail-actions">
            <Button type="button" variant="outline" size="sm" onClick={newChat} disabled={creating || disabled}>
              {creating ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <SquarePen aria-hidden="true" />}
              {creating ? "Creating..." : "New chat"}
            </Button>
            {close && <IconButton label="Close sidebar" onClick={close}><X aria-hidden="true" /></IconButton>}
          </div>
        </div>
        <ul className="sidebar-chat-list" tabIndex={0} aria-label="Saved chats">
          {chats.map(chat => {
            const title = chat.title ? titleFromQuestion(chat.title) : ""
            const label = title || (chat.id === defaultChatId ? "Original chat" : "New chat")
            const active = chat.id === activeChat
            return (
              <li key={chat.id}>
                <Button type="button" className="h-auto min-h-9 w-full justify-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px]"
                  variant={active ? "secondary" : "ghost"} aria-current={active ? "true" : undefined}
                  aria-label={!title && chat.id !== defaultChatId ? "New chat (empty)" : undefined} title={label} onClick={() => openChat(chat.id)}>
                  <MessageSquare aria-hidden="true" /> <span className="truncate">{label}</span>
                </Button>
              </li>
            )
          })}
        </ul>
      </nav>
      {children}
      <Button asChild variant="ghost" className="mx-2 justify-start"><a href="/settings"><Settings /> Settings</a></Button>
      <p className="sidebar-footer" role="status" title={runtime?.missing.join(", ") || runtimeLabel}>
        <StatusIcon aria-hidden="true" /> {runtimeLabel}
      </p>
    </div>
  )
}
