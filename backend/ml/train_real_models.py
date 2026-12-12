import json
from datetime import datetime, timezone
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from huggingface_hub import hf_hub_download
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, IsolationForest
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import LabelEncoder, OneHotEncoder, StandardScaler
from xgboost import XGBClassifier

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
ARTIFACT_DIR = BASE_DIR / "artifacts"
DATA_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

FLOW_NUM_COLS = [
    "dur", "spkts", "dpkts", "sbytes", "dbytes", "rate", "sttl", "dttl",
    "sload", "dload", "sloss", "dloss", "sinpkt", "dinpkt", "sjit", "djit",
    "tcprtt", "synack", "ackdat", "smean", "dmean", "ct_srv_src",
    "ct_state_ttl", "ct_dst_ltm", "ct_src_dport_ltm", "ct_dst_sport_ltm",
]
FLOW_CAT_COLS = ["proto", "service", "state"]


def download_datasets() -> tuple[Path, Path, Path]:
    train_csv = Path(
        hf_hub_download(
            repo_id="Mouwiya/UNSW-NB15",
            filename="UNSW_NB15_training-set.csv",
            repo_type="dataset",
            local_dir=str(DATA_DIR),
        )
    )
    kev_csv = Path(
        hf_hub_download(
            repo_id="CyberMax-tools/kevscope-cve-kev-epss-daily",
            filename="data/kev.csv",
            repo_type="dataset",
            local_dir=str(DATA_DIR),
        )
    )
    recent_csv = Path(
        hf_hub_download(
            repo_id="CyberMax-tools/kevscope-cve-kev-epss-daily",
            filename="data/recent.csv",
            repo_type="dataset",
            local_dir=str(DATA_DIR),
        )
    )
    return train_csv, kev_csv, recent_csv


def build_flow_preprocessor() -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), FLOW_NUM_COLS),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), FLOW_CAT_COLS),
        ]
    )


def _clean_unsw_df(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    for col in FLOW_NUM_COLS:
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)
    for col in FLOW_CAT_COLS:
        df[col] = df[col].fillna("unknown").astype(str)
    df["attack_cat"] = df["attack_cat"].fillna("Normal").astype(str).str.strip()
    df["label"] = pd.to_numeric(df["label"], errors="coerce").fillna(0).astype(int)
    return df


