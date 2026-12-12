import json
from io import BytesIO
from threading import Event
from time import monotonic, sleep

import numpy as np
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app.errors import Problem
from app.ingestion.extract import Extract, chunks
from app.main import ROOT, create_app
from app.research.pipeline import Claim, excerpts, resolve_answer
from app.storage.db import Store


def selection(*ids, missing=False):
    return {"answer": "Seven days later." if ids else "", "excerpt_ids": list(ids), "missing": missing}


class Model:
    def __init__(self):
        self.embeds = []
        self.requests = []
        self.fail_embed = False
        self.answer = None

    def embedding_identity(self):
        return "test@1"

    def status(self):
        return {"state": "ready", "missing": []}

    def embed(self, texts):
        self.embeds.append(texts)
        if self.fail_embed:
            raise Problem("runtime_unavailable")
        return np.array([[1, 0] for _ in texts], dtype="<f4")

    def generate(self, _system, payload, _schema):
        self.requests.append(payload)
        result = self.answer(payload) if self.answer else selection(1)
        return json.dumps(result), {"model": "test"}


@pytest.fixture
def workspace(tmp_path):
    model = Model()
    with TestClient(create_app(tmp_path, model)) as client:
        yield client, model


def wait(client, path, *statuses):
    expires = monotonic() + 6
    while monotonic() < expires:
        response = client.get(path)
        assert response.is_success, response.text
        item = response.json()
        if item["status"] in statuses:
            return item
        if item["status"] in {"ready", "answered", "insufficient_evidence", "removed", "failed", "interrupted"}:
            pytest.fail(f"Unexpected final stage: {item['status']}, {item.get('error')}")
        sleep(0.025)
    pytest.fail(f"Timed out waiting for {statuses}")


def upload(client, text=b"Recall was tested after seven days.\n\nFour weeks was not measured.", name="notes.txt"):
    response = client.post("/api/documents", files={"file": (name, text)})
    assert response.status_code == 202, response.text
    return response.json()["status_url"]


def ask(client, request_id="question-one", scope=None, question="When was recall tested?"):
    response = client.post("/api/turns", json={"request_id": request_id, "scope": scope or {"mode": "all"}, "question": question})
    assert response.status_code == 202, response.text
    return response.json()["status_url"]


def test_upload_duplicate_failure_and_restart(tmp_path):
    model = Model()
    model.fail_embed = True
    with TestClient(create_app(tmp_path, model)) as client:
        notebook = client.get("/api/workspace").json()["notebook"]
        url = upload(client)
        assert wait(client, url, "failed")["error"]["code"] == "runtime_unavailable"
        with Store(tmp_path).connect() as db:
            assert db.execute("SELECT count(*) FROM passages").fetchone()[0] == 0
        duplicate = client.post("/api/documents", files={"file": ("copy.txt", b"Recall was tested after seven days.\n\nFour weeks was not measured.")})
        assert duplicate.status_code == 200
        assert duplicate.json()["duplicate"]
        assert duplicate.json()["status_url"] == url

    model.fail_embed = False
    with TestClient(create_app(tmp_path, model)) as client:
        assert client.get("/api/workspace").json()["notebook"] == notebook
        assert client.post(url + "/retry").status_code == 202
        assert wait(client, url, "ready")["passage_count"] == 2
    with TestClient(create_app(tmp_path, model)) as client:
        assert client.get(url).json()["status"] == "ready"


