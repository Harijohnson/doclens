"""Run the labeled fixture questions in an isolated notebook with local Ollama."""
import argparse
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter, sleep

from fastapi.testclient import TestClient

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "backend"))
from app.main import create_app
from app.research.model import Ollama

SOURCES = {
    "notes": "Interleaving field notes.txt",
    "classroom": "Practice schedules in the classroom.pdf",
    "spacing": "Spacing and delayed recall.pdf",
}
ACTIVE = {"queued", "indexing", "retrieving", "evidence_ready"}


def wait(client, url, submitted):
    evidence_seconds = None
    while perf_counter() - submitted < 135:
        record = client.get(url).raise_for_status().json()
        elapsed = round(perf_counter() - submitted, 2)
        if record.get("evidence") and evidence_seconds is None:
            evidence_seconds = elapsed
        if record["status"] not in ACTIVE:
            return record, elapsed, evidence_seconds
        sleep(0.2)
    raise TimeoutError("The fixture job did not reach a terminal stage.")


def prepare(client):
    sources = {}
    passages = {}
    indexed_at = perf_counter()
    for alias, filename in SOURCES.items():
        path = HERE / "sources" / filename
        with path.open("rb") as file:
            submitted = client.post("/api/documents", files={"file": (filename, file)}).raise_for_status().json()
        source, elapsed, _ = wait(client, submitted["status_url"], indexed_at)
        if source["status"] != "ready":
            raise RuntimeError(source["error"]["message"])
        sources[alias] = source["id"]
        print(f"Indexed {filename} at {elapsed:.2f}s ({source['passage_count']} passages)", flush=True)
    return sources, passages


def run_case(client, case, sources, passages):
    if "compare" in case:
        scope = {"mode": "compare", "document_ids": [sources[key] for key in case["compare"]]}
    elif "scope" in case:
        scope = {"mode": "selected", "document_ids": [sources[key] for key in case["scope"]]}
    elif "passage" in case:
        scope = {"mode": "passage", "passage_id": passages[tuple(case["passage"])]}
    else:
        scope = {"mode": "all"}
    started = perf_counter()
    accepted = client.post("/api/turns", json={
        "request_id": case["id"], "question": case["question"], "scope": scope,
    }).raise_for_status().json()
    turn, elapsed, evidence_seconds = wait(client, accepted["status_url"], started)
    evidence = []
    for item in turn["evidence"]:
        alias = next(key for key, value in sources.items() if item["document_id"] == value)
        passages[alias, item["locator"]] = item["passage_id"]
        evidence.append({"id": item["id"], "source": alias, "locator": item["locator"]})
    locations = {(entry["source"], entry["locator"]) for entry in evidence}
    scoped_ids = {source["id"] for source in turn["scope"]["sources"]}
    return {
        "id": case["id"], "status": turn["status"], "seconds": elapsed,
        "evidence_seconds": evidence_seconds, "evidence": evidence,
        "coverage": [location for location in case["evidence"] if tuple(location) in locations],
        "expected_locations": case["evidence"], "expected_answer": case["expected"],
        "scope_respected": all(item["document_id"] in scoped_ids for item in turn["evidence"]),
        "abstention_correct": turn["status"] == "insufficient_evidence" if case.get("abstain") else None,
        "answer": turn["answer"], "error": turn["error"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write all results as JSON for claim review.")
    parser.add_argument("--case", action="append", help="Run the given case ID. Repeat to select several cases.")
    args = parser.parse_args()
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    if args.case:
        requested = set(args.case)
        unknown = requested - {case["id"] for case in cases}
        if unknown:
            parser.error("Unknown cases: " + ", ".join(sorted(unknown)))
        prerequisites = {"follow-up": "recall-counts", "exact-passage-gap": "recall-counts"}
        requested.update(prerequisites[case] for case in args.case if case in prerequisites)
        cases = [case for case in cases if case["id"] in requested]
    model = Ollama()
    records = []
    metadata = {}
    try:
        status = model.status()
        if status["state"] != "ready":
            raise SystemExit(f"Ollama status: {status}")
        metadata = {
            "ollama": model._read("/api/version")["version"],
            "embedding": model.embedding_identity(),
            "generator": model.answer_model,
            "generator_digest": model._tags()[model.answer_model],
        }
        print(json.dumps(metadata), flush=True)
        with TemporaryDirectory(prefix="doclens-eval-") as directory, TestClient(create_app(directory, model)) as client:
            sources, passages = prepare(client)
            for case in cases:
                record = run_case(client, case, sources, passages)
                records.append(record)
                print(f"{record['id']}: {record['status']} in {record['seconds']:.2f}s", flush=True)
    finally:
        model.close()
        if args.output and records:
            args.output.write_text(json.dumps({"models": metadata, "cases": records}, indent=2), encoding="utf-8")
    with_labels = [item for item in records if item["expected_locations"]]
    print(f"Full retrieval coverage: {sum(item['coverage'] == item['expected_locations'] for item in with_labels)}/{len(with_labels)}")
    abstentions = [item for item in records if item["abstention_correct"] is not None]
    print(f"Expected abstentions: {sum(item['abstention_correct'] for item in abstentions)}/{len(abstentions)}")
    print(f"Evidence in scope: {sum(item['scope_respected'] for item in records)}/{len(records)}")
    print("Review the factual claims and cited locations against the fixture text.")


if __name__ == "__main__":
    main()
