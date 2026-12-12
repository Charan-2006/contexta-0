"""
Contexta Backend - ML inference service (real trained models).

Loads the three artifacts produced by ``backend/ml/train_real_models.py`` from
``backend/ml/artifacts/``:

- ``intrusion_xgb.joblib``    {pipeline, label_encoder, features}   — UNSW-NB15 10-class XGBoost
- ``anomaly_iforest.joblib``  {pipeline, score_min, score_max, features} — Isolation Forest on normal flows
- ``vuln_exploit_gb.joblib``  {pipeline, num_features, cat_features} — Gradient Boosting on EPSS/CVSS -> KEV
- ``model_metadata.json``     held-out test metrics recorded at training time

Nothing here is synthetic: every score comes from ``predict``/``predict_proba``/
``decision_function`` of a loaded model, and health telemetry reports exactly
what ``model_metadata.json`` contains. A missing or unloadable artifact makes
the service ``DEGRADED`` (that model's predictions raise ``ModelUnavailableError``);
no metric is ever filled in.

The service is a process-wide singleton (``get_ml_service()``); models are
read-only after load, and the prediction counters are lock-protected.
"""

import json
import math
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import structlog

logger = structlog.get_logger()

DEFAULT_ARTIFACT_DIR = Path(__file__).resolve().parents[2] / "ml" / "artifacts"

MODEL_FILES = {
    "intrusion_xgb": "intrusion_xgb.joblib",
    "anomaly_iforest": "anomaly_iforest.joblib",
    "vuln_exploit_gb": "vuln_exploit_gb.joblib",
}
METADATA_FILE = "model_metadata.json"

# Same column lists as backend/ml/train_real_models.py (the artifact's own
# ``features`` list is authoritative; these are only used if it is absent).
FLOW_NUM_COLS = [
    "dur", "spkts", "dpkts", "sbytes", "dbytes", "rate", "sttl", "dttl",
    "sload", "dload", "sloss", "dloss", "sinpkt", "dinpkt", "sjit", "djit",
    "tcprtt", "synack", "ackdat", "smean", "dmean", "ct_srv_src",
    "ct_state_ttl", "ct_dst_ltm", "ct_src_dport_ltm", "ct_dst_sport_ltm",
]
FLOW_CAT_COLS = ["proto", "service", "state"]

# Common names -> UNSW-NB15 column. A canonical UNSW name in the request always
# wins over an alias. Note these are approximate mappings, not exact semantic
# equivalents (e.g. ``syn_flag_cnt`` -> ``ct_state_ttl``).
FLOW_ALIASES = {
    "flow_duration": "dur",
    "duration": "dur",
    "flow_pkts_s": "rate",
    "syn_flag_cnt": "ct_state_ttl",
    "src_pkts": "spkts",
    "dst_pkts": "dpkts",
    "src_bytes": "sbytes",
    "dst_bytes": "dbytes",
    "protocol": "proto",
}
VULN_ALIASES = {
    "epss_score": "epss",
    "percentile": "epss_percentile",
    "cvss": "cvss_score",
    "base_score": "cvss_score",
    "cvss_v3_score": "cvss_score",
}
VULN_BOUNDS = {"epss": (0.0, 1.0), "epss_percentile": (0.0, 1.0), "cvss_score": (0.0, 10.0)}

# Decision threshold used when the vuln model was evaluated (y_proba >= 0.5).
KEV_THRESHOLD = 0.5
RISK_TIERS = [(0.75, "critical"), (0.5, "high"), (0.25, "medium"), (0.0, "low")]


class MLServiceError(Exception):
    """Base error for ML inference."""


class ModelUnavailableError(MLServiceError):
    """The requested model artifact is not loaded."""


class FeatureValidationError(MLServiceError, ValueError):
    """Input features are malformed (non-numeric, non-finite, out of range)."""


def _to_float(name: str, value: Any, bounds: Optional[tuple] = None) -> float:
    if isinstance(value, bool):
        value = float(value)
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise FeatureValidationError(f"Feature '{name}' must be numeric, got {value!r}")
    if not math.isfinite(number):
        raise FeatureValidationError(f"Feature '{name}' must be finite, got {value!r}")
    if bounds and not (bounds[0] <= number <= bounds[1]):
        raise FeatureValidationError(f"Feature '{name}' must be within [{bounds[0]}, {bounds[1]}], got {number}")
    return number


def _resolve_aliases(features: Dict[str, Any], aliases: Dict[str, str]) -> Dict[str, Any]:
    """Canonical keys first; aliases only fill keys that are still missing."""
    resolved = {k: v for k, v in features.items() if k not in aliases}
    for alias, canonical in aliases.items():
        if alias in features and canonical not in resolved:
            resolved[canonical] = features[alias]
    return resolved


