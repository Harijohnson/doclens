import { useCallback, useEffect, useRef, useState } from "react"
import { api, defaultChatId, sourceActive, turnActive, type Provider, type Runtime, type Source, type Turn, type Workspace } from "./api"

const activeChatKey = "doclens.workspace.chat"

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some(current => current.id === item.id)
    ? items.map(current => current.id === item.id ? item : current)
    : [...items, item]
}

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>()
  const [chatId, setChatId] = useState(() => sessionStorage.getItem(activeChatKey) || defaultChatId)
  const [turns, setTurns] = useState<Turn[]>([])
  const [loadingChat, setLoadingChat] = useState(true)
  const [runtime, setRuntime] = useState<Runtime>()
  const [disconnected, setDisconnected] = useState(false)
  const runtimeVersion = useRef(0)
  const version = useRef(0)
  const requestPoll = useRef<() => void>(() => {})
  const activeChat = useRef(chatId)

  useEffect(() => {
    let stopped = false
    let retryDelay = 2000
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      clearTimeout(timer)
      const check = ++version.current
      let delay = 4000
      try {
        const { turns: history, ...next } = await api.workspace(activeChat.current)
        if (stopped || check !== version.current) return
        activeChat.current = next.conversation_id
        setChatId(next.conversation_id)
        sessionStorage.setItem(activeChatKey, next.conversation_id)
        setWorkspace(next)
        setTurns(history)
        setLoadingChat(false)
        setDisconnected(false)
        retryDelay = 2000
        if (next.documents.some(sourceActive) || history.some(turnActive)) delay = 850
      } catch {
        if (stopped || check !== version.current) return
        setDisconnected(true)
        delay = retryDelay
        retryDelay = Math.min(retryDelay * 2, 12000)
      }
      timer = setTimeout(poll, delay)
    }

    requestPoll.current = () => { void poll() }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      const checkVersion = runtimeVersion.current
      const next = await api.runtime().catch(() => undefined)
      if (stopped) return
      if (checkVersion === runtimeVersion.current) setRuntime(next)
      timer = setTimeout(check, 8000)
    }
    void check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  const refresh = useCallback(() => requestPoll.current(), [])

  function modelChanged(provider: Provider, model: string) {
    runtimeVersion.current++
    setRuntime(current => current && ({ ...current, provider, answer_model: model }))
  }

  function selectChat(id: string) {
    if (activeChat.current === id) return
    activeChat.current = id
    sessionStorage.setItem(activeChatKey, id)
    setChatId(id)
    setTurns([])
    setLoadingChat(true)
    refresh()
  }

  function saveSources(sources: Source[]) {
    setWorkspace(current => current && ({
      ...current, documents: sources.reduce(upsert, current.documents),
    }))
    refresh()
  }

  function saveTurn(turn: Turn) {
    if (turn.conversation_id === activeChat.current) setTurns(current => upsert(current, turn))
    refresh()
  }

  function removeSource(id: string, affected: string[]) {
    setWorkspace(current => current && ({
      ...current, documents: current.documents.filter(item => item.id !== id),
    }))
    setTurns(current => current.map(turn => {
      const scope = { ...turn.scope, sources: turn.scope.sources.filter(source => source.id !== id) }
      if (!affected.includes(turn.id)) return { ...turn, scope }
      return { ...turn, scope: { ...scope, passage_id: null }, status: "removed", evidence: [], answer: null, error: null }
    }))
    refresh()
  }

  return {
    workspace, chatId, turns, loadingChat, runtime, disconnected, refresh, selectChat, modelChanged,
    isActiveChat: (id: string) => activeChat.current === id, saveSources, saveTurn, removeSource,
  }
}