def test_new_chat_shares_sources_but_keeps_history_and_context_separate(tmp_path):
    model = Model()
    with TestClient(create_app(tmp_path, model)) as client:
        source = wait(client, upload(client), "ready")
        original = wait(client, ask(client), "answered")
        for _ in range(2):
            assert client.put("/api/conversations/second-chat").json() == {"id": "second-chat"}
        chat_url = "/api/workspace?conversation_id=second-chat"
        snapshot = client.get(chat_url).json()
        assert snapshot["documents"] == [source]
        assert snapshot["turns"] == []
        assert [chat["id"] for chat in snapshot["conversations"]] == ["second-chat", "conversation"]

        request = {"request_id": "question-one", "question": original["question"], "conversation_id": "second-chat"}
        assert client.post("/api/turns", json=request).status_code == 409
        assert client.post("/api/turns", json={**request, "conversation_id": "unknown", "request_id": "invalid-chat"}).status_code == 404
        assert client.post("/api/turns", json={**request, "conversation_id": "conversation"}).json()["id"] == original["id"]

        request.update(request_id="second-first", question="What did the researchers test?")
        response = client.post("/api/turns", json=request)
        assert response.status_code == 202
        second = wait(client, response.json()["status_url"], "answered")
        assert model.requests[-1]["previous_questions"] == []
        follow_up = client.post("/api/turns", json={**request, "request_id": "second-follow-up", "question": "When did they test it?"})
        assert follow_up.status_code == 202
        wait(client, follow_up.json()["status_url"], "answered")
        assert model.requests[-1]["previous_questions"] == [second["question"]]
        assert client.get("/api/turns").json()["turns"] == [original]

    with TestClient(create_app(tmp_path, model)) as client:
        snapshot = client.get(chat_url).json()
        assert snapshot["conversation_id"] == "second-chat"
        assert snapshot["turns"][0] == second
        assert snapshot["conversations"][0]["title"] == second["question"]
        assert client.get("/api/turns?conversation_id=second-chat").json()["turns"] == snapshot["turns"]


def test_pdf_provenance_and_rejections(workspace):
    client, model = workspace
    paper = ROOT / "eval" / "sources" / "Spacing and delayed recall.pdf"
    pdf_bytes = paper.read_bytes()
    source = wait(client, upload(client, pdf_bytes, paper.name), "ready")
    assert source["page_count"] == 2
    all_locations = wait(client, ask(client), "answered")["evidence"]
    result = next(item for item in all_locations if item["locator"] == "Page 2")
    selected = client.get("/api/passages/" + result["passage_id"]).json()
    assert "mean of 18 of 30" in " ".join(selected["text"].split())
    assert selected["before"]["locator"] == "Page 1"
    assert selected["original"] == {"kind": "pdf", "page": 2}
    original = client.get(f"/api/documents/{source['id']}/original")
    assert original.headers["content-type"] == "application/pdf"
    assert original.headers["content-disposition"].startswith("inline;")
    assert original.content == pdf_bytes
    path = upload(client, b"%PDF-1.7\ninvalid", "broken.pdf")
    assert wait(client, path, "failed")["error"]["code"] == "invalid_pdf"
    blank = PdfWriter()
    blank.add_blank_page(width=100, height=100)
    stream = BytesIO()
    blank.write(stream)
    assert wait(client, upload(client, stream.getvalue(), "scan.pdf"), "failed")["error"]["code"] == "scanned_pdf"
    assert client.post("/api/documents", files={"file": ("wrong.pdf", b"hello")}).status_code == 415
    assert client.post("/api/documents", files={"file": ("wrong.exe", b"hello")}).status_code == 415
    assert wait(client, upload(client, b"\xff\xfe\x00\x00"), "failed")["error"]["code"] == "invalid_text"
    assert model.embeds


