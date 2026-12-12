"""
Milestone P2-B: real 3-model ML inference and honest telemetry.

Uses the trained artifacts in backend/ml/artifacts (no synthetic scores) and the
isolated temporary SQLite DB from conftest.py (never backend/contexta.db).
"""

import json
import math
import os
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.database as database
import app.main as main_module
import app.models  # noqa: F401
import app.services.ml_service as ml_module
from app.services.ml_service import (
    DEFAULT_ARTIFACT_DIR,
    FLOW_CAT_COLS,
    FLOW_NUM_COLS,
    MLInferenceService,
    ModelUnavailableError,
    get_ml_service,
)
from tests.auth_helpers import auth_headers_for, create_user

ASYNC_URL = os.environ["DATABASE_URL"]
SYNC_URL = os.environ["DATABASE_SYNC_URL"]
METADATA = json.loads((DEFAULT_ARTIFACT_DIR / "model_metadata.json").read_text(encoding="utf-8"))
MODEL_KEYS = ["intrusion_xgb", "anomaly_iforest", "vuln_exploit_gb"]

# Per-class medians from the UNSW-NB15 training set (Normal vs Generic attack).
BENIGN_FLOW = dict(dur=0.0386, spkts=12, dpkts=10, sbytes=1470, dbytes=1112, rate=1382.26, sttl=31, dttl=29,
                   sload=431327.66, smean=73, dmean=89, ct_srv_src=4, ct_state_ttl=0, ct_dst_ltm=3,
                   ct_src_dport_ltm=1, ct_dst_sport_ltm=1, synack=0.0005, tcprtt=0.0006,
                   proto="tcp", service="-", state="FIN")
ATTACK_FLOW = dict(dur=0.0, spkts=2, dpkts=0, sbytes=114, dbytes=0, rate=125000.0, sttl=254, dttl=0,
                   sload=57000000.0, smean=57, dmean=0, ct_srv_src=26, ct_state_ttl=2, ct_dst_ltm=17,
                   ct_src_dport_ltm=16, ct_dst_sport_ltm=16, proto="udp", service="dns", state="INT")


# ── fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def service():
    svc = get_ml_service()
    assert svc.models_loaded == 3, svc.load_errors
    return svc


@pytest.fixture(scope="module")
def client(service):
    assert "contexta.db" not in ASYNC_URL and "contexta.db" not in SYNC_URL
    engine = create_engine(SYNC_URL)
    database.Base.metadata.create_all(engine)
    engine.dispose()
    mp = pytest.MonkeyPatch()
    async_engine = create_async_engine(ASYNC_URL, poolclass=NullPool)
    mp.setattr(database, "async_engine", async_engine)
    mp.setattr(database, "AsyncSessionLocal", async_sessionmaker(
        async_engine, class_=AsyncSession, expire_on_commit=False, autoflush=False))
    try:
        yield TestClient(main_module.app)
    finally:
        mp.undo()


@pytest.fixture(scope="module")
def headers(client):
    return auth_headers_for(create_user("analyst"))


# ── 1. artifacts load ───────────────────────────────────────────────────────

def test_service_loads_all_three_artifacts_and_metadata(service):
    assert service.models_loaded == 3
    assert set(service.artifacts) == set(MODEL_KEYS)
    assert service.load_errors == {}
    assert service.metadata == METADATA
    assert service.is_healthy
    assert service.artifacts["intrusion_xgb"]["features"] == FLOW_NUM_COLS + FLOW_CAT_COLS
    assert len(service.artifacts["intrusion_xgb"]["features"]) == 29
    assert service.artifacts["vuln_exploit_gb"]["num_features"] == ["epss", "epss_percentile", "cvss_score"]
    assert list(service.artifacts["intrusion_xgb"]["label_encoder"].classes_) == METADATA["models"]["intrusion_xgb"]["classes"]