def train_network_models(train_csv: Path) -> dict:
    raw_train = _clean_unsw_df(pd.read_csv(train_csv))
    train_df, test_df = train_test_split(
        raw_train, test_size=0.2, stratify=raw_train["attack_cat"], random_state=42
    )

    X_train = train_df[FLOW_NUM_COLS + FLOW_CAT_COLS]
    X_test = test_df[FLOW_NUM_COLS + FLOW_CAT_COLS]

    # --- Model 1: XGBoost Multi-Class Network Intrusion Classifier ---
    le = LabelEncoder()
    y_train = le.fit_transform(train_df["attack_cat"])
    y_test = le.transform(test_df["attack_cat"])

    xgb_pipe = Pipeline(
        steps=[
            ("prep", build_flow_preprocessor()),
            (
                "clf",
                XGBClassifier(
                    n_estimators=160,
                    max_depth=6,
                    learning_rate=0.12,
                    subsample=0.85,
                    colsample_bytree=0.85,
                    eval_metric="mlogloss",
                    n_jobs=-1,
                    random_state=42,
                ),
            ),
        ]
    )
    xgb_pipe.fit(X_train, y_train)
    y_pred = xgb_pipe.predict(X_test)
    y_proba = xgb_pipe.predict_proba(X_test)

    normal_idx = int(np.where(le.classes_ == "Normal")[0][0])
    binary_true = (y_test != normal_idx).astype(int)
    binary_pred = (y_pred != normal_idx).astype(int)
    tn, fp, fn, tp = confusion_matrix(binary_true, binary_pred).ravel()
    fpr = float(fp / (fp + tn)) if (fp + tn) > 0 else 0.0

    joblib.dump(
        {"pipeline": xgb_pipe, "label_encoder": le, "features": FLOW_NUM_COLS + FLOW_CAT_COLS},
        ARTIFACT_DIR / "intrusion_xgb.joblib",
    )

    xgb_metrics = {
        "name": "XGBoost Network Intrusion Classifier",
        "artifact": "intrusion_xgb.joblib",
        "dataset": "UNSW-NB15 (Stratified 80/20 Split)",
        "train_rows": int(len(train_df)),
        "test_rows": int(len(test_df)),
        "classes": le.classes_.tolist(),
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "f1_weighted": round(float(f1_score(y_test, y_pred, average="weighted")), 4),
        "precision_weighted": round(float(precision_score(y_test, y_pred, average="weighted", zero_division=0)), 4),
        "recall_weighted": round(float(recall_score(y_test, y_pred, average="weighted", zero_division=0)), 4),
        "roc_auc_ovr": round(float(roc_auc_score(y_test, y_proba, multi_class="ovr")), 4),
        "false_positive_rate": round(fpr, 4),
    }

    # --- Model 2: Isolation Forest Unsupervised Network Anomaly Detector ---
    normal_train = X_train[train_df["label"] == 0]
    iforest_pipe = Pipeline(
        steps=[
            ("prep", build_flow_preprocessor()),
            (
                "iso",
                IsolationForest(
                    n_estimators=150,
                    contamination=0.08,
                    max_samples=min(20000, len(normal_train)),
                    n_jobs=-1,
                    random_state=42,
                ),
            ),
        ]
    )
    iforest_pipe.fit(normal_train)
    raw_scores = -iforest_pipe.decision_function(X_test)
    s_min, s_max = float(np.percentile(raw_scores, 1)), float(np.percentile(raw_scores, 99))
    norm_scores = np.clip((raw_scores - s_min) / max(s_max - s_min, 1e-6), 0.0, 1.0)
    iso_pred = (iforest_pipe.predict(X_test) == -1).astype(int)
    y_bin_test = test_df["label"].astype(int).values
    tn_i, fp_i, fn_i, tp_i = confusion_matrix(y_bin_test, iso_pred).ravel()

    joblib.dump(
        {"pipeline": iforest_pipe, "score_min": s_min, "score_max": s_max, "features": FLOW_NUM_COLS + FLOW_CAT_COLS},
        ARTIFACT_DIR / "anomaly_iforest.joblib",
    )

    iso_metrics = {
        "name": "Isolation Forest Network Anomaly Detector",
        "artifact": "anomaly_iforest.joblib",
        "dataset": "UNSW-NB15 (Trained on Normal Flows Only)",
        "train_rows": int(len(normal_train)),
        "test_rows": int(len(test_df)),
        "roc_auc": round(float(roc_auc_score(y_bin_test, norm_scores)), 4),
        "pr_auc": round(float(average_precision_score(y_bin_test, norm_scores)), 4),
        "f1_binary": round(float(f1_score(y_bin_test, iso_pred)), 4),
        "precision_binary": round(float(precision_score(y_bin_test, iso_pred, zero_division=0)), 4),
        "recall_binary": round(float(recall_score(y_bin_test, iso_pred, zero_division=0)), 4),
        "false_positive_rate": round(float(fp_i / (fp_i + tn_i)), 4),
    }
    return {"intrusion_xgb": xgb_metrics, "anomaly_iforest": iso_metrics}