def test_original_text_context_and_restoring_legacy_upload(tmp_path):
    model = Model()
    content = (b"Recall was tested after seven days.\r\n"
               + b"The researcher recorded the recall results. " * 16
               + b"\r\n\r\nThis section describes a separate test.")
    with TestClient(create_app(tmp_path, model)) as client:
        source = wait(client, upload(client, content, "notes.txt"), "ready")
        source_id = source["id"]
        original_url = f"/api/documents/{source_id}/original"
        turn_url = ask(client)
        turn = wait(client, turn_url, "answered")
        passage_url = "/api/passages/" + turn["evidence"][0]["passage_id"]
        passage = client.get(passage_url).json()
        assert passage["locator"] == "Paragraph 1"
        context = passage["original"]
        assert context["kind"] == "txt"
        assert context["after"].strip()
        assert context["before"] + passage["text"] + context["after"] == content.decode().split("\r\n\r\n")[0].replace("\r\n", "\n").strip()
        assert not context["truncated_before"] and not context["truncated_after"]
        original = client.get(original_url)
        assert original.headers["content-type"].startswith("text/plain")
        assert original.headers["cache-control"] == "no-store"
        assert original.content == content

    stored_file = Store(tmp_path).staged_file(source_id)
    stored_file.unlink()
    with TestClient(create_app(tmp_path, model)) as client:
        assert client.get(original_url).status_code == 404
        saved = client.get(passage_url).json()
        assert saved["original"] is None and saved["text"] == passage["text"]
        restored = client.post("/api/documents", files={"file": ("notes-copy.txt", content)})
        assert restored.status_code == 200
        assert restored.json()["restored"] and restored.json()["duplicate"]
        assert restored.json()["document"]["id"] == source_id
        assert client.get(passage_url).json() == passage
        assert client.get(turn_url).json() == turn

    with TestClient(create_app(tmp_path, model)) as client:
        assert client.get(original_url).content == content
        removed = client.delete(f"/api/documents/{source_id}")
        assert removed.status_code == 200
        assert client.get(original_url).status_code == 404
        assert not stored_file.exists()


def test_evidence_first_scope_and_follow_up(workspace):
    client, model = workspace
    first = wait(client, upload(client), "ready")
    second = wait(client, upload(client, b"Students took the quiz 48 hours later.", "other.txt"), "ready")
    entered, release = Event(), Event()

    def paused(payload):
        entered.set()
        assert release.wait(4)
        return selection(1, 1)

    model.answer = paused
    try:
        path = ask(client, scope={"mode": "selected", "document_ids": [first["id"]]})
        assert entered.wait(3)
        during = client.get(path).json()
        assert during["status"] == "evidence_ready"
        assert during["answer"] is None
        assert {item["document_id"] for item in during["evidence"]} == {first["id"]}
        assert second["id"] not in {item["id"] for item in during["scope"]["sources"]}
        assert client.get("/api/turns").json()["turns"][0] == during
        assert ask(client, scope={"mode": "selected", "document_ids": [first["id"]]}) == path
        assert client.post("/api/turns", json={"request_id": "question-one", "question": "Different"}).status_code == 409
    finally:
        release.set()
    answered = wait(client, path, "answered")
    assert answered["answer"]["format"] == "direct_answer"
    assert answered["answer"]["claims"] == [
        {"source": None, "text": "Seven days later.", "citations": [1]}
    ]
    embeds = len(model.embeds)
    model.answer = lambda _: selection(missing=True)
    passage = answered["evidence"][0]["passage_id"]
    follow_up = ask(client, "follow-up", {"mode": "passage", "passage_id": passage}, "Did they test again after a month?")
    result = wait(client, follow_up, "insufficient_evidence")
    assert len(model.embeds) == embeds
    assert result["answer"]["claims"] == []
    assert result["answer"]["gaps"]
    assert [item["passage_id"] for item in result["evidence"]] == [passage]


@pytest.mark.parametrize("invalid", [
    selection(99),
    selection(0),
    {**selection(1), "text": "The volunteers were 25 years old."},
    selection("1"),
    selection(1, missing="false"),
])
def test_invalid_answers_preserve_evidence_for_retry(workspace, invalid):
    client, model = workspace
    wait(client, upload(client), "ready")
    model.answer = lambda _: invalid
    path = ask(client)
    result = wait(client, path, "failed")
    assert result["error"]["code"] == "invalid_answer"
    assert result["evidence"] and result["answer"] is None

    def timed_out(_):
        raise Problem("model_timeout")

    model.answer = timed_out
    assert client.post(path + "/retry").status_code == 202
    assert wait(client, path, "failed")["error"]["code"] == "model_timeout"
    model.answer = None
    assert client.post(path + "/retry").status_code == 202
    answered = wait(client, path, "answered")
    assert answered["evidence"] == result["evidence"]
    assert answered["scope"] == result["scope"]


