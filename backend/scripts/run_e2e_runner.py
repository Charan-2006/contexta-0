"""
Automated E2E Test Orchestrator for Contexta SOC
Starts backend FastAPI and frontend Next.js production server,
runs Playwright E2E suite, and cleans up child processes.
"""

import os
import sys
import time
import subprocess
import urllib.request

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FRONTEND_DIR = os.path.abspath(os.path.join(BACKEND_DIR, "..", "frontend"))
PYTHON_EXE = os.path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe")
NODE_DIR = r"C:\Users\Hp\AppData\Local\Microsoft\WinGet\Packages\OpenJS.NodeJS.20_Microsoft.Winget.Source_8wekyb3d8bbwe\node-v20.20.2-win-x64"

def wait_for_url(url, timeout=35, service_name="Service"):
    start = time.time()
    while time.time() - start < timeout:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "E2E-Check"})
            with urllib.request.urlopen(req, timeout=2) as resp:
                if resp.status in (200, 307, 308):
                    print(f"[*] {service_name} ready at {url} (HTTP {resp.status})")
                    return True
        except Exception:
            time.sleep(1)
    raise TimeoutError(f"[-] {service_name} failed to become ready at {url} within {timeout}s")

def main():
    backend_proc = None
    frontend_proc = None
    exit_code = 1

    env = os.environ.copy()
    env["PATH"] = f"{NODE_DIR};{env.get('PATH', '')}"
    env["DATABASE_URL"] = "sqlite+aiosqlite:///D:/Projects/Contexta/backend/contexta.db"
    env["DATABASE_SYNC_URL"] = "sqlite:///D:/Projects/Contexta/backend/contexta.db"
    env["NEXT_PUBLIC_API_URL"] = "http://127.0.0.1:8000/api"
    env["JWT_SECRET"] = "test-secret-key-32-chars-long-minimum-soc"
    env["SECRET_KEY"] = "test-secret-key-32-chars-long-minimum-soc"
    env["DEBUG"] = "true"

    backend_log = open(os.path.join(BACKEND_DIR, "backend_e2e.log"), "w", encoding="utf-8")
    frontend_log = open(os.path.join(BACKEND_DIR, "frontend_e2e.log"), "w", encoding="utf-8")

    try:
        print("[1/4] Launching Contexta FastAPI Backend on http://127.0.0.1:8000...")
        backend_proc = subprocess.Popen(
            [PYTHON_EXE, "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"],
            cwd=BACKEND_DIR,
            env=env,
            stdout=backend_log,
            stderr=backend_log
        )
        wait_for_url("http://127.0.0.1:8000/health", timeout=35, service_name="FastAPI Backend")

        print("[2/4] Launching Contexta Next.js Frontend on http://127.0.0.1:3000...")
        frontend_proc = subprocess.Popen(
            "cmd.exe /c npm run start -- -p 3000",
            cwd=FRONTEND_DIR,
            env=env,
            shell=True,
            stdout=frontend_log,
            stderr=frontend_log
        )
        wait_for_url("http://127.0.0.1:3000", timeout=35, service_name="Next.js Frontend")

        print("[3/4] Running Playwright E2E Suite...")
        test_run = subprocess.run(
            "cmd.exe /c npx playwright test",
            cwd=FRONTEND_DIR,
            env=env,
            shell=True,
            capture_output=True,
            text=True
        )
        print(test_run.stdout)
        if test_run.stderr:
            print(test_run.stderr)

        exit_code = test_run.returncode

    except Exception as e:
        print(f"[-] E2E Orchestrator error: {e}")
        exit_code = 1
    finally:
        print("[4/4] Tearing down background servers...")
        if frontend_proc:
            try:
                subprocess.run(f"taskkill /F /T /PID {frontend_proc.pid}", shell=True, capture_output=True)
            except Exception:
                pass
        if backend_proc:
            try:
                subprocess.run(f"taskkill /F /T /PID {backend_proc.pid}", shell=True, capture_output=True)
            except Exception:
                pass

        backend_log.close()
        frontend_log.close()

    if exit_code == 0:
        print("[+] All Playwright E2E checks PASSED successfully!")
    else:
        print(f"[-] Playwright E2E suite exited with code {exit_code}")
    sys.exit(exit_code)

if __name__ == "__main__":
    main()
