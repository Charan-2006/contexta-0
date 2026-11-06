"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { authApi, apiClient } from "@/lib/api";
import { Loader2, Shield, Lock, Mail } from "lucide-react";

const demoCredentials = {
  email: "demo-user@contexta.io",
  password: "demo12345",
};

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState(demoCredentials.email);
  const [password, setPassword] = useState(demoCredentials.password);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (apiClient.isAuthenticated()) {
      router.push("/");
    }
  }, [router]);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      await authApi.login(email, password);
      router.push("/");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Authentication failed. Please verify credentials.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setEmail(demoCredentials.email);
    setPassword(demoCredentials.password);
    setError("");
    setIsLoading(true);
    try {
      await authApi.login(demoCredentials.email, demoCredentials.password);
      router.push("/");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Demo authentication failed.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#060B1A] px-4">
      <div className="w-full max-w-md mx-auto">
        <div className="bg-[#0B1224] border border-indigo-500/30 rounded-2xl shadow-2xl p-8 backdrop-blur">
          {/* Logo/Title */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-cyan-500 to-indigo-600 mb-4 shadow-lg shadow-cyan-500/20">
              <Shield className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-widest font-mono">
              CONTEXTA
            </h1>
            <p className="text-gray-400 text-xs mt-1 uppercase tracking-wider font-mono">
              Autonomous Threat Intelligence & SOC
            </p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 rounded-xl">
              <p className="text-red-400 text-xs font-mono">{error}</p>
            </div>
          )}

          {/* Login Form */}
          <form id="loginForm" onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-gray-300 mb-1 font-mono uppercase tracking-wider"
              >
                Operator Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-gray-500 absolute left-3 top-3" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-[#121A33] border border-indigo-500/20 rounded-xl text-white text-sm focus:ring-2 focus:ring-cyan-500 focus:border-transparent outline-none transition font-sans"
                  placeholder="analyst@contexta.io"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-medium text-gray-300 mb-1 font-mono uppercase tracking-wider"
              >
                Access Key / Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-500 absolute left-3 top-3" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-[#121A33] border border-indigo-500/20 rounded-xl text-white text-sm focus:ring-2 focus:ring-cyan-500 focus:border-transparent outline-none transition font-sans"
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 text-white font-semibold py-2.5 px-4 rounded-xl transition mt-6 text-sm tracking-wide shadow-lg shadow-cyan-500/10 flex items-center justify-center space-x-2"
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isLoading ? "Authenticating..." : "Authenticate Session"}</span>
            </button>
          </form>

          {/* Demo Login */}
          <div className="mt-6 pt-6 border-t border-indigo-500/20">
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={isLoading}
              className="w-full bg-[#121A33] hover:bg-[#182346] border border-cyan-500/30 text-cyan-400 font-semibold py-2.5 px-4 rounded-xl transition text-xs tracking-wider uppercase font-mono"
            >
              Quick Demo Operator Sign-In
            </button>
            <div className="mt-4 p-3 bg-indigo-950/40 border border-indigo-500/20 rounded-lg text-xs text-gray-400 space-y-1 font-mono">
              <div className="text-gray-300 font-semibold">Demo Credentials:</div>
              <div>User: demo-user@contexta.io</div>
              <div>Pass: demo12345</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
