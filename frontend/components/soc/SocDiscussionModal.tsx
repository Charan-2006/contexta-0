"use client";

import { useEffect, useRef, useState } from "react";
import { C, type DiscussionMessage } from "./types";

const AGENT_COLORS_MAP: Record<string, string> = {
  analyst: C.accent,
  intel: C.purple,
  forensics: C.orange,
  business: C.green,
  response: C.red,
};

const AGENT_ICONS: Record<string, string> = {
  analyst: "🛡",
  intel: "🔍",
  forensics: "🗄",
  business: "💼",
  response: "⚡",
};

interface SocDiscussionModalProps {
  isOpen: boolean;
  onClose: () => void;
  riskName: string;
  messages: DiscussionMessage[];
  isLoading: boolean;
}

export default function SocDiscussionModal({
  isOpen,
  onClose,
  riskName,
  messages,
  isLoading,
}: SocDiscussionModalProps) {
  const [displayed, setDisplayed] = useState<DiscussionMessage[]>([]);
  const [typingAgent, setTypingAgent] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    if (isOpen && messages.length > 0) {
      cancelRef.current = false;
      setDisplayed([]);
      (async () => {
        for (let i = 0; i < messages.length; i++) {
          if (cancelRef.current) return;
          setTypingAgent(messages[i].agent);
          await new Promise((r) => setTimeout(r, 800));
          if (cancelRef.current) return;
          setDisplayed((p) => [...p, messages[i]]);
          setTypingAgent(null);
          if (i < messages.length - 1) await new Promise((r) => setTimeout(r, 200));
        }
      })();
    }
    return () => {
      cancelRef.current = true;
    };
  }, [isOpen, messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayed, typingAgent]);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.7)",
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        style={{
          background: C.surface,
          border: `1px solid ${C.border2}`,
          borderRadius: 12,
          width: "90%",
          maxWidth: 780,
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: `0 0 60px ${C.accent}15`,
        }}
      >
        <div
          style={{
            padding: "16px 20px",
            borderBottom: `1px solid ${C.border}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <div
              style={{
                color: "#fff",
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: 2,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              🛡 AGENT DISCUSSION
            </div>
            <div style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>
              Analyzing: <span style={{ color: C.yellow }}>{riskName}</span>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: `1px solid ${C.border2}`,
              borderRadius: 6,
              color: C.muted,
              cursor: "pointer",
              padding: "4px 10px",
              fontSize: 14,
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
          {isLoading ? (
            <div style={{ textAlign: "center", padding: 60 }}>
              <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 16 }}>
                {[C.accent, C.purple, C.orange, C.green, C.red].map((color, i) => (
                  <div
                    key={i}
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      background: color,
                      animation: `ctxDotBounce 1.4s ease-in-out ${i * 0.16}s infinite`,
                    }}
                  />
                ))}
              </div>
              <div style={{ color: C.muted, fontSize: 12, letterSpacing: 1 }}>Agents are thinking...</div>
            </div>
          ) : (
            <>
              {displayed.map((msg, i) => {
                const ac = AGENT_COLORS_MAP[msg.agent] || C.accent;
                return (
                  <div
                    key={i}
                    style={{ display: "flex", gap: 12, marginBottom: 16, animation: "ctxFade 0.3s ease" }}
                  >
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: "50%",
                        background: `${ac}22`,
                        border: `1px solid ${ac}55`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 14,
                        flexShrink: 0,
                      }}
                    >
                      {AGENT_ICONS[msg.agent] || "◈"}
                    </div>
                    <div
                      style={{
                        flex: 1,
                        background: C.card,
                        border: `1px solid ${ac}33`,
                        borderRadius: 8,
                        padding: "10px 14px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                        <span
                          style={{
                            color: ac,
                            fontSize: 11,
                            fontWeight: 700,
                            letterSpacing: 1,
                            textTransform: "uppercase",
                          }}
                        >
                          {msg.agent} Agent
                        </span>
                        <span style={{ color: C.dim, fontSize: 10 }}>{msg.timestamp}</span>
                      </div>
                      <div style={{ color: C.text, fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                        {msg.message}
                      </div>
                    </div>
                  </div>
                );
              })}
              {typingAgent && (
                <div style={{ display: "flex", gap: 12, marginBottom: 16, opacity: 0.7 }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: "50%",
                      background: C.dim,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                    }}
                  >
                    {AGENT_ICONS[typingAgent] || "◈"}
                  </div>
                  <div
                    style={{
                      background: C.card,
                      border: `1px solid ${C.border}`,
                      borderRadius: 8,
                      padding: "10px 14px",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span style={{ color: C.muted, fontSize: 11 }}>{typingAgent} is typing</span>
                    <span
                      style={{
                        color: C.muted,
                        fontSize: 16,
                        animation: "ctxPing 1.5s ease-out infinite",
                      }}
                    >
                      •••
                    </span>
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </>
          )}
        </div>

        <div
          style={{
            padding: "12px 20px",
            borderTop: `1px solid ${C.border}`,
            display: "flex",
            gap: 16,
          }}
        >
          {Object.entries(AGENT_COLORS_MAP).map(([name, color]) => (
            <div key={name} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.muted }}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: color,
                  display: "inline-block",
                }}
              />
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
