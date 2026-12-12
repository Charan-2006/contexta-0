import { AGENT_TYPES, agentsApi, isPersistedIncidentId } from "@/lib/api";
import type { DiscussionMessage } from "./types";

export async function runAgentDiscussionQuery(
  riskName: string,
  incidentId?: string | null
): Promise<DiscussionMessage[]> {
  if (isPersistedIncidentId(incidentId)) {
    const res = await agentsApi.analyze(incidentId);
    const start = Date.now();
    const stamp = (i: number) => new Date(start + i * 1000).toLocaleTimeString();
    const messages: DiscussionMessage[] = AGENT_TYPES.filter(
      (key) => res?.agent_results?.[key]
    ).map((key, i) => {
      const r = res.agent_results[key];
      const recs = (r.recommendations || [])
        .slice(0, 2)
        .map((x) => {
          if (typeof x === "string") return x;
          if (x && typeof x === "object") {
            const obj = x as Record<string, unknown>;
            return String(obj.action || obj.recommendation || "");
          }
          return "";
        })
        .filter(Boolean);
      const conf =
        typeof r.confidence === "number" ? ` (confidence ${Math.round(r.confidence * 100)}%)` : "";
      return {
        agent: key,
        message: `${r.summary || "Analysis complete."}${conf}${
          recs.length ? `\n\nRecommends: ${recs.join(" · ")}` : ""
        }`,
        timestamp: stamp(i),
      };
    });

    const c = res?.consensus_report;
    if (c) {
      const actions = (c.immediate_actions || []).slice(0, 3).join(" · ");
      messages.push({
        agent: "response",
        message: `[CONSENSUS · ${c.agents_reporting}/${c.total_agents} agents · ${String(
          c.consensus_severity
        ).toUpperCase()} · confidence ${Math.round((c.confidence_score || 0) * 100)}% · ${
          res.generated_by
        }]\n${c.executive_summary || ""}${actions ? `\n\nImmediate actions: ${actions}` : ""}`,
        timestamp: stamp(messages.length),
      });
    }
    return messages.length
      ? messages
      : [
          {
            agent: "analyst",
            message: "Analysis executed. No agent output returned.",
            timestamp: new Date().toLocaleTimeString(),
          },
        ];
  }

  const res = await agentsApi.analyzeDemo(riskName);
  if (res?.discussion) {
    return res.discussion;
  }
  return [
    {
      agent: "analyst",
      message: "Analysis executed. Consensus generated.",
      timestamp: new Date().toLocaleTimeString(),
    },
  ];
}
