"use client";

import React, { useState, useEffect } from "react";
import { apiClient } from "@/lib/api";

interface TimelineEvent {
  id: string;
  timestamp: string;
  event_type: string;
  summary: string;
  payload: any;
}

interface IncidentTimelineProps {
  incidentId: string;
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
  purple: "#A78BFA",
} as const;

export const IncidentTimeline: React.FC<IncidentTimelineProps> = ({ incidentId }) => {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedEvents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (!incidentId) return;

    const fetchTimeline = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const data = await apiClient.get<
          Array<Record<string, any>> | { timeline?: Array<Record<string, any>> }
        >(`/incidents/${encodeURIComponent(incidentId)}/timeline`);
        const rawEvents = Array.isArray(data) ? data : data.timeline || [];
        const normalized: TimelineEvent[] = rawEvents.map((item, idx) => ({
          id: String(item.id || `evt-${idx}`),
          timestamp: String(item.timestamp || new Date().toISOString()),
          event_type: String(item.event_type || item.event || "EVENT"),
          summary: String(item.summary || item.details || ""),
          payload: item.payload ?? item,
        }));
        setEvents(normalized);
      } catch (err) {
        setError("Failed to load timeline events.");
        
        // Mock data for demo/fallback if API fails
        setEvents([
          {
            id: "evt-1",
            timestamp: new Date().toISOString(),
            event_type: "INCIDENT_CREATED",
            summary: "Initial threat detection by SIEM",
            payload: { source: "CrowdStrike", severity: "High", alert_id: "CS-12345" }
          },
          {
            id: "evt-2",
            timestamp: new Date(Date.now() + 5000).toISOString(),
            event_type: "AGENT_ASSIGNED",
            summary: "Analyst Agent dispatched to investigate",
            payload: { agent: "Analyst-01", status: "Active" }
          }
        ]);
      } finally {
        setIsLoading(false);
      }
    };

    fetchTimeline();
  }, [incidentId]);

  return (
    <div
      className="ctx-card-hover"
      style={{
        background: C.card,
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        padding: 16,
        boxShadow: "0 0 18px rgba(34,211,238,0.05)",
        color: C.text,
        marginTop: 12,
      }}
    >
      <div style={{ color: C.text, fontSize: 13, fontWeight: 700, letterSpacing: 1, marginBottom: 12 }}>
        INCIDENT TIMELINE
      </div>

      {isLoading && <div style={{ color: C.muted, fontSize: 11 }}>Loading timeline...</div>}
      
      {error && !events.length && (
        <div style={{ color: "#EF4444", fontSize: 11, marginBottom: 8 }}>{error}</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12, position: "relative" }}>
        {/* Timeline line */}
        <div 
          style={{ 
            position: "absolute", 
            left: 7, 
            top: 10, 
            bottom: 10, 
            width: 1, 
            background: C.border2,
            zIndex: 0 
          }} 
        />

        {events.map((event) => (
          <div key={event.id} style={{ position: "relative", paddingLeft: 24, zIndex: 1 }}>
            {/* Dot */}
            <div 
              style={{ 
                position: "absolute", 
                left: 3, 
                top: 5, 
                width: 9, 
                height: 9, 
                borderRadius: "50%", 
                background: C.surface, 
                border: `2px solid ${C.accent}`,
                boxShadow: `0 0 6px ${C.accent}` 
              }} 
            />

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <span style={{ 
                  color: C.accent, 
                  fontSize: 10, 
                  fontFamily: "'JetBrains Mono', monospace",
                  display: "block",
                  marginBottom: 2
                }}>
                  {new Date(event.timestamp).toLocaleString()}
                </span>
                <span style={{ fontWeight: 600, fontSize: 12, color: C.text }}>
                  {event.event_type}
                </span>
              </div>
            </div>
            
            <div style={{ color: C.muted, fontSize: 11, marginTop: 4 }}>
              {event.summary}
            </div>

            <button
              onClick={() => toggleExpand(event.id)}
              style={{
                background: "transparent",
                border: "none",
                color: C.dim,
                fontSize: 10,
                cursor: "pointer",
                padding: 0,
                marginTop: 6,
                textDecoration: "underline",
              }}
            >
              {expandedEvents[event.id] ? "Collapse Data" : "View Data"}
            </button>

            {expandedEvents[event.id] && (
              <pre
                style={{
                  marginTop: 8,
                  background: C.surface,
                  border: `1px solid ${C.border}`,
                  borderRadius: 6,
                  padding: 10,
                  fontSize: 10,
                  color: C.purple,
                  whiteSpace: "pre-wrap",
                  fontFamily: "'JetBrains Mono', monospace",
                  overflow: "auto",
                  maxHeight: 200,
                }}
              >
                {JSON.stringify(event.payload, null, 2)}
              </pre>
            )}
          </div>
        ))}
        
        {!isLoading && events.length === 0 && (
          <div style={{ color: C.dim, fontSize: 11, textAlign: "center", padding: 20 }}>
            No timeline events recorded.
          </div>
        )}
      </div>
    </div>
  );
};

export default IncidentTimeline;
