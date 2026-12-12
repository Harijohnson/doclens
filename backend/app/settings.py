from typing import Literal

from pydantic import BaseModel, Field, SecretStr

from app.errors import Problem

Provider = Literal["ollama", "openrouter"]


class SettingsUpdate(BaseModel):
    provider: Provider
    model: str = Field(min_length=1, max_length=256, pattern=r"^[A-Za-z0-9][A-Za-z0-9_./:+-]*$")
    api_key: SecretStr | None = None


def load(db, default_model):
    row = db.execute("SELECT * FROM model_settings WHERE id = 1").fetchone()
    if row:
        return dict(row)
    return dict(provider="ollama", ollama_model=default_model, openrouter_model="", api_key="")


def public(settings):
    return {name: settings[name] for name in ("provider", "ollama_model", "openrouter_model")} | {
        "has_api_key": bool(settings["api_key"])
    }


def save(store, default_model, update, verify_key):
    key = None
    if update.provider == "openrouter":
        with store.connect() as db:
            previous = load(db, default_model)["api_key"]
        key = previous if update.api_key is None else update.api_key.get_secret_value().strip()
        if (not key.startswith("sk-or-") or not key.isascii() or not key.isprintable()
                or " " in key or len(key) > 1024):
            raise Problem("cloud_key")
        verify_key(key)
    with store.connect(write=True) as db:
        settings = load(db, default_model)
        settings["provider"] = update.provider
        if update.provider == "ollama":
            import re
            if not re.fullmatch(r"[\w.-]+:[\w.-]+", update.model) or "cloud" in update.model.lower():
                raise Problem("invalid_local_tag")
        else:
            if update.api_key is None and settings["api_key"] != key:
                raise Problem("settings_changed", 409)
            settings["api_key"] = key
        settings[f"{update.provider}_model"] = update.model
        db.execute("""
            INSERT OR REPLACE INTO model_settings(id, provider, ollama_model, openrouter_model, api_key)
            VALUES (1, :provider, :ollama_model, :openrouter_model, :api_key)
        """, settings)
        return public(settings)
