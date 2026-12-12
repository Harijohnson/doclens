import json
from time import perf_counter

import httpx

from app import settings
from app.errors import Problem
from app.research.model import Ollama


class WorkspaceModels(Ollama):
    def __init__(self, store):
        super().__init__()
        self.store = store
        self.cloud = httpx.Client(base_url="https://openrouter.ai/api/v1/", timeout=120)

    def close(self):
        self.cloud.close()
        super().close()

    def configuration(self):
        with self.store.connect() as db:
            return settings.load(db, self.answer_model)

    def status(self):
        config = self.configuration()
        required = [self.embedding_model]
        if config["provider"] == "ollama":
            required.append(config["ollama_model"])
        provider = config["provider"]
        return {**self._status(required), "provider": provider, "answer_model": config[f"{provider}_model"]}

    def available_models(self, provider):
        if provider == "ollama":
            return sorted(tag for tag in self._tags() if "cloud" not in tag.lower())
        try:
            response = self.cloud.get("models", timeout=10)
            response.raise_for_status()
            return sorted(item["id"] for item in response.json()["data"])
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise Problem("cloud_catalog", 502) from None

    def verify_key(self, key):
        try:
            response = self.cloud.get("key", headers={"Authorization": "Bearer " + key}, timeout=8)
            if response.status_code == 401:
                raise Problem("cloud_key")
            if response.status_code == 403:
                raise Problem("cloud_access")
            response.raise_for_status()
            info = response.json()["data"]
            if not isinstance(info, dict):
                raise ValueError
            if info.get("is_management_key") or info.get("is_provisioning_key"):
                raise Problem("cloud_key")
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise Problem("cloud_verify", 502) from None

    def generate(self, system, payload, schema):
        config = self.configuration()
        if config["provider"] == "ollama":
            return self._generate_local(config["ollama_model"], system, payload, schema)
        started = perf_counter()
        try:
            response = self.cloud.post("chat/completions", headers={
                "Authorization": "Bearer " + config["api_key"],
            }, json={
                "model": config["openrouter_model"],
                "messages": [
                    {"role": "system", "content": system + "\nReturn only JSON matching this schema: " + json.dumps(schema)},
                    {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
                ],
                "stream": False,
            })
            if response.status_code == 403:
                raise Problem("cloud_access")
            if response.status_code == 401:
                raise Problem("cloud_key")
            if response.status_code == 402:
                raise Problem("cloud_credit")
            response.raise_for_status()
            body = response.json()
            content = body["choices"][0]["message"]["content"]
            if not isinstance(content, str) or not content.strip():
                raise Problem("invalid_answer")
            return content, {"generation_ms": round((perf_counter() - started) * 1000),
                             "model": config["openrouter_model"]}
        except httpx.HTTPError:
            raise Problem("cloud_request") from None
        except (KeyError, ValueError, IndexError, TypeError):
            raise Problem("invalid_answer") from None