def test_abstains_when_the_named_study_is_outside_scope(workspace):
    client, model = workspace
    source = wait(client, upload(client, b"The Lakeview study enrolled 48 students.", "lakeview.txt"), "ready")
    wait(client, upload(client, b"The Northbridge study enrolled 60 students.", "northbridge.txt"), "ready")
    path = ask(client, scope={"mode": "selected", "document_ids": [source["id"]]},
               question="How many students were in the Northbridge study?")
    result = wait(client, path, "insufficient_evidence")
    assert result["answer"]["claims"] == []
    assert result["evidence"] and not model.requests


def test_comparison_rejects_excerpt_from_the_wrong_side():
    by_id = {1: Claim(text="The students took a math test.", citations=[1], source="B")}
    raw = json.dumps({"a": selection(1), "b": selection(missing=True)})
    with pytest.raises(Problem, match="invalid_answer"):
        resolve_answer(raw, by_id, comparison=True)


def test_pdf_page_number_is_not_an_answer_excerpt():
    assert list(excerpts("Classroom assignment was not randomized. 1", "Page 1")) == [
        "Classroom assignment was not randomized."
    ]
    assert list(excerpts("1", "Paragraph 1")) == ["1"]


def test_compare_and_remove_even_uncited_evidence(tmp_path):
    model = Model()
    with TestClient(create_app(tmp_path, model)) as client:
        first_url = upload(client)
        first = wait(client, first_url, "ready")
        second_url = upload(client, b"Students had a math lesson. No test is described.", "other.txt")
        second = wait(client, second_url, "ready")
        second_id = second["id"]

        def comparison(payload):
            assert {row["source"] for row in payload["evidence"]} == {"A", "B"}
            return {"a": selection(1), "b": selection(missing=True)}

        model.answer = comparison
        scope = {"mode": "compare", "document_ids": [first["id"], second_id]}
        path = ask(client, scope=scope)
        result = wait(client, path, "answered")
        assert {item["document_id"] for item in result["evidence"]} == {first["id"], second_id}
        assert result["answer"]["gaps"][0]["source"] == "B"
        assert result["answer"]["claims"][0]["source"] == "A"
        model.answer = None
        unaffected = ask(client, "unaffected", {"mode": "selected", "document_ids": [first["id"]]})
        wait(client, unaffected, "answered")

        entered, release, finished = Event(), Event(), Event()

        def late(payload):
            entered.set()
            assert release.wait(3)
            output = comparison(payload)
            finished.set()
            return output

        model.answer = late
        try:
            pending = ask(client, "pending", scope)
            assert entered.wait(3)
            deleted = client.delete(second_url).json()["affected_turn_ids"]
            assert set(deleted) == {result["id"], pending.rsplit("/", 1)[-1]}
        finally:
            release.set()
        assert finished.wait(3)
        assert client.get(pending).json()["status"] == "removed"
        assert client.get(unaffected).json()["status"] == "answered"
        for item in result["evidence"]:
            if item["document_id"] == second_id:
                assert client.get("/api/passages/" + item["passage_id"]).status_code == 404
    with TestClient(create_app(tmp_path, model)) as client:
        for url in (path, pending):
            saved = client.get(url).json()
            assert saved["status"] == "removed"
            assert saved["answer"] is None and saved["evidence"] == []
            assert saved["question"] == "When was recall tested?"
            assert second_id not in {source["id"] for source in saved["scope"]["sources"]}


