"""
Contexta Backend - Configuration Module

This module handles all configuration settings using Pydantic Settings.
Environment variables are loaded from .env file or system environment.
"""

from functools import lru_cache
from typing import List, Optional
from pydantic_settings import BaseSettings
from pydantic import Field, field_validator
import json


# Substrings that mark a secret as a placeholder that must never reach production.
WEAK_SECRET_MARKERS = ("change-me", "secret-key", "your-", "default")
MIN_SECRET_LENGTH = 32


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # Application
    app_name: str = Field(default="Contexta", env="APP_NAME")
    app_env: str = Field(default="development", env="APP_ENV")
    debug: bool = Field(default=False, env="DEBUG")
    secret_key: str = Field(default="change-me-in-production", env="SECRET_KEY")
    api_v1_prefix: str = Field(default="/api/v1", env="API_V1_PREFIX")
    
    # Database
    database_url: str = Field(
        default="postgresql+asyncpg://contexta:contexta_password@localhost:5432/contexta_db",
        env="DATABASE_URL"
    )
    database_sync_url: str = Field(
        default="postgresql://contexta:contexta_password@localhost:5432/contexta_db",
        env="DATABASE_SYNC_URL"
    )
    
    # Redis
    redis_url: str = Field(default="redis://localhost:6379/0", env="REDIS_URL")
    
    # JWT Settings
    jwt_secret_key: str = Field(default="jwt-secret-change-me", env="JWT_SECRET_KEY")
    jwt_algorithm: str = Field(default="HS256", env="JWT_ALGORITHM")
    access_token_expire_minutes: int = Field(default=30, env="ACCESS_TOKEN_EXPIRE_MINUTES")
    refresh_token_expire_days: int = Field(default=7, env="REFRESH_TOKEN_EXPIRE_DAYS")
    
    # Google Gemini API
    gemini_api_key: str = Field(default="", env="GEMINI_API_KEY")
    gemini_model: str = Field(default="gemini-2.5-flash", env="GEMINI_MODEL")
    
    # CVE/NVD API
    nvd_api_key: Optional[str] = Field(default=None, env="NVD_API_KEY")
    nvd_api_url: str = Field(
        default="https://services.nvd.nist.gov/rest/json/cves/2.0",
        env="NVD_API_URL"
    )
    cisa_kev_url: str = Field(
        default="https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
        env="CISA_KEV_URL"
    )
    
    # Scheduler Settings
    cve_fetch_interval_hours: int = Field(default=6, env="CVE_FETCH_INTERVAL_HOURS")
    log_generation_interval_minutes: int = Field(default=5, env="LOG_GENERATION_INTERVAL_MINUTES")
    risk_calculation_interval_minutes: int = Field(default=5, env="RISK_CALCULATION_INTERVAL_MINUTES")
    
    # Fake Log Generator Settings
    fake_logs_per_batch: int = Field(default=50, env="FAKE_LOGS_PER_BATCH")
    fake_log_enabled: bool = Field(default=True, env="FAKE_LOG_ENABLED")
    
    # Sample inventory / CVE-derived risks / incidents loaded into an empty database.
    # Turn off for a deployment that will hold real data; playbooks are always installed.
    seed_demo_data: bool = Field(default=True, env="SEED_DEMO_DATA")

    # Logging
    log_level: str = Field(default="INFO", env="LOG_LEVEL")
    log_format: str = Field(default="json", env="LOG_FORMAT")
    
    # CORS
    cors_origins: str = Field(
        default='["http://localhost:3000","http://localhost:3001","http://localhost:8080","http://127.0.0.1:3000","http://127.0.0.1:3001"]',
        env="CORS_ORIGINS"
    )
    
    # SOAR containment connectors (app/playbooks/connectors.py). Unset URL => that
    # action runs in transparent dry-run mode (nothing is dispatched).
    soar_webhook_url: Optional[str] = Field(default=None, env="SOAR_WEBHOOK_URL")      # notify / alerts
    firewall_api_url: Optional[str] = Field(default=None, env="FIREWALL_API_URL")      # block_ip
    edr_api_url: Optional[str] = Field(default=None, env="EDR_API_URL")                # isolate_host
    soar_api_token: Optional[str] = Field(default=None, env="SOAR_API_TOKEN")          # Bearer token for all three
    soar_request_timeout_seconds: float = Field(default=10.0, env="SOAR_REQUEST_TIMEOUT_SECONDS")
    # Four-eyes rule: the user who started an execution may not approve its destructive steps.
    playbook_require_distinct_approver: bool = Field(default=True, env="PLAYBOOK_REQUIRE_DISTINCT_APPROVER")

    # Rate Limiting (sliding 60s window, per client IP; Redis when reachable, else in-memory)
    rate_limit_enabled: bool = Field(default=True, env="RATE_LIMIT_ENABLED")
    rate_limit_per_minute: int = Field(default=100, env="RATE_LIMIT_PER_MINUTE")
    # Stricter limit for login, register and agent analysis
    rate_limit_sensitive_per_minute: int = Field(default=10, env="RATE_LIMIT_SENSITIVE_PER_MINUTE")

    @field_validator("gemini_api_key", "nvd_api_key", mode="after")
    @classmethod
    def _ignore_placeholder_api_key(cls, value: Optional[str]) -> Optional[str]:
        """Treat an unedited ``.env.example`` placeholder ("your-...") as not configured."""
        if value and value.strip().lower().startswith("your-"):
            return ""
        return value

    def validate_production_secrets(self) -> None:
        """
        Refuse to start in production with placeholder or short secrets.

        Raises:
            RuntimeError: if app_env is "production" and ``secret_key`` or
                ``jwt_secret_key`` contains a placeholder marker or is shorter
                than 32 characters. No-op in every other environment.
        """
        if self.app_env.lower() != "production":
            return

        problems = []
        for name in ("secret_key", "jwt_secret_key"):
            value = getattr(self, name) or ""
            lowered = value.lower()
            markers = [m for m in WEAK_SECRET_MARKERS if m in lowered]
            if markers:
                problems.append(f"{name.upper()} contains placeholder text {markers}")
            if len(value) < MIN_SECRET_LENGTH:
                problems.append(f"{name.upper()} is shorter than {MIN_SECRET_LENGTH} characters")

        if problems:
            # Never include the secret values themselves in the message.
            raise RuntimeError(
                "Refusing to start in production with weak secrets: " + "; ".join(problems)
            )

    @property
    def docs_enabled(self) -> bool:
        """Interactive API docs are disabled in production unless DEBUG is on."""
        return not (self.app_env.lower() == "production" and not self.debug)

    @property
    def cors_origins_list(self) -> List[str]:
        """
        CORS origins from a JSON array or a comma-separated string.

        A malformed value never falls back to a localhost origin.
        """
        raw = (self.cors_origins or "").strip()
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = raw.strip("[]").split(",")
        if isinstance(parsed, str):
            parsed = [parsed]
        if not isinstance(parsed, list):
            return []
        return [o for o in (str(p).strip().strip("\"'") for p in parsed) if o]
    
    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = False


@lru_cache()
def get_settings() -> Settings:
    """
    Get cached settings instance.
    
    Returns:
        Settings: Application settings singleton.
    """
    return Settings()


settings = get_settings()
