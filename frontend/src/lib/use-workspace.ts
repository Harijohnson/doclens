import { useCallback, useEffect, useRef, useState } from "react"
import { api, sourceActive, turnActive, type Runtime, type Source, type Turn, type Workspace } from "./api"

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some(current => current.id === item.id)
    ? items.map(current => current.id === item.id ? item : current)
    : [...items, item]
}

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>()
  const [turns, setTurns] = useState<Turn[]>([])
  const [runtime, setRuntime] = useState<Runtime>()
  const [disconnected, setDisconnected] = useState(false)
  const version = useRef(0)
  const requestPoll = useRef<() => void>(() => {})

  useEffect(() => {
    let stopped = false
    let retryDelay = 2000
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      clearTimeout(timer)
      const check = ++version.current
      let delay = 4000
      try {
        const [next, history] = await Promise.all([api.workspace(), api.turns()])
        if (stopped || check !== version.current) return
        setWorkspace(next)
        setTurns(history)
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
      const next = await api.runtime().catch(() => undefined)
      if (stopped) return
      setRuntime(next)
      timer = setTimeout(check, 8000)
    }
    void check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  const refresh = useCallback(() => requestPoll.current(), [])

  function saveSources(sources: Source[]) {
    setWorkspace(current => current && ({
      ...current, documents: sources.reduce(upsert, current.documents),
    }))
    refresh()
  }

  function saveTurn(turn: Turn) {
    setTurns(current => upsert(current, turn))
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

  return { workspace, turns, runtime, disconnected, refresh, saveSources, saveTurn, removeSource }
}
