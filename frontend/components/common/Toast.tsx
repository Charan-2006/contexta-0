"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { describeError } from "@/lib/errors";

type ToastKind = "success" | "info" | "warning" | "error";

interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message: string;
}

interface ToastApi {
  success: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  /** Accepts whatever was thrown; 403, 409, 429 and outages get specific wording. */
  error: (err: unknown, fallback?: string) => void;
}

const COLORS: Record<ToastKind, string> = {
  success: "#22C55E",
  info: "#22D3EE",
  warning: "#F59E0B",
  error: "#EF4444",
};
const DURATION_MS: Record<ToastKind, number> = { success: 5000, info: 5000, warning: 9000, error: 9000 };
const MAX_VISIBLE = 4;

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, message: string) => {
      const id = nextId.current++;
      setToasts((list) => [
        ...list.filter((t) => t.title !== title || t.message !== message).slice(1 - MAX_VISIBLE),
        { id, kind, title, message },
      ]);
      timers.current.set(id, setTimeout(() => dismiss(id), DURATION_MS[kind]));
    },
    [dismiss]
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (message, title = "Done") => push("success", title, message),
      info: (message, title = "Info") => push("info", title, message),
      warning: (message, title = "Attention") => push("warning", title, message),
      error: (err, fallback) => {
        const { kind, title, message } = describeError(err, fallback);
        push(kind, title, message);
      },
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        style={{
          position: "fixed", right: 20, bottom: 20, zIndex: 1000, display: "flex",
          flexDirection: "column", gap: 8, width: 360, maxWidth: "calc(100vw - 40px)",
        }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === "error" || t.kind === "warning" ? "alert" : "status"}
            data-testid="toast"
            style={{
              background: "#0B1224", border: `1px solid ${COLORS[t.kind]}66`, borderLeft: `3px solid ${COLORS[t.kind]}`,
              borderRadius: 6, padding: "10px 12px", display: "flex", gap: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: COLORS[t.kind], fontSize: 12, fontWeight: 700 }}>{t.title}</div>
              <div style={{ color: "#E6EDF8", fontSize: 12, marginTop: 2, overflowWrap: "anywhere" }}>{t.message}</div>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
              style={{ background: "none", border: "none", color: "#9FB2D4", cursor: "pointer", fontSize: 14, lineHeight: 1 }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <ToastProvider>");
  return api;
}
