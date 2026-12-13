"use client";

import React from "react";
import { X, Shield, Search, Database, Briefcase, Activity } from "lucide-react";

interface AgentMessage {
  agent: string;
  message: string;
  timestamp: string;
}

interface AgentDiscussionModalProps {
  isOpen: boolean;
  onClose: () => void;
  riskName: string;
  messages: AgentMessage[];
  isLoading: boolean;
}

const C = {
  surface: "#0B1224",
  card: "#121A33",
  border: "rgba(99,102,241,0.25)",
  border2: "rgba(99,102,241,0.35)",
  text: "#E6EDF8",
  muted: "#9FB2D4",
  dim: "#7F93B8",
  accent: "#22D3EE",
  cyan: "#22D3EE",
  indigo: "#6366F1",
  purple: "#A78BFA",
  green: "#22C55E",
  warning: "#F59E0B",
  red: "#EF4444",
};

const AGENT_COLORS: Record<string, string> = {
  analyst: C.cyan,
  intel: C.purple,
  forensics: C.warning,
  business: C.green,
  response: C.red,
};

export default function AgentDiscussionModal({
  isOpen,
  onClose,
  riskName,
  messages,
  isLoading,
}: AgentDiscussionModalProps) {
  const [displayedMessages, setDisplayedMessages] = React.useState<AgentMessage[]>([]);
  const [typingAgent, setTypingAgent] = React.useState<string | null>(null);
  const messagesEndRef = React.useRef<HTMLDivElement>(null);
  const cancelRef = React.useRef(false);

  React.useEffect(() => {
    if (isOpen && messages.length > 0) {
      cancelRef.current = false;
      setDisplayedMessages([]);
      (async () => {
        for (let i = 0; i < messages.length; i++) {
          if (cancelRef.current) return;
          setTypingAgent(messages[i].agent);
          await new Promise((resolve) => setTimeout(resolve, 800));
          if (cancelRef.current) return;
          setDisplayedMessages((prev) => [...prev, messages[i]]);
          setTypingAgent(null);
          if (i < messages.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        }
      })();
    }
    return () => {
      cancelRef.current = true;
    };
  }, [isOpen, messages]);

  React.useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayedMessages, typingAgent]);

  if (!isOpen) return null;

  const getAgentIcon = (agent: string) => {
    switch (agent) {
      case "analyst":
        return <Shield className="w-4 h-4" />;
      case "intel":
        return <Search className="w-4 h-4" />;
      case "forensics":
        return <Database className="w-4 h-4" />;
      case "business":
        return <Briefcase className="w-4 h-4" />;
      case "response":
        return <Activity className="w-4 h-4" />;
      default:
        return <Shield className="w-4 h-4" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        style={{
          background: C.surface,
          border: `1px solid ${C.border2}`,
          boxShadow: "0 0 50px rgba(34,211,238,0.15)",
        }}
        className="rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden text-white font-sans"
      >
        {/* Header */}
        <div
          style={{
            background: C.surface,
            borderBottom: `1px solid ${C.border}`,
          }}
          className="flex items-center justify-between p-4 px-6 shrink-0"
        >
          <div>
            <div className="text-sm font-bold tracking-widest uppercase text-white font-mono flex items-center gap-2">
              <Shield className="w-4 h-4 text-cyan-400" /> MULTI-AGENT SWARM CONSENSUS
            </div>
            <p className="text-xs text-slate-400 mt-0.5 font-mono">
              Analyzing Target: <span className="text-amber-400 font-semibold">{riskName}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div
          style={{ background: "#060B1A" }}
          className="flex-1 overflow-y-auto p-5 space-y-3.5 font-mono"
        >
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 space-y-4">
              <div className="flex space-x-2">
                {[C.cyan, C.purple, C.warning, C.green, C.red].map((color, i) => (
                  <span
                    key={i}
                    style={{
                      background: color,
                      animation: `bounce 1.2s infinite ${i * 0.15}s`,
                    }}
                    className="w-2.5 h-2.5 rounded-full"
                  />
                ))}
              </div>
              <p className="text-xs text-slate-400 tracking-wider">
                SYNCHRONIZING SPECIALIZED REASONING ENGINES...
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {messages.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-12">No agent output to show.</p>
              )}
              {displayedMessages.map((msg, index) => {
                const color = AGENT_COLORS[msg.agent] || C.cyan;
                return (
                  <div key={index} className="flex gap-3 items-start animate-fadeIn">
                    <div
                      style={{
                        background: color + "18",
                        border: `1px solid ${color}55`,
                        color,
                      }}
                      className="p-2 rounded-lg shrink-0 mt-0.5"
                    >
                      {getAgentIcon(msg.agent)}
                    </div>
                    <div
                      style={{
                        background: C.card,
                        border: `1px solid ${color}33`,
                      }}
                      className="flex-1 rounded-lg p-3.5"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          style={{ color }}
                          className="font-bold text-xs uppercase tracking-wider font-mono"
                        >
                          {msg.agent} Agent
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {msg.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed font-sans whitespace-pre-wrap">
                        {msg.message}
                      </p>
                    </div>
                  </div>
                );
              })}

              {typingAgent && (
                <div className="flex gap-3 items-center opacity-80">
                  <div
                    style={{
                      background: "rgba(127,147,184,0.15)",
                      border: `1px solid ${C.border}`,
                      color: C.muted,
                    }}
                    className="p-2 rounded-lg shrink-0"
                  >
                    {getAgentIcon(typingAgent)}
                  </div>
                  <div
                    style={{
                      background: C.card,
                      border: `1px solid ${C.border}`,
                    }}
                    className="flex items-center p-2.5 px-3 rounded-lg text-xs font-mono text-slate-400 gap-2"
                  >
                    <span>{typingAgent} is evaluating heuristics...</span>
                    <span className="animate-pulse text-cyan-400">•••</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            background: C.surface,
            borderTop: `1px solid ${C.border}`,
          }}
          className="p-3 px-6 shrink-0 flex justify-between items-center text-[10px] font-mono text-slate-400"
        >
          <div className="flex space-x-4">
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: C.cyan }} />Analyst</span>
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: C.purple }} />Intel</span>
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: C.warning }} />Forensics</span>
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: C.green }} />Business</span>
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: C.red }} />Response</span>
          </div>
          <span className="text-slate-500">Autonomous Reasoning Active</span>
        </div>
      </div>
    </div>
  );
}
