import json
import os
import re
from time import perf_counter

import httpx
import numpy as np

from app.errors import Problem


class Ollama:
    def __init__(self):
        port = int(os.getenv("DOCLENS_OLLAMA_PORT", "11434"))
        self.embedding_model = os.getenv("DOCLENS_EMBEDDING_MODEL", "all-minilm:22m")
        self.answer_model = os.getenv("DOCLENS_ANSWER_MODEL", "qwen3:1.7b")
        for tag in (self.embedding_model, self.answer_model):
            if not re.fullmatch(r"[\w.-]+:[\w.-]+", tag) or "cloud" in tag.lower():
                raise ValueError("Use explicit tags for local Ollama models.")
        self.client = httpx.Client(
            base_url=f"http://127.0.0.1:{port}",
            timeout=httpx.Timeout(120, connect=2),
            trust_env=False,
        )

    def close(self):
        self.client.close()

    def _read(self, path, payload=None, *, timeout=None):
        try:
            response = self.client.request(
                "POST" if payload is not None else "GET", path, json=payload,
                timeout=timeout or self.client.timeout,
            )
            if response.status_code == 404:
                raise Problem("model_missing")
            if path == "/api/embed" and response.status_code in (400, 413):
                message = str(response.json().get("error", "")).lower()
                if "context length" in message or "too long" in message:
                    raise Problem("embedding_input")
            response.raise_for_status()
            return response.json()
        except httpx.TimeoutException:
            raise Problem("model_timeout") from None
        except httpx.ConnectError:
            raise Problem("runtime_unavailable") from None
        except (httpx.HTTPError, ValueError, AttributeError):
            raise Problem("model_error") from None

    def _tags(self):
        return {item["name"]: item["digest"] for item in self._read("/api/tags", timeout=2)["models"]}

    def status(self):
        return self._status([self.embedding_model, self.answer_model])

    def _status(self, required):
        try:
            tags = self._tags()
            missing = [model for model in required if model not in tags]
            return {"state": "models_missing" if missing else "ready", "missing": missing}
        except Problem:
            return {"state": "unavailable", "missing": []}

    def embedding_identity(self):
        digest = self._tags().get(self.embedding_model)
        if not digest:
            raise Problem("model_missing")
        return f"{self.embedding_model}@{digest}"

    def embed(self, texts: list[str]) -> np.ndarray:
        response = self._read("/api/embed", {
            "model": self.embedding_model, "input": texts, "truncate": False,
            "keep_alive": "2m", "options": {"num_gpu": 0},
        })
        try:
            vectors = np.asarray(response["embeddings"], dtype="<f4")
            expected_dimensions = 384 if self.embedding_model == "all-minilm:22m" else None
            if (response["model"] != self.embedding_model or vectors.ndim != 2
                    or len(vectors) != len(texts) or vectors.shape[1] == 0
                    or (expected_dimensions and vectors.shape[1] != expected_dimensions)
                    or not np.isfinite(vectors).all()):
                raise ValueError
            lengths = np.linalg.norm(vectors, axis=1, keepdims=True)
            if not np.isfinite(lengths).all() or (lengths <= 0).any():
                raise ValueError
            return vectors / lengths
        except (ValueError, TypeError, KeyError):
            raise Problem("invalid_embedding") from None

    def generate(self, system, payload, schema):
        return self._generate_local(self.answer_model, system, payload, schema)

    def _generate_local(self, model, system, payload, schema):
        started = perf_counter()
        response = self._read("/api/chat", {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
            "format": schema,
            "stream": False,
            **({"think": False} if model.startswith("qwen3:") else {}),
            "keep_alive": "2m",
            "options": {"temperature": 0, "num_ctx": 4096, "num_predict": 400, "num_gpu": 0},
        })
        try:
            if response["model"] != model or not response["done"]:
                raise ValueError
            return response["message"]["content"], {
                "generation_ms": round((perf_counter() - started) * 1000),
                "prompt_tokens": response.get("prompt_eval_count"),
                "completion_tokens": response.get("eval_count"),
                "model": response["model"],
            }
        except (KeyError, ValueError, TypeError):
            raise Problem("invalid_answer") from None