def test_missing_artifacts_degrade_without_fake_metrics(tmp_path):
    svc = MLInferenceService(artifact_dir=tmp_path)
    health = svc.get_health_telemetry()
    assert health["status"] == "DEGRADED"
    assert health["models_loaded"] == 0
    assert health["model_version"] is None and health["trained_at"] is None
    for model in health["models"]:
        assert model["loaded"] is False and "load_error" in model
        # no metric of any kind is invented
        assert not any(k in model for k in ("accuracy", "f1_weighted", "roc_auc", "roc_auc_ovr", "pr_auc"))
    with pytest.raises(ModelUnavailableError):
        svc.predict_network_flow(BENIGN_FLOW)
    with pytest.raises(ModelUnavailableError):
        svc.predict_vulnerability_exploit({"epss": 0.5})


def test_metadata_only_is_degraded_and_reports_recorded_metrics(tmp_path):
    shutil.copy(DEFAULT_ARTIFACT_DIR / "model_metadata.json", tmp_path / "model_metadata.json")
    health = MLInferenceService(artifact_dir=tmp_path).get_health_telemetry()
    assert health["status"] == "DEGRADED" and health["models_loaded"] == 0
    xgb = next(m for m in health["models"] if m["key"] == "intrusion_xgb")
    assert xgb["loaded"] is False and xgb["accuracy"] == METADATA["models"]["intrusion_xgb"]["accuracy"]


def test_unavailable_model_returns_503(client, headers, tmp_path, monkeypatch):
    monkeypatch.setattr(ml_module, "_service", MLInferenceService(artifact_dir=tmp_path))
    assert client.post("/api/ml/predict", headers=headers, json=BENIGN_FLOW).status_code == 503
    assert client.post("/api/ml/predict-vulnerability", headers=headers, json={"epss": 0.1}).status_code == 503
    assert client.get("/api/ml/health").json()["status"] == "DEGRADED"


# ── 2. POST /api/ml/predict ─────────────────────────────────────────────────

def test_predict_endpoints_require_authentication(client):
    assert client.post("/api/ml/predict", json=BENIGN_FLOW).status_code == 401
    assert client.post("/api/ml/predict-vulnerability", json={"epss": 0.1}).status_code == 401
    assert client.get("/api/ml/health").status_code == 200  # health stays public


def _check_flow_result(body):
    classes = set(METADATA["models"]["intrusion_xgb"]["classes"])
    assert body["predicted_class"] in classes
    assert 0.0 <= body["confidence"] <= 1.0
    assert 0.0 <= body["anomaly_score"] <= 1.0
    assert isinstance(body["is_anomaly"], bool) and isinstance(body["is_attack"], bool)
    probs = body["class_probabilities"]
    assert set(probs) == classes
    assert math.isclose(sum(probs.values()), 1.0, abs_tol=1e-3)
    assert body["confidence"] == pytest.approx(probs[body["predicted_class"]], abs=1e-6)
    assert body["is_attack"] == (body["predicted_class"] != "Normal")


def test_predict_flow_separates_benign_from_attack(client, headers):
    benign = client.post("/api/ml/predict", headers=headers, json=BENIGN_FLOW)
    attack = client.post("/api/ml/predict", headers=headers, json=ATTACK_FLOW)
    assert benign.status_code == 200, benign.text
    assert attack.status_code == 200, attack.text
    b, a = benign.json(), attack.json()
    _check_flow_result(b)
    _check_flow_result(a)

    assert b["predicted_class"] == "Normal" and b["is_attack"] is False
    assert a["is_attack"] is True
    assert a["class_probabilities"]["Normal"] < 0.05 < 0.5 < b["class_probabilities"]["Normal"]
    assert a["anomaly_score"] - b["anomaly_score"] > 0.5
    assert a["is_anomaly"] is True and b["is_anomaly"] is False
    assert b["defaulted_features"] and "dload" in b["defaulted_features"]


def test_predict_flow_is_deterministic_and_accepts_wrapper(client, headers):
    first = client.post("/api/ml/predict", headers=headers, json=ATTACK_FLOW).json()
    wrapped = client.post("/api/ml/predict", headers=headers, json={"features": ATTACK_FLOW}).json()
    for key in ("predicted_class", "confidence", "class_probabilities", "anomaly_score", "is_anomaly"):
        assert first[key] == wrapped[key]


