FROM python:3.11-slim

WORKDIR /app

# Install system dependencies (libgomp1: XGBoost / scikit-learn runtime)
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libpq-dev \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements first for better caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Create non-root user
RUN useradd -m -u 1000 contexta

# Copy application code (secrets, databases and datasets are excluded by .dockerignore)
COPY --chown=contexta:contexta . .
RUN chown contexta:contexta /app
USER contexta

# Expose port
EXPOSE 8000

# Health check. The first start may load sample data from the CISA/NVD feeds.
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 \
    CMD curl -f "http://localhost:${PORT:-8000}/health" || exit 1

# Apply migrations, then serve. One process on purpose: the scheduler and the digital
# twin live in it, so extra workers would run every background job several times.
CMD ["sh", "-c", "python -m alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
