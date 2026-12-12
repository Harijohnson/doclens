import { useEffect, useState } from "react"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { api, errorMessage, type ModelSettings, type Provider } from "@/lib/api"

export function SettingsPage() {
  const [config, setConfig] = useState<ModelSettings>()
  const [key, setKey] = useState("")
  const [models, setModels] = useState<string[]>([])
  const [catalogHint, setCatalogHint] = useState("")
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const provider = config?.provider

  useEffect(() => {
    let active = true
    api.settings().then(value => { if (active) setConfig(value) })
      .catch(reason => { if (active) setError(errorMessage(reason)) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!provider) return
    let active = true
    api.models(provider).then(({ models }) => {
      if (active) {
        setModels(models)
        setCatalogHint(models.length ? "" : "Enter a model ID to use.")
      }
    }).catch(() => {
      if (active) setCatalogHint("Couldn’t load the model list. You can still enter a model ID.")
    })
    return () => { active = false }
  }, [provider])

  const modelField = provider === "ollama" ? "ollama_model" : "openrouter_model"

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!config || busy) return
    setBusy(true)
    setSaved(false)
    setError("")
    try {
      setConfig(await api.saveSettings(config.provider, config[modelField].trim(), key.trim()))
      setKey("")
      setSaved(true)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  return <main className="mx-auto flex max-w-xl flex-col gap-7 px-6 py-10">
    <Button asChild variant="ghost" className="self-start"><a href="/"><ArrowLeft /> Back to workspace</a></Button>
    <h1 className="text-3xl font-semibold">Settings</h1>
    {config ? <form onSubmit={save} onChange={() => { setSaved(false); setError("") }}>
      <fieldset disabled={busy}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="provider">Answer provider</FieldLabel>
            <select id="provider" className="settings-control" value={provider} onChange={event => {
              setModels([])
              setCatalogHint("")
              setConfig({ ...config, provider: event.target.value as Provider })
            }}>
              <option value="ollama">Ollama</option>
              <option value="openrouter">OpenRouter</option>
            </select>
            <FieldDescription>{provider === "openrouter"
              ? "OpenRouter receives your question, prior questions used for context, document names, and retrieved excerpts. Ollama still runs locally for indexing and search."
              : "Ollama runs both the answer model and the embedding model on this computer."}</FieldDescription>
          </Field>
          {provider === "openrouter" && <Field>
            <FieldLabel htmlFor="api-key">OpenRouter API key</FieldLabel>
            <input className="settings-control" id="api-key" type="password" autoComplete="off" spellCheck={false}
              placeholder={config.has_api_key ? "Saved key · enter a new key to replace it" : "Enter your API key"}
              required={!config.has_api_key} value={key} onChange={event => setKey(event.target.value)} />
            <FieldDescription>Use an OpenRouter key beginning with sk-or-. The verified key is saved in this computer’s workspace database.</FieldDescription>
          </Field>}
          <Field>
            <FieldLabel htmlFor="answer-model">Answer model</FieldLabel>
            <input className="settings-control" id="answer-model" list="model-list" required autoComplete="off"
              placeholder={provider === "ollama" ? "Choose or enter a local model tag" : "Choose or enter an OpenRouter model ID"}
              value={config[modelField]} onChange={event => setConfig({ ...config, [modelField]: event.target.value })} />
            <datalist id="model-list">{models.map(model => <option key={model} value={model} />)}</datalist>
            {catalogHint && <FieldDescription>{catalogHint}</FieldDescription>}
          </Field>
          <Button type="submit" className="self-start">{busy ? "Saving…" : "Save settings"}</Button>
        </FieldGroup>
      </fieldset>
    </form> : !error && <p role="status">Loading settings…</p>}
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Settings saved.</p>}
  </main>
}
