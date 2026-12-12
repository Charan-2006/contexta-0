"""
Contexta Backend - ML Inference Routes (mounted at /api/ml)

- GET  /health                 real artifact status + held-out metrics from model_metadata.json
- POST /predict                network-flow classification (XGBoost) + anomaly score (Isolation Forest)
- POST /predict-vulnerability  CVE exploitability (Gradient Boosting on EPSS/CVSS)

Inference is CPU-bound, so it runs in the threadpool instead of the event loop.
"""

from typing import Any, Dict

from fastapi import APIRouter, Body, Depends, HTTPException, status
from starlette.concurrency import run_in_threadpool
import structlog

from app.auth.jwt import get_current_active_user, TokenData
from app.services.ml_service import (
    FeatureValidationError,
    ModelUnavailableError,
    get_ml_service,
)

logger = structlog.get_logger()
router = APIRouter()


def _features(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Accept either a flat feature dict or {"features": {...}}."""
    if isinstance(payload, dict) and isinstance(payload.get("features"), dict):
        return payload["features"]
    return payload or {}


async def _run(fn, payload: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return await run_in_threadpool(fn, _features(payload))
    except FeatureValidationError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))
    except ModelUnavailableError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))


@router.get("/health")
async def get_ml_health() -> Dict[str, Any]:
    """Which trained models are loaded and their recorded held-out test metrics."""
    return get_ml_service().get_health_telemetry()


@router.post("/predict")
async def predict_network_flow(
    payload: Dict[str, Any] = Body(default={}),
    current_user: TokenData = Depends(get_current_active_user),
) -> Dict[str, Any]:
    """
    Classify a network flow. Features use UNSW-NB15 names (``dur``, ``spkts``,
    ``dpkts``, ``sbytes``, ``dbytes``, ``rate``, ``proto``, ``service``,
    ``state``, ...); aliases ``flow_duration``, ``flow_pkts_s``, ``syn_flag_cnt``
    and a few others are mapped. Returns ``predicted_class``, ``is_attack``,
    ``confidence``, ``class_probabilities``, ``anomaly_score``, ``is_anomaly``.
    """
    result = await _run(get_ml_service().predict_network_flow, payload)
    logger.info("ML flow prediction", user_id=current_user.user_id,
                predicted_class=result["predicted_class"], is_anomaly=result.get("is_anomaly"))
    return result


@router.post("/predict-vulnerability")
async def predict_vulnerability(
    payload: Dict[str, Any] = Body(default={}),
    current_user: TokenData = Depends(get_current_active_user),
) -> Dict[str, Any]:
    """
    Score CVE exploitability from ``epss`` (0-1), ``epss_percentile`` (0-1) and
    ``cvss_score`` (0-10). Returns ``exploit_probability``, ``predicted_kev``,
    ``risk_tier``.
    """
    result = await _run(get_ml_service().predict_vulnerability_exploit, payload)
    logger.info("ML vulnerability prediction", user_id=current_user.user_id,
                exploit_probability=result["exploit_probability"], risk_tier=result["risk_tier"])
    return result