def test_chunks_preserve_location_and_verbatim_qualifiers():
    raw = "The study did not report any 30-day results. " * 45
    pieces = list(chunks(Extract("Page 3", raw)))
    assert len(pieces) > 1
    assert all(piece.locator == "Page 3" and piece.text in raw for piece in pieces)
    assert any("did not report any 30-day results" in piece.text for piece in pieces)
    assert list(chunks(Extract("Paragraph 2", "x" * 2500)))[-1].text


def test_restart_marks_active_jobs_interrupted(tmp_path):
    model = Model()
    with TestClient(create_app(tmp_path, model)) as client:
        wait(client, upload(client), "ready")
        path = ask(client)
        final = wait(client, path, "answered")
    with Store(tmp_path).connect(write=True) as db:
        db.execute("UPDATE turns SET status = 'evidence_ready', answer_json = NULL WHERE id = ?", (final["id"],))
        db.execute("UPDATE jobs SET status = 'running' WHERE turn_id = ?", (final["id"],))
    with TestClient(create_app(tmp_path, model)) as client:
        interrupted = client.get(path).json()
        assert interrupted["status"] == "interrupted"
        assert interrupted["evidence"] == final["evidence"]
        assert interrupted["answer"] is None
        assert client.post(path + "/retry").status_code == 202
        assert wait(client, path, "answered")["scope"] == final["scope"]

def test_answer_provider_switch_and_persistence(tmp_path, monkeypatch):
    import httpx

    app = create_app(tmp_path)
    with TestClient(app) as client:
        runtime = app.state.model
        monkeypatch.setattr(runtime, "_tags", lambda: {})
        initial = client.get("/api/settings").json()
        assert initial["provider"] == "ollama"
        assert client.get("/api/runtime").json()["answer_model"] == initial["ollama_model"]
        cloud = {"provider": "openrouter", "model": "example/chat"}
        assert client.put("/api/settings", json=cloud).status_code == 422
        def respond(request):
            if request.url.path.endswith("/key"):
                if request.headers["authorization"] != "Bearer sk-or-example-secret":
                    return httpx.Response(401)
                return httpx.Response(200, json={"data": {"is_management_key": False}})
            if request.url.path.endswith("/models"):
                return httpx.Response(200, json={"data": [{"id": "example/chat"}]})
            assert request.url.path == "/api/v1/chat/completions"
            assert request.headers["authorization"] == "Bearer sk-or-example-secret"
            assert json.loads(request.content)["model"] == cloud["model"]
            return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}]})

        runtime.cloud.close()
        runtime.cloud = httpx.Client(base_url="https://openrouter.ai/api/v1/", transport=httpx.MockTransport(respond))
        saved = client.put("/api/settings", json={**cloud, "api_key": "sk-or-example-secret"})
        assert saved.json()["has_api_key"] and "sk-or-example-secret" not in saved.text
        status = client.get("/api/runtime").json()
        assert (status["provider"], status["answer_model"]) == ("openrouter", cloud["model"])

        assert client.get("/api/settings/models?provider=openrouter").json()["models"] == [cloud["model"]]
        assert runtime.generate("instructions", {}, {})[0] == "{}"
        rejected = client.put("/api/settings", json={**cloud, "api_key": "sk-or-invalid"})
        assert rejected.json()["error"]["code"] == "cloud_key"
        assert runtime.generate("instructions", {}, {})[0] == "{}"
        local = {"provider": "ollama", "model": "other:latest"}
        assert client.put("/api/settings", json=local).json()["openrouter_model"] == cloud["model"]
        assert client.put("/api/settings", json=cloud).json()["ollama_model"] == local["model"]
    with TestClient(create_app(tmp_path)) as client:
        assert client.get("/api/settings").json() == {
            "provider": "openrouter", "ollama_model": local["model"], "openrouter_model": cloud["model"],
            "has_api_key": True,
        }
