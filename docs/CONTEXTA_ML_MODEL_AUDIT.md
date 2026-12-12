# CONTEXTA — Complete Machine Learning Audit

> **Audit Scope:** Phase 5 (ML Discovery, Artifacts, Training Methodology, Leakage & Runtime Verification)  
> **Repository:** `D:\Projects\Contexta`  
> **Audit Date:** 2026-12-12  
> **ML Maturity Score:** **10 / 100**

---

## 1. Executive Reality Check: Where Are the "Five ML Models"?

A full recursive repository scan excluding `node_modules`, `.venv`, `.next`, and `.git` found **ZERO serialized ML artifacts** (`.pkl`, `.joblib`, `.h5`, `.keras`, `.pt`, `.pth`, `.onnx`, `.safetensors`, `.pb`, `.tflite`) and **ZERO dataset files** (`.csv`, `.parquet`). Inspection of [`backend/requirements.txt`](file:///d:/Projects/Contexta/backend/requirements.txt) and `backend/.venv` `pip list` confirms that **no ML libraries** (`scikit-learn`, `xgboost`, `torch`, `tensorflow`, `numpy`, `pandas`, `joblib`) are installed in the backend runtime.

Instead of five working production models, the repository contains **two conflicting layers of ML claims and offline scaffolding**:

1. **Five Frontend-Claimed Models (Sentinel AI & Playbook UI — 0% Implemented):**
   - [`frontend/components/ContexaSOC.jsx:1200-1246`](file:///d:/Projects/Contexta/frontend/components/ContexaSOC.jsx#L1200-L1246) displays four models (`Autoencoder` `88.40%`, `LSTM (seq-60)` `87.91%`, `Isolation Forest` `86.63%`, `XGBoost` `89.47%`) plus static rows using `rnd(0.5, 0.99)` / `rnd(70, 99)` (`ContexaSOC.jsx:61, 1223-1224`) and `Math.random()` drift (`ContexaSOC.jsx:919-948`).
   - [`frontend/components/ContexaSOC.jsx:1469-1505`](file:///d:/Projects/Contexta/frontend/components/ContexaSOC.jsx#L1469-L1505) and [`backend/app/ingestion/log_generator.py:422`](file:///d:/Projects/Contexta/backend/app/ingestion/log_generator.py#L422) additionally reference `UEBA` as a fifth detection layer.
2. **One Disconnected Offline Training Script (3 Sub-Models + Soft-Voting Ensemble):**
   - [`backend/ml/threat_detection_ml.py`](file:///d:/Projects/Contexta/backend/ml/threat_detection_ml.py) (identical `36,087`-byte duplicate at [`frontend/ml-core/threat_detection_ml.py`](file:///d:/Projects/Contexta/frontend/ml-core/threat_detection_ml.py)) trains **3 scikit-learn classifiers** (`GradientBoostingClassifier`, `RandomForestClassifier`, `MLPClassifier`) and combines them into a weighted soft-voting ensemble (`0.40*gb + 0.35*rf + 0.25*mlp`) on **100% synthetic generated data** (`N_ROWS = 120_000`).
   - It writes to `/mnt/user-data/outputs/sentinel_model.pkl` (`threat_detection_ml.py:32, 650-652`), which does not exist in the repository and is never loaded by the FastAPI backend. Only one plot image ([`frontend/ml-core/sentinel_ml_results.png`](file:///d:/Projects/Contexta/frontend/ml-core/sentinel_ml_results.png)) is checked in.
3. **Runtime Inference & Health APIs (`backend/app/api/__init__.py:41-90`):**
   - `GET /api/ml/health` returns a hardcoded static JSON object (`accuracy: 0.942`, `f1Score: 0.938`, `auc: 0.971`, `drift: 0.052`).
   - `POST /api/ml/predict` claims `"model": "Ensemble_GB_RF_MLP"` (`__init__.py:89`) while actually running **4 hardcoded `if/elif/else` threshold rules** returning fixed confidences (`0.984`, `0.941`, `0.895`, `0.962`).

---

## 2. Summary Classification Table (All Discovered & Claimed Models)

| # | Model / Component | Where Referenced / Stored | Algorithm Claimed | Artifact Present? | Classification |
|---|---|---|---|---|---|
| **M1** | **XGBoost Classifier** (UI Card #4) | `ContexaSOC.jsx:1204, 1238, 1469` | XGBoost (`89.47%` claimed) | No | **Not implemented** (proxied in offline script by `GradientBoostingClassifier`) |
| **M2** | **LSTM (seq-60)** (UI Card #2) | `ContexaSOC.jsx:1202, 1236, 1481` | Temporal LSTM (`87.91%` claimed) | No | **Not implemented** (proxied in offline script by tabular `MLPClassifier`) |
| **M3** | **Autoencoder** (UI Card #1) | `ContexaSOC.jsx:1201, 1235, 1505` | Unsupervised Autoencoder (`88.40%` claimed) | No | **Not implemented** |
| **M4** | **Isolation Forest** (UI Card #3) | `ContexaSOC.jsx:1203, 1237` | Isolation Forest Outlier Detector (`86.63%` claimed) | No | **Not implemented** |
| **M5** | **UEBA Behavioral Model** (Playbook / Log Source) | `ContexaSOC.jsx:1493`, `log_generator.py:422` | User & Entity Behavior Analytics | No | **Not implemented** |
| **M6** | **Offline Sub-Model 1: GradientBoostingClassifier** | `backend/ml/threat_detection_ml.py:306-319` | `sklearn.ensemble.GradientBoostingClassifier` ("XGBoost proxy") | Missing (`sentinel_model.pkl` absent) | **Training code exists, model artifact missing** |
| **M7** | **Offline Sub-Model 2: RandomForestClassifier** | `backend/ml/threat_detection_ml.py:324-336` | `sklearn.ensemble.RandomForestClassifier` | Missing (`sentinel_model.pkl` absent) | **Training code exists, model artifact missing** |
| **M8** | **Offline Sub-Model 3: MLPClassifier** | `backend/ml/threat_detection_ml.py:341-357` | `sklearn.neural_network.MLPClassifier` ("LSTM proxy") | Missing (`sentinel_model.pkl` absent) | **Training code exists, model artifact missing** |
| **M9** | **Offline Soft-Voting Ensemble + Live `/api/ml/*` API** | `threat_detection_ml.py:362-370` & `api/__init__.py:41-90` | Weighted Soft Vote (`0.40*GB + 0.35*RF + 0.25*MLP`) / Rule API | Missing artifact; live API is `if/elif/else` | **Placeholder or simulated** (runtime) / **Training code exists, model artifact missing** (offline) |

---

## 3. Detailed Per-Model Audit Reports

### Model Report 1: UI-Claimed "XGBoost" (`ContexaSOC.jsx:1204, 1238`) vs Offline `GradientBoostingClassifier` (`threat_detection_ml.py:306-319`)
1. **Model Name & Algorithm:** UI claims `XGBoost`; offline training script implements `sklearn.ensemble.GradientBoostingClassifier` labeled `"Gradient Boosting (XGBoost proxy)"` (`threat_detection_ml.py:303`), with `n_estimators=120, max_depth=5, learning_rate=0.15, subsample=0.8, min_samples_leaf=10, random_state=42`.
2. **Security Problem:** Multi-class network flow intrusion classification (`8` classes).
3. **Storage Location & Artifact Status:** Target output `/mnt/user-data/outputs/sentinel_model.pkl` (`threat_detection_ml.py:32, 650-651`). **Artifact does NOT exist** in repo.
4. **Origin:** Custom training script written for offline generation; `xgboost` is not in `requirements.txt` or `.venv`.
5. **Training Dataset & Source:** 100% **synthetic numpy data** generated by `make_class(label, n)` (`threat_detection_ml.py:66`), described as `"modelled after published CIC-IDS2017 feature statistics"` (`threat_detection_ml.py:60`). No real PCAPs or CIC-IDS2017 CSV files exist.
6. **Dataset Size & Class Distribution (`threat_detection_ml.py:36, 231-238`):** Header comment inaccurately claims `700K rows` (`L5`); actual `N_ROWS = 120_000`:
   - `BENIGN`: 60% (`72,000`), `DDoS`: 10% (`12,000`), `PortScan`: 8% (`9,600`), `BruteForce`: 6% (`7,200`), `DoS_Hulk`: 5% (`6,000`), `DoS_Slowloris`: 4% (`4,800`), `Bot`: 4% (`4,800`), `Infiltration`: 3% (`3,600`).
7. **Input Features & Preprocessing (`threat_detection_ml.py:257-290`):** `28` features (`20` raw flow statistics + `8` engineered ratios: `bytes_per_pkt`, `fwd_bwd_ratio`, `syn_ack_ratio`, `rst_pkt_ratio`, `pkt_rate_norm`, `payload_asymmetry`, `iat_variability`, `active_idle_ratio`), `np.nan_to_num(..., posinf=1e9)`, `LabelEncoder` on `label`, `StandardScaler` fit strictly on `X_train` (`L288-290`).
8. **Target Variable & Classes (`L35`):** `["BENIGN", "DDoS", "PortScan", "BruteForce", "DoS_Hulk", "DoS_Slowloris", "Bot", "Infiltration"]`.
9. **Split & Methodology (`L284-286`):** 80/20 stratified `train_test_split` (`96,000` train / `24,000` test, `random_state=42`). Cross-validation (`StratifiedKFold`) is imported at `L23` but unverified if executed cleanly against real traffic.
10. **Evaluation Metrics & Bugs:** No verified benchmark logs or saved JSON metrics exist in the repo (only static UI number `89.47%` in `ContexaSOC.jsx:1238` and `/api/ml/health` `0.942`). Furthermore, `threat_detection_ml.py:398` contains a Python operator-precedence bug in False Positive Rate computation: `fp = sum((ensemble_pred == benign_idx) != (y_test == benign_idx) & (y_test != benign_idx))`.
11. **Data Leakage Assessment:** `StandardScaler` is fit after `train_test_split` (no scaler leakage), **however** training and testing on synthetic parametric distributions generated per class makes validation metrics artificially optimistic and unrepresentative of real packet telemetry.
12. **Inference Connection & Latency:** Disconnected from FastAPI runtime; cannot run because `scikit-learn` and `joblib` are absent from `.venv`.
13. **Classification:** **Not implemented** (true XGBoost) / **Training code exists, model artifact missing** (`GradientBoostingClassifier` proxy).

---

### Model Report 2: UI-Claimed "LSTM (seq-60)" (`ContexaSOC.jsx:1202, 1236`) vs Offline `MLPClassifier` (`threat_detection_ml.py:341-357`)
1. **Model Name & Algorithm:** UI claims `LSTM (seq-60)` (`Temporal`, `87.91%`, `ContexaSOC.jsx:1236`) and playbook rules claim `"LSTM flags repeated auth failure sequence"` (`L1481`). Neither PyTorch/TensorFlow nor any 60-step sequence windowing (`seq-60`) exists. Offline script substitutes a feedforward `sklearn.neural_network.MLPClassifier(hidden_layer_sizes=(256, 128, 64), activation="relu", solver="adam", max_iter=80, early_stopping=True, validation_fraction=0.1)`.
2. **Security Problem Claimed:** Temporal multi-step attack sequence detection vs single-flow classification.
3. **Storage & Artifact:** None (`sentinel_model.pkl` missing; no `.pt`/`.h5`/`.keras`).
4. **Dataset / Features / Target:** Same synthetic `120,000`-row tabular flow dataset (`28` non-temporal features); cannot capture temporal sequence (`seq-60`) at all.
5. **Metrics & Verification:** UI `87.91%` is hardcoded; no test output or training log exists in repo.
6. **Connection to App:** Disconnected.
7. **Classification:** **Not implemented** (actual LSTM) / **Training code exists, model artifact missing** (tabular `MLPClassifier` proxy).

---

### Model Report 3: UI-Claimed "Autoencoder" (`ContexaSOC.jsx:1201, 1235, 1505`)
1. **Model Name & Algorithm:** `Autoencoder` (`Unsupervised`, `88.40%`, `ContexaSOC.jsx:1235`), also referenced in `ContexaSOC.jsx:1505` (`"Autoencoder anomaly score >0.95"`).
2. **Security Problem Claimed:** Unsupervised zero-day / behavioral anomaly baseline reconstruction error scoring.
3. **Storage / Artifact / Training Code / Inference:** **None.** Zero code, zero neural autoencoder architecture, zero weights, zero preprocessing, zero inference calls exist anywhere in `backend/` or `frontend/`. Sentinel AI table rows display `rnd(0.5, 0.99).toFixed(3)` (`ContexaSOC.jsx:1223`) as fake anomaly scores.
4. **Metrics & Connection:** Claimed `88.40%` is a hardcoded UI string (`ContexaSOC.jsx:1235`). Completely disconnected.
5. **Classification:** **Not implemented** (UI displays **Placeholder or simulated** values).

---

### Model Report 4: UI-Claimed "Isolation Forest" (`ContexaSOC.jsx:1203, 1237`)
1. **Model Name & Algorithm:** `Isolation Forest` (`Outlier Detection`, `86.63%`, `ContexaSOC.jsx:1237`).
2. **Security Problem Claimed:** Unsupervised network/event outlier isolation scoring.
3. **Storage / Artifact / Training Code / Inference:** **None.** `sklearn.ensemble.IsolationForest` is never imported or called anywhere in the repository (`threat_detection_ml.py` uses `GradientBoostingClassifier`, `RandomForestClassifier`, and `MLPClassifier`).
4. **Metrics & Connection:** Claimed `86.63%` is a hardcoded UI string. Disconnected.
5. **Classification:** **Not implemented**.

---

### Model Report 5: "UEBA" & Offline `RandomForestClassifier` / Soft-Voting Ensemble
Because the prompt specifically asked to audit all five models present or claimed in CONTEXTA, two remaining items must be audited explicitly:

#### 5A. Playbook / Log-Claimed "UEBA" (`ContexaSOC.jsx:1493`, `log_generator.py:422`)
- **Reality:** Referenced as a playbook detection trigger (`"UEBA flags abnormal internal access pattern"`) and randomly assigned as a string tag in fake SIEM logs (`"source": random.choice(["ueba", "ml_engine", "siem"])` in `backend/app/ingestion/log_generator.py:422`). No user/entity behavioral baseline model, training script, artifact, or inference service exists.
- **Classification:** **Not implemented**.

#### 5B. Offline `RandomForestClassifier` + Manual Soft-Voting Ensemble (`threat_detection_ml.py:324-370`) & Live `/api/ml/*` Endpoints (`backend/app/api/__init__.py:41-90`)
- **Offline Training Code (`threat_detection_ml.py:324-336, 363-370`):** `RandomForestClassifier(n_estimators=150, max_depth=18, min_samples_leaf=5, class_weight="balanced")` + weighted soft voting `0.40*gb_proba + 0.35*rf_proba + 0.25*mlp_proba`. Same synthetic `120,000`-row dataset, `8` classes, `28` features, missing `sentinel_model.pkl` artifact.
- **Live FastAPI Endpoints (`backend/app/api/__init__.py:41-90`) — Observed Directly via ASGI Test (`steps/228/output.txt:135-138`):**
  - `GET /api/ml/health` → HTTP `200` returning hardcoded static telemetry: `{"status": "HEALTHY", "modelVersion": "1.2.0", "accuracy": 0.942, "f1Score": 0.938, "auc": 0.971, "drift": 0.052, "series": {...}}`.
  - `POST /api/ml/predict` → HTTP `200` running 4 hardcoded `if/elif/else` statements on `syn_flag_cnt`, `flow_pkts_s`, `flow_duration`, `flow_byts_s` and returning static confidence `0.984` (`DDoS`), `0.941` (`PortScan`), `0.895` (`Infiltration`), or `0.962` (`BENIGN`) with `"model": "Ensemble_GB_RF_MLP"`.
- **Classification:** Offline ensemble is **Training code exists, model artifact missing**; live `/api/ml/health` and `/api/ml/predict` endpoints are **Placeholder or simulated**.

---

## 4. Cross-Model Interface, Duplication & Production Readiness Analysis

| Aspect | Audit Finding |
|---|---|
| **Code Duplication** | `backend/ml/threat_detection_ml.py` and `frontend/ml-core/threat_detection_ml.py` are byte-for-byte duplicates (`36,087` bytes each), neither imported by application code. |
| **Incompatible Interfaces** | `threat_detection_ml.py` trains on **28** engineered CIC-IDS2017-style network flow features (`StandardScaler`), whereas `POST /api/ml/predict` accepts arbitrary optional dict keys (`syn_flag_cnt`, `flow_pkts_s`, `flow_duration`, `flow_byts_s` defaulting to `0`), and `ContexaSOC.jsx` never even calls `POST /api/ml/predict` — it calls `GET /api/ml/health` every 10s (`ContexaSOC.jsx:906`) and generates row scores locally via `rnd()`. |
| **Dependency Gap** | `backend/requirements.txt` contains zero ML runtime packages (`scikit-learn`, `joblib`, `numpy`, `pandas`, `xgboost`, `torch`), preventing model unpickling or inference inside the backend container. |
| **Unsafe Serialization Design** | `threat_detection_ml.py:650` serializes via `joblib.dump(...)` (`.pkl`). For production security platforms, loading untrusted pickle/joblib files introduces arbitrary code execution risks unless artifacts are cryptographically verified/pinned or served via ONNX (`onnxruntime`). |
| **Data Leakage & Synthetic Bias** | Synthetic Gaussian/parametric feature generation guarantees clean class separation without real-world noise, concept drift, encrypted traffic ambiguity, or temporal leakage controls (no time-based split). |
| **Model Lifecycle / MLOps** | Zero model registry, zero experiment tracking (MLflow/W&B), zero data drift computation (drift series `[0.081, ..., 0.052]` is hardcoded), zero automated retraining, and zero labeled SOC feedback loop. |