def test_aliases_map_to_unsw_columns(service):
    frame, defaulted, ignored = service._flow_frame(
        {"flow_duration": 1.5, "flow_pkts_s": 900, "syn_flag_cnt": 3, "protocol": "tcp", "made_up": 1},
        service.artifacts["intrusion_xgb"]["features"],
    )
    row = frame.iloc[0]
    assert (row["dur"], row["rate"], row["ct_state_ttl"], row["proto"]) == (1.5, 900.0, 3.0, "tcp")
    assert row["service"] == "unknown" and row["sbytes"] == 0.0
    assert {"dur", "rate", "ct_state_ttl", "proto"}.isdisjoint(defaulted)
    assert ignored == ["made_up"]
    # canonical name wins over alias
    frame, _, _ = service._flow_frame({"dur": 2.0, "flow_duration": 9.0}, FLOW_NUM_COLS + FLOW_CAT_COLS)
    assert frame.iloc[0]["dur"] == 2.0


def test_predict_flow_rejects_malformed_features(client, headers):
    assert client.post("/api/ml/predict", headers=headers, json={"dur": "abc"}).status_code == 422
    assert client.post("/api/ml/predict", headers=headers, json={"rate": "NaN"}).status_code == 422


# ── 3. POST /api/ml/predict-vulnerability ───────────────────────────────────

def test_predict_vulnerability_is_bounded_and_ordered(client, headers):
    high = client.post("/api/ml/predict-vulnerability", headers=headers,
                       json={"epss": 0.97, "epss_percentile": 0.999, "cvss_score": 9.8})
    low = client.post("/api/ml/predict-vulnerability", headers=headers,
                      json={"epss": 0.0, "epss_percentile": 0.0, "cvss_score": 2.0})
    assert high.status_code == 200 and low.status_code == 200
    h, l = high.json(), low.json()
    for r in (h, l):
        assert 0.0 <= r["exploit_probability"] <= 1.0
        assert isinstance(r["predicted_kev"], bool)
        assert r["risk_tier"] in {"critical", "high", "medium", "low"}
        assert r["predicted_kev"] == (r["exploit_probability"] >= 0.5)
    assert h["exploit_probability"] > l["exploit_probability"]
    assert h["predicted_kev"] is True and l["predicted_kev"] is False
    assert (h["risk_tier"], l["risk_tier"]) == ("critical", "low")

    aliased = client.post("/api/ml/predict-vulnerability", headers=headers,
                          json={"epss_score": 0.97, "percentile": 0.999, "cvss": 9.8}).json()
    assert aliased["exploit_probability"] == h["exploit_probability"]


def test_predict_vulnerability_validates_ranges(client, headers):
    for bad in ({"cvss_score": 11}, {"epss": 1.5}, {"epss_percentile": -0.1}, {"epss": "high"}):
        assert client.post("/api/ml/predict-vulnerability", headers=headers, json=bad).status_code == 422, bad
    defaulted = client.post("/api/ml/predict-vulnerability", headers=headers, json={}).json()
    assert defaulted["defaulted_features"] == ["epss", "epss_percentile", "cvss_score"]


# ── 4. GET /api/ml/health reports exactly the recorded metrics ─────────────

def test_health_matches_model_metadata_exactly(client, headers):
    before = client.get("/api/ml/health").json()
    client.post("/api/ml/predict", headers=headers, json=BENIGN_FLOW)
    client.post("/api/ml/predict-vulnerability", headers=headers, json={"epss": 0.2})
    health = client.get("/api/ml/health").json()

    assert health["status"] == "HEALTHY"
    assert health["models_loaded"] == 3 and health["models_expected"] == 3
    assert health["model_version"] == METADATA["version"]
    assert health["trained_at"] == METADATA["trained_at"]
    assert health["load_errors"] is None
    assert health["predictions_served"] == before["predictions_served"] + 2
    assert health["drift_monitoring"] == "not implemented"

    assert [m["key"] for m in health["models"]] == MODEL_KEYS
    for model in health["models"]:
        recorded = METADATA["models"][model["key"]]
        assert model["loaded"] is True
        assert {k: model[k] for k in recorded} == recorded  # every recorded field, verbatim
        assert set(model) - set(recorded) <= {"key", "loaded"}  # and nothing invented

    # The old hardcoded payload is gone.
    for fake in ("modelVersion", "f1Score", "auc", "drift", "series", "accuracy"):
        assert fake not in health
