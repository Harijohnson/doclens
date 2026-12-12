import { useEffect, useState } from "react"
import { Check, ChevronDown } from "lucide-react"
import { Popover } from "radix-ui"
import { Button } from "@/components/ui/button"
import { api, errorMessage, type Provider, type Runtime } from "@/lib/api"

const names = { ollama: "Ollama", openrouter: "OpenRouter" }

function ModelChoices({ provider, runtime, choose, busy }: {
  provider: Provider
  runtime?: Runtime
  choose: (model: string) => void
  busy: boolean
}) {
  const [models, setModels] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("Loading models…")

  useEffect(() => {
    let active = true
    api.models(provider).then(result => {
      if (!active) return
      setModels(result.models)
      setStatus(result.models.length ? "" : "No models available. Enter a model ID.")
    }).catch(() => { if (active) setStatus("Model list unavailable. Enter a model ID.") })
    return () => { active = false }
  }, [provider])

  const term = query.trim()
  const matches = models.filter(model => model.toLowerCase().includes(term.toLowerCase()))
  return <>
    <input className="settings-control" aria-label="Search or enter a model ID" placeholder="Search or enter a model ID"
      value={query} disabled={busy} onChange={event => setQuery(event.target.value)} />
    <div className="max-h-56 overflow-y-auto" aria-label="Models">
      {status && <p role="status" className="px-2 py-1 text-sm text-muted-foreground">{status}</p>}
      {term && !matches.includes(term) && <Button type="button" variant="ghost" disabled={busy}
        className="w-full justify-start" onClick={() => choose(term)}><span className="truncate">Use {term}</span></Button>}
      {matches.map(model => <Button key={model} type="button" variant="ghost" disabled={busy}
        className="w-full justify-between" title={model} onClick={() => choose(model)}>
        <span className="truncate">{model}</span>
        {provider === runtime?.provider && model === runtime.answer_model && <Check aria-label="Selected" />}
      </Button>)}
    </div>
  </>
}

export function ModelPicker({ runtime, disabled, onSaved }: {
  runtime?: Runtime
  disabled: boolean
  onSaved: (provider: Provider, model: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<Provider>("ollama")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const label = runtime ? names[runtime.provider] + " · " + runtime.answer_model : "Choose model"

  async function choose(model: string) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await api.saveSettings(provider, model, "")
      onSaved(provider, model)
      setOpen(false)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  return <Popover.Root open={open} modal onOpenChange={next => {
    if (busy) return
    if (next) { setProvider(runtime?.provider ?? "ollama"); setError("") }
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button id="composer-model" type="button" variant="ghost" size="sm" disabled={disabled}
        className="ml-auto min-w-0 max-w-[46%] shrink gap-1" title={label} aria-label={"Change answer model, " + label}>
        <span className="truncate">{label}</span><ChevronDown aria-hidden="true" />
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content aria-label="Choose answer model" align="end" side="top" sideOffset={8} collisionPadding={12}
        className="z-50 flex max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) flex-col gap-2 overflow-y-auto rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg">
        <label htmlFor="chat-provider" className="text-sm font-medium">Answer provider</label>
        <select className="settings-control" id="chat-provider" value={provider} disabled={busy}
          onChange={event => { setProvider(event.target.value as Provider); setError("") }}>
          <option value="ollama">Ollama</option><option value="openrouter">OpenRouter</option>
        </select>
        <ModelChoices key={provider} provider={provider} runtime={runtime} choose={choose} busy={busy} />
        {busy && <p role="status" className="text-sm">Switching model…</p>}
        {error && <p role="alert" className="text-sm">{error} <a className="underline" href="/settings">Open settings</a></p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}