class MLInferenceService:
    """Real-model inference over the three trained artifacts."""

    def __init__(self, artifact_dir: Optional[Path] = None):
        self.artifact_dir = Path(
            artifact_dir or os.environ.get("CONTEXTA_ML_ARTIFACT_DIR") or DEFAULT_ARTIFACT_DIR
        )
        self.artifacts: Dict[str, Dict[str, Any]] = {}
        self.load_errors: Dict[str, str] = {}
        self.metadata: Optional[Dict[str, Any]] = None
        self.loaded_at: Optional[str] = None
        self._counter_lock = threading.Lock()
        self._predictions = {"network_flow": 0, "vulnerability": 0}
        self._load()

    # ── loading ─────────────────────────────────────────────────────────────

    def _load(self) -> None:
        try:
            import joblib  # imported lazily so the API can start without ML deps installed
        except ImportError as e:
            for key in MODEL_FILES:
                self.load_errors[key] = f"joblib unavailable: {e}"
            joblib = None

        if joblib is not None:
            for key, filename in MODEL_FILES.items():
                path = self.artifact_dir / filename
                if not path.is_file():
                    self.load_errors[key] = f"artifact not found: {filename}"
                    continue
                try:
                    artifact = joblib.load(path)
                    if not isinstance(artifact, dict) or "pipeline" not in artifact:
                        raise MLServiceError("artifact is not a {'pipeline': ...} bundle")
                    self.artifacts[key] = artifact
                except Exception as e:  # unpickling / version mismatch / corrupt file
                    self.load_errors[key] = f"failed to load {filename}: {str(e)[:200]}"

        meta_path = self.artifact_dir / METADATA_FILE
        try:
            self.metadata = json.loads(meta_path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            self.load_errors["metadata"] = f"{METADATA_FILE} not found"
        except Exception as e:
            self.load_errors["metadata"] = f"failed to read {METADATA_FILE}: {str(e)[:200]}"

        self.loaded_at = datetime.now(timezone.utc).isoformat()
        logger.info(
            "ML inference service loaded",
            models_loaded=len(self.artifacts),
            errors=self.load_errors or None,
        )

    def _require(self, key: str) -> Dict[str, Any]:
        artifact = self.artifacts.get(key)
        if artifact is None:
            raise ModelUnavailableError(
                f"Model '{key}' is not loaded ({self.load_errors.get(key, 'unknown reason')})"
            )
        return artifact

    def _count(self, kind: str) -> int:
        with self._counter_lock:
            self._predictions[kind] += 1
            return sum(self._predictions.values())

    @property
    def models_loaded(self) -> int:
        return len(self.artifacts)

    @property
    def is_healthy(self) -> bool:
        return self.models_loaded == len(MODEL_FILES) and self.metadata is not None

    # ── network flow: XGBoost intrusion + Isolation Forest anomaly ──────────

    def _flow_frame(self, features: Dict[str, Any], columns: List[str]):
        import pandas as pd

        resolved = _resolve_aliases(features or {}, FLOW_ALIASES)
        row: Dict[str, Any] = {}
        defaulted: List[str] = []
        for col in columns:
            if col in FLOW_CAT_COLS:
                value = resolved.get(col)
                if value is None or str(value).strip() == "":
                    row[col] = "unknown"
                    defaulted.append(col)
                else:
                    row[col] = str(value).strip()
            else:
                if resolved.get(col) is None:
                    row[col] = 0.0
                    defaulted.append(col)
                else:
                    row[col] = _to_float(col, resolved[col])
        ignored = sorted(set(resolved) - set(columns))
        return pd.DataFrame([row], columns=columns), defaulted, ignored

    def predict_network_flow(self, features: Dict[str, Any]) -> Dict[str, Any]:
        """
        Classify one network flow (UNSW-NB15 schema; common aliases accepted).

        Missing numeric features default to 0.0 and missing categorical ones to
        "unknown" (ignored by the one-hot encoder); both are listed in
        ``defaulted_features``. Unrecognised keys are listed in ``ignored_features``.
        """
        xgb = self._require("intrusion_xgb")
        columns = list(xgb.get("features") or FLOW_NUM_COLS + FLOW_CAT_COLS)
        frame, defaulted, ignored = self._flow_frame(features, columns)

        pipeline = xgb["pipeline"]
        encoder = xgb["label_encoder"]
        proba = pipeline.predict_proba(frame)[0]
        predicted_idx = int(pipeline.predict(frame)[0])
        predicted_class = str(encoder.inverse_transform([predicted_idx])[0])
        class_probabilities = {
            str(cls): round(float(p), 6)
            for cls, p in sorted(zip(encoder.classes_, proba), key=lambda x: -x[1])
        }

        result: Dict[str, Any] = {
            "predicted_class": predicted_class,
            "is_attack": predicted_class != "Normal",
            "confidence": round(float(max(0.0, min(1.0, proba[predicted_idx]))), 6),
            "class_probabilities": class_probabilities,
        }

        iforest = self.artifacts.get("anomaly_iforest")
        if iforest is not None:
            iso_cols = list(iforest.get("features") or columns)
            iso_frame = frame if iso_cols == columns else self._flow_frame(features, iso_cols)[0]
            iso_pipe = iforest["pipeline"]
            raw = float(-iso_pipe.decision_function(iso_frame)[0])
            s_min, s_max = float(iforest["score_min"]), float(iforest["score_max"])
            normalized = (raw - s_min) / max(s_max - s_min, 1e-6)
            result.update({
                "anomaly_score": round(max(0.0, min(1.0, normalized)), 6),
                "anomaly_raw_score": round(raw, 6),
                # The model's own fitted threshold (contamination=0.08), as evaluated at training time.
                "is_anomaly": bool(iso_pipe.predict(iso_frame)[0] == -1),
            })
        else:
            result.update({"anomaly_score": None, "anomaly_raw_score": None, "is_anomaly": None})

        result.update({
            "models": {
                "classifier": "intrusion_xgb",
                "anomaly_detector": "anomaly_iforest" if iforest is not None else None,
            },
            "model_version": (self.metadata or {}).get("version"),
            "defaulted_features": defaulted,
            "ignored_features": ignored,
            "predictions_served": self._count("network_flow"),
        })
        return result

    # ── vulnerability exploitability ────────────────────────────────────────

    def predict_vulnerability_exploit(self, cve_features: Dict[str, Any]) -> Dict[str, Any]:
        """
        Probability a CVE is (or will be) in CISA KEV, from EPSS + CVSS.

        The training set was down-sampled to 10 negatives per positive, so the
        probability reflects that prior and over-states the real-world base
        rate; rank CVEs by it rather than reading it as a calibrated chance.
        """
        import pandas as pd

        vuln = self._require("vuln_exploit_gb")
        num_features = list(vuln.get("num_features") or [])
        cat_features = list(vuln.get("cat_features") or [])
        resolved = _resolve_aliases(cve_features or {}, VULN_ALIASES)

        row: Dict[str, Any] = {}
        defaulted: List[str] = []
        for col in num_features:
            if resolved.get(col) is None:
                row[col] = 0.0
                defaulted.append(col)
            else:
                row[col] = _to_float(col, resolved[col], VULN_BOUNDS.get(col))
        for col in cat_features:
            value = resolved.get(col)
            row[col] = str(value).strip() if value not in (None, "") else "UNKNOWN"
            if value in (None, ""):
                defaulted.append(col)
        frame = pd.DataFrame([row], columns=num_features + cat_features)

        probability = float(vuln["pipeline"].predict_proba(frame)[0][1])
        probability = max(0.0, min(1.0, probability))
        tier = next(name for threshold, name in RISK_TIERS if probability >= threshold)

        return {
            "exploit_probability": round(probability, 6),
            "predicted_kev": probability >= KEV_THRESHOLD,
            "risk_tier": tier,
            "threshold": KEV_THRESHOLD,
            "model": "vuln_exploit_gb",
            "model_version": (self.metadata or {}).get("version"),
            "features": {k: row[k] for k in num_features + cat_features},
            "defaulted_features": defaulted,
            "ignored_features": sorted(set(resolved) - set(num_features) - set(cat_features)),
            "calibration_note": "Trained with 10:1 negative down-sampling; probabilities are relative, not calibrated KEV base rates.",
            "predictions_served": self._count("vulnerability"),
        }

    # ── telemetry ───────────────────────────────────────────────────────────

    def get_health_telemetry(self) -> Dict[str, Any]:
        """
        Real model status: which artifacts loaded, and the held-out test metrics
        recorded in ``model_metadata.json`` — copied verbatim, never computed or
        filled in here. There is no live drift/accuracy monitoring.
        """
        meta_models = (self.metadata or {}).get("models") or {}
        models = []
        for key in MODEL_FILES:
            entry = dict(meta_models.get(key) or {})
            entry["key"] = key
            entry["loaded"] = key in self.artifacts
            if key in self.load_errors:
                entry["load_error"] = self.load_errors[key]
            models.append(entry)

        with self._counter_lock:
            served = dict(self._predictions)

        return {
            "status": "HEALTHY" if self.is_healthy else "DEGRADED",
            "model_version": (self.metadata or {}).get("version"),
            "trained_at": (self.metadata or {}).get("trained_at"),
            "loaded_at": self.loaded_at,
            "models_loaded": self.models_loaded,
            "models_expected": len(MODEL_FILES),
            "predictions_served": sum(served.values()),
            "predictions_by_endpoint": served,
            "metrics_source": "held-out test split recorded at training time (model_metadata.json)",
            "drift_monitoring": "not implemented",
            "load_errors": self.load_errors or None,
            "models": models,
        }


_service: Optional[MLInferenceService] = None
_service_lock = threading.Lock()


def get_ml_service() -> MLInferenceService:
    """Process-wide cached service (artifacts are loaded once, on first use)."""
    global _service
    if _service is None:
        with _service_lock:
            if _service is None:
                _service = MLInferenceService()
    return _service


def reset_ml_service() -> None:
    """Drop the cached service (tests / after retraining)."""
    global _service
    with _service_lock:
        _service = None
