from app.api.routes.agents import router
from app.auth.jwt import get_current_active_user, TokenData
from app.database import get_db
from fastapi import FastAPI
from fastapi.testclient import TestClient

app = FastAPI()
app.include_router(router, prefix="/api/agents")

# /analyze/{incident_id} now requires auth (including 'demo'); stub the dependencies.
app.dependency_overrides[get_current_active_user] = lambda: TokenData(
    user_id="test-user", email="test@contexta.io", role="analyst"
)
app.dependency_overrides[get_db] = lambda: None

client = TestClient(app)


def test_demo_endpoint_uses_fallback_generator():
    response = client.post("/api/agents/analyze/demo?risk_title=Ransomware%20Attack")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "completed"
    assert data["generated_by"] in {"gemini", "built-in"}
    assert len(data["discussion"]) > 0
    assert data["discussion"][0]["agent"]