def train_vuln_model(kev_csv: Path, recent_csv: Path) -> dict:
    kev_df = pd.read_csv(kev_csv)
    df = pd.read_csv(recent_csv)
    print(f"Loaded kev.csv: shape={kev_df.shape}, cols={kev_df.columns.tolist()}")
    print(f"Loaded recent.csv: shape={df.shape}, cols={df.columns.tolist()}")

    cve_col = next((c for c in df.columns if c.lower() in ("cve", "cve_id", "cveid")), None)
    target_col = next((c for c in ["in_kev", "is_kev", "kev"] if c in df.columns), None)

    if target_col is not None:
        y = df[target_col].fillna(False).astype(int).values
    elif cve_col is not None:
        kev_cve_col = next((c for c in kev_df.columns if c.lower() in ("cve", "cve_id", "cveid")), None)
        if not kev_cve_col:
            raise ValueError(f"Could not find CVE ID column in kev.csv: {kev_df.columns.tolist()}")
        kev_set = set(kev_df[kev_cve_col].dropna().astype(str).str.strip().str.upper())
        y = df[cve_col].astype(str).str.strip().str.upper().isin(kev_set).astype(int).values
    else:
        raise ValueError(f"Unable to derive KEV labels from recent.csv: {df.columns.tolist()}")

    candidate_num = [
        c for c in ["epss", "epss_score", "percentile", "epss_percentile", "cvss", "cvss_score", "base_score", "cvss_v3_score"]
        if c in df.columns
    ]
    candidate_cat = [
        c for c in ["severity", "base_severity", "cvss_v3_severity", "attack_vector", "attack_complexity"]
        if c in df.columns
    ]
    if not candidate_num:
        raise ValueError(f"No numeric EPSS/CVSS columns found in {df.columns.tolist()}")

    for c in candidate_num:
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0)
    for c in candidate_cat:
        df[c] = df[c].fillna("UNKNOWN").astype(str)

    X = df[candidate_num + candidate_cat]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)
    pos_idx = np.where(y_train == 1)[0]
    neg_idx = np.where(y_train == 0)[0]
    if len(neg_idx) > len(pos_idx) * 10 and len(pos_idx) > 0:
        rng = np.random.default_rng(42)
        sampled_neg = rng.choice(neg_idx, size=len(pos_idx) * 10, replace=False)
        keep = np.concatenate([pos_idx, sampled_neg])
        X_train, y_train = X_train.iloc[keep], y_train[keep]

    transformers = [("num", StandardScaler(), candidate_num)]
    if candidate_cat:
        transformers.append(("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), candidate_cat))

    gb_pipe = Pipeline(
        steps=[
            ("prep", ColumnTransformer(transformers=transformers)),
            ("clf", GradientBoostingClassifier(n_estimators=120, max_depth=4, learning_rate=0.08, random_state=42)),
        ]
    )
    gb_pipe.fit(X_train, y_train)
    y_proba = gb_pipe.predict_proba(X_test)[:, 1]
    y_pred = (y_proba >= 0.5).astype(int)

    joblib.dump(
        {"pipeline": gb_pipe, "num_features": candidate_num, "cat_features": candidate_cat},
        ARTIFACT_DIR / "vuln_exploit_gb.joblib",
    )

    return {
        "name": "Gradient Boosting Vulnerability Exploitability Predictor",
        "artifact": "vuln_exploit_gb.joblib",
        "dataset": "CISA KEV + FIRST EPSS Snapshot",
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "features": candidate_num + candidate_cat,
        "roc_auc": round(float(roc_auc_score(y_test, y_proba)), 4),
        "pr_auc": round(float(average_precision_score(y_test, y_proba)), 4),
        "f1_binary": round(float(f1_score(y_test, y_pred)), 4),
        "precision_binary": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall_binary": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
    }


def main() -> None:
    train_csv, kev_csv, recent_csv = download_datasets()
    models_meta = train_network_models(train_csv)
    models_meta["vuln_exploit_gb"] = train_vuln_model(kev_csv, recent_csv)

    metadata = {
        "version": "2.0.0",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "models": models_meta,
    }
    meta_path = ARTIFACT_DIR / "model_metadata.json"
    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(f"\nSaved 3 real ML artifacts and verified metrics to {ARTIFACT_DIR}")
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
