"""
List available Gemini models (google-genai SDK)
"""
import os
import sys

from dotenv import load_dotenv
from google import genai

load_dotenv()

api_key = os.getenv("GEMINI_API_KEY")
if not api_key:
    print("No GEMINI_API_KEY found")
    sys.exit(1)

client = genai.Client(api_key=api_key)

print("Available Gemini models:")
print("=" * 60)

for model in client.models.list():
    actions = getattr(model, "supported_actions", None) or []
    if not actions or "generateContent" in actions:
        print(f"✓ {model.name}")
        print(f"  Description: {getattr(model, 'description', '') or ''}")
        print()
