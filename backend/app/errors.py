RETRYABLE_INDEX = {
    "interrupted", "runtime_unavailable", "model_missing", "model_timeout",
    "model_error", "invalid_embedding", "internal_error",
}

MESSAGES = {
    "cloud_key": "Enter an active OpenRouter inference key beginning with sk-or- in Settings.",
    "cloud_access": "OpenRouter denied access. Check your account permissions and model access.",
    "cloud_verify": "Could not verify the key with OpenRouter. Check connectivity and try saving again.",
    "settings_changed": "Another session changed the saved key. Reload Settings and try again.",
    "cloud_credit": "OpenRouter reported insufficient credit for this model.",
    "cloud_request": "OpenRouter could not complete the request. Check the selected model and retry.",
    "cloud_catalog": "OpenRouter's model list is unavailable. Enter a model ID or try again later.",
    "invalid_local_tag": "Enter a local Ollama model with an explicit tag, such as qwen3:1.7b.",
    "too_large": "Choose a file under 15 MB.",
    "too_many_pages": "Choose a PDF with at most 100 pages.",
    "unsupported": "Choose a text-based PDF or a UTF-8 TXT file.",
    "empty_file": "This file is empty. Choose a file containing text.",
    "invalid_text": "Save this note as plain UTF-8 text and upload it again.",
    "invalid_pdf": "This file could not be read as a PDF.",
    "encrypted_pdf": "Unlock this PDF before uploading it.",
    "scanned_pdf": "This PDF has no extractable text. Upload an OCR copy or a TXT export.",
    "missing_upload": "The staged file is unavailable. Remove this source and upload it again.",
    "missing_original": "Upload the same file again to restore the original document.",
    "runtime_unavailable": "Start Ollama on this computer and retry.",
    "model_missing": "Pull the configured local Ollama models and retry.",
    "model_timeout": "Ollama took too long to respond. Retry when it is ready.",
    "model_error": "Ollama could not process this request. Check the local runtime and retry.",
    "embedding_input": "This text exceeds the embedding model’s context limit.",
    "invalid_embedding": "The embedding model returned incompatible vectors.",
    "index_incompatible": "Remove and re-upload these sources to index them with the current embedding model.",
    "invalid_answer": "DocLens couldn't validate the selected excerpts. The retrieved passages are available to read.",
    "interrupted": "The app restarted during this job. Retry to continue.",
    "missing_source": "This source or passage is no longer available.",
    "missing_turn": "This question could not be found.",
    "missing_conversation": "This chat could not be found.",
    "invalid_scope": "Choose ready sources for this question.",
    "queue_full": "The workspace queue is full. Wait for a job to finish and try again.",
    "library_full": "The notebook holds up to 40 sources. Remove a source before uploading another.",
    "request_conflict": "This submission ID already belongs to another question.",
    "not_retryable": "This job cannot be retried in its current state.",
    "internal_error": "The job could not finish. Retry or check the local app logs.",
    "invalid_request": "Check the form values and try again.",
}


class Problem(Exception):
    def __init__(self, code: str, status: int = 422):
        super().__init__(code)
        self.code = code
        self.status = status


def error_detail(code: str | None):
    return {"code": code, "message": MESSAGES[code]} if code else None
