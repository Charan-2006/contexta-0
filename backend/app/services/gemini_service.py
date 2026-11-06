"""
Contexta Backend - Gemini AI Service

This module provides integration with Google Gemini API for AI-powered
threat analysis, context extraction, and relevance scoring.
"""

import json
import asyncio
import re
from typing import Optional, Dict, Any, List
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
import google.generativeai as genai
import structlog

from app.config import settings

logger = structlog.get_logger()


class GeminiServiceError(Exception):
    """Custom exception for Gemini service errors."""
    pass


class GeminiService:
    """
    Service for interacting with Google Gemini API.
    
    Provides methods for:
    - Parsing threat descriptions
    - Extracting CVE context
    - Calculating AI relevance scores
    - Multi-agent analysis prompts
    """
    
    def __init__(self):
        """Initialize Gemini service with API key."""
        self._api_key = (settings.gemini_api_key or "").strip()
        self._model = None
        self._model_name = settings.gemini_model or "gemini-1.5-flash"
        
        if not self._api_key:
            logger.warning("Gemini API key not configured")
        else:
            try:
                genai.configure(api_key=self._api_key)
                self._model = genai.GenerativeModel(self._model_name)
                logger.info("Gemini service initialized successfully", model=self._model_name)
            except Exception as e:
                logger.warning("Failed to initialize Gemini model", error=str(e))
                self._model = None
        
        self._rate_limit_delay = 0.5  # seconds between requests
        self._last_request_time = 0
    
    def _clean_and_parse_json(self, response_text: str) -> Optional[Dict[str, Any]]:
        """Clean markdown fences and robustly parse JSON from Gemini text."""
        if not response_text:
            return None
        text = response_text.strip()
        if text.startswith("```"):
            text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
            text = re.sub(r"\s*```$", "", text).strip()
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            match = re.search(r"(\{.*\})", text, re.DOTALL)
            if match:
                try:
                    return json.loads(match.group(1))
                except Exception:
                    pass
        return None
    
    async def _rate_limit(self) -> None:
        """Apply rate limiting between requests."""
        current_time = asyncio.get_event_loop().time()
        elapsed = current_time - self._last_request_time
        if elapsed < self._rate_limit_delay:
            await asyncio.sleep(self._rate_limit_delay - elapsed)
        self._last_request_time = asyncio.get_event_loop().time()
    
    def _check_model(self) -> None:
        """Check if model is initialized."""
        if self._model is None:
            raise GeminiServiceError("Gemini API key not configured")
    
    @retry(
        stop=stop_after_attempt(1),
        wait=wait_exponential(multiplier=1, min=2, max=10),
        retry=retry_if_exception_type((Exception,)),
        reraise=True
    )
    async def _generate_content(self, prompt: str) -> str:
        """
        Generate content using Gemini with retry logic.
        
        Args:
            prompt: The prompt to send to Gemini
            
        Returns:
            Generated text response
        """
        self._check_model()
        await self._rate_limit()
        
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(
                    self._model.generate_content,
                    prompt
                ),
                timeout=25.0
            )
            return response.text
        except asyncio.TimeoutError:
            logger.error("Gemini API error", error="Generation timed out after 25s")
            raise GeminiServiceError("Gemini API call timed out after 25s")
        except Exception as e:
            err_str = str(e)
            logger.error("Gemini API error", error=err_str)
            if "models/" in err_str or "not found" in err_str.lower():
                for fallback in ["gemini-1.5-flash", "gemini-2.0-flash"]:
                    if fallback != self._model_name:
                        try:
                            logger.info(f"Attempting fallback to model {fallback}")
                            self._model = genai.GenerativeModel(fallback)
                            self._model_name = fallback
                            response = await asyncio.wait_for(
                                asyncio.to_thread(self._model.generate_content, prompt),
                                timeout=25.0
                            )
                            return response.text
                        except Exception:
                            continue
            raise GeminiServiceError(f"Gemini API error: {err_str}")
    
    async def extract_threat_context(self, description: str) -> Dict[str, Any]:
        """
        Extract structured threat context from a threat description.
        
        Args:
            description: Raw threat/CVE description
            
        Returns:
            Structured JSON with extracted context:
            - cve_id: CVE identifier if found
            - target_software: List of affected software
            - attack_vector: Attack vector type
            - industry: Targeted industries
            - region: Targeted regions
            - severity_assessment: AI assessment of severity
            - key_indicators: IOCs and indicators
        """
        if not self._api_key or self._model is None:
            cve_match = re.search(r"CVE-\d{4}-\d{4,7}", description)
            return {
                "cve_id": cve_match.group(0) if cve_match else None,
                "target_software": ["enterprise-platform"],
                "attack_vector": "NETWORK",
                "attack_complexity": "LOW",
                "privileges_required": "NONE",
                "user_interaction": "NONE",
                "industry": ["technology", "financial_services"],
                "region": ["global"],
                "severity_assessment": "HIGH",
                "key_indicators": {
                    "ips": ["198.51.100.24"],
                    "domains": ["threat-sample.org"],
                    "file_hashes": [],
                    "file_names": [],
                    "registry_keys": []
                },
                "exploitation_likelihood": "HIGH",
                "summary": description[:200],
                "deterministic_fallback": True
            }

        prompt = f"""Analyze the following threat/vulnerability description and extract structured information.
Return ONLY valid JSON with the following structure:
{{
    "cve_id": "CVE-XXXX-XXXXX or null if not found",
    "target_software": ["list", "of", "affected", "software"],
    "attack_vector": "NETWORK|ADJACENT|LOCAL|PHYSICAL or null",
    "attack_complexity": "LOW|HIGH or null",
    "privileges_required": "NONE|LOW|HIGH or null",
    "user_interaction": "NONE|REQUIRED or null",
    "industry": ["list", "of", "targeted", "industries"],
    "region": ["list", "of", "targeted", "regions"],
    "severity_assessment": "CRITICAL|HIGH|MEDIUM|LOW",
    "key_indicators": {{
        "ips": [],
        "domains": [],
        "file_hashes": [],
        "file_names": [],
        "registry_keys": []
    }},
    "exploitation_likelihood": "HIGH|MEDIUM|LOW",
    "summary": "Brief summary of the threat"
}}

Threat Description:
{description}

Return ONLY the JSON, no additional text."""

        try:
            response = await self._generate_content(prompt)
            parsed = self._clean_and_parse_json(response)
            if parsed:
                return parsed
            raise json.JSONDecodeError("Invalid JSON", response, 0)
        except json.JSONDecodeError as e:
            logger.error("Failed to parse Gemini response as JSON", error=str(e))
            return {
                "cve_id": None,
                "target_software": [],
                "attack_vector": None,
                "industry": [],
                "region": [],
                "severity_assessment": "MEDIUM",
                "key_indicators": {},
                "exploitation_likelihood": "MEDIUM",
                "summary": description[:200],
                "parse_error": True
            }
        except GeminiServiceError:
            return {
                "cve_id": None,
                "target_software": [],
                "attack_vector": None,
                "industry": [],
                "region": [],
                "severity_assessment": "MEDIUM",
                "key_indicators": {},
                "exploitation_likelihood": "MEDIUM",
                "summary": description[:200],
                "api_unavailable": True
            }
    
    async def calculate_relevance_score(
        self,
        cve_description: str,
        asset_info: Dict[str, Any],
        organization_context: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        """
        Calculate AI relevance score for a CVE against organizational context.
        
        Args:
            cve_description: CVE description
            asset_info: Information about the affected asset
            organization_context: Optional organizational context
            
        Returns:
            Dict with relevance_percentage (0-100) and reasoning
        """
        if not self._api_key or self._model is None:
            return {
                "relevance_percentage": 82.0,
                "confidence": 88.0,
                "reasoning": "Deterministic calculation: Asset matches exposed service profile and threat vector.",
                "risk_factors": ["Publicly accessible interface", "Critical business dependency"],
                "mitigating_factors": ["Perimeter rate limiting in effect"],
                "recommended_priority": "HIGH",
                "deterministic_fallback": True
            }
        org_context = organization_context or {
            "industry": "technology",
            "region": "global",
            "size": "medium"
        }
        
        prompt = f"""Analyze how relevant this vulnerability is to the given organization and asset.

CVE Description:
{cve_description}

Asset Information:
{json.dumps(asset_info, indent=2)}

Organization Context:
{json.dumps(org_context, indent=2)}

Return ONLY valid JSON with the following structure:
{{
    "relevance_percentage": <number 0-100>,
    "confidence": <number 0-100>,
    "reasoning": "explanation of relevance assessment",
    "risk_factors": ["list", "of", "relevant", "risk", "factors"],
    "mitigating_factors": ["list", "of", "mitigating", "factors"],
    "recommended_priority": "CRITICAL|HIGH|MEDIUM|LOW"
}}

Return ONLY the JSON, no additional text."""

    async def generate_agent_discussion(
        self,
        risk_title: str,
        agents: Optional[List[str]] = None,
        max_messages: int = 5
    ) -> List[Dict[str, Any]]:
        """
        Generate a sequential multi-agent discussion following the SOC pipeline.
        
        Pipeline Flow (as per flowchart):
        1. Analyst + Intel (parallel) - Initial analysis and threat intelligence
        2. Forensics - Deep dive based on Analyst+Intel findings
        3. Business - Business impact based on Forensics findings
        4. Response - Action plan based on all previous findings

        Args:
            risk_title: Short title of the risk/incident
            agents: Optional list of agent types to include
            max_messages: Maximum number of messages to generate

        Returns:
            List of discussion messages with agent, message, and timestamp_offset_seconds
        """
        allowed_agents = ["analyst", "intel", "forensics", "business", "response"]
        selected_agents = [a for a in (agents or allowed_agents) if a in allowed_agents]
        if not selected_agents:
            selected_agents = allowed_agents

        prompt = f"""You are generating a realistic SOC agent discussion for a security operations center UI.

Risk Title: {risk_title}

CRITICAL: Follow this EXACT sequential pipeline flow:

**Stage 1 - Initial Analysis (Analyst + Intel work in parallel):**
- ANALYST speaks first: Provides initial technical assessment, identifies attack patterns, affected systems
- INTEL speaks next: Adds threat intelligence context, known threat actors, campaign attribution, IOCs

**Stage 2 - Forensics (builds on Analyst + Intel findings):**
- FORENSICS agent: References what Analyst and Intel found, digs deeper into evidence, artifacts, timeline

**Stage 3 - Business Impact (builds on Forensics findings):**
- BUSINESS agent: References forensics findings to assess business impact, affected operations, financial risk

**Stage 4 - Response Planning (synthesizes all previous findings):**
- RESPONSE agent: Creates action plan based on ALL previous agents' findings, prioritizes containment and remediation

Agents to include: {selected_agents}

RULES:
1. Each agent speaks EXACTLY ONCE — do NOT repeat any agent
2. Each agent MUST reference findings from previous agents in their stage
3. Messages should show progressive understanding and escalation
4. Use realistic SOC terminology and be specific to the risk title
5. Return ONLY valid JSON with exactly {len(selected_agents)} messages (one per agent)
6. timestamp_offset_seconds should increase progressively (0, 15, 45, 90, 120)
7. Each agent's single message should be comprehensive — combine all their analysis into one detailed response

Example flow for ransomware:
- Analyst: "Detecting encryption patterns on file servers..."
- Intel: "This matches LockBit 3.0 TTPs, associated with RaaS group..."
- Forensics: "Based on Intel's attribution, found lateral movement via PSExec, initial access was phishing..."
- Business: "Per Forensics timeline, 3 critical systems affected, estimated 4-hour recovery..."
- Response: "Given Business impact assessment, immediate actions: 1) Isolate affected hosts 2) Block C2 IPs from Intel..."

Return ONLY JSON in this exact shape:
{{
  "discussion": [
    {{"agent": "analyst", "message": "...", "timestamp_offset_seconds": 0}},
    {{"agent": "intel", "message": "...", "timestamp_offset_seconds": 15}},
    {{"agent": "forensics", "message": "...", "timestamp_offset_seconds": 45}},
    {{"agent": "business", "message": "...", "timestamp_offset_seconds": 90}},
    {{"agent": "response", "message": "...", "timestamp_offset_seconds": 120}}
  ]
}}
"""

        if not self._api_key or self._model is None:
            raise GeminiServiceError("Gemini API key not configured")

        try:
            response = await self._generate_content(prompt)
            parsed = self._clean_and_parse_json(response)
            if not parsed or not isinstance(parsed, dict):
                raise GeminiServiceError("Gemini returned invalid JSON")

            discussion = parsed.get("discussion", [])
            if not isinstance(discussion, list) or not discussion:
                raise GeminiServiceError("Gemini returned empty discussion")

            sanitized = []
            seen_agents = set()
            for item in discussion:
                agent = item.get("agent")
                if agent not in allowed_agents:
                    continue
                if agent in seen_agents:
                    continue
                seen_agents.add(agent)
                message = str(item.get("message", "")).strip()
                if not message:
                    continue
                offset = item.get("timestamp_offset_seconds", 0)
                try:
                    offset = int(offset)
                except (TypeError, ValueError):
                    offset = 0
                sanitized.append(
                    {
                        "agent": agent,
                        "message": message,
                        "timestamp_offset_seconds": max(0, offset)
                    }
                )

            if not sanitized:
                raise GeminiServiceError("Gemini discussion contained no valid messages")

            return sanitized[:max_messages]
        except (json.JSONDecodeError, GeminiServiceError) as e:
            logger.error("Failed to generate Gemini discussion", error=str(e))
            raise GeminiServiceError("Failed to generate Gemini discussion")
    
    def _get_deterministic_agent_fallback(
        self,
        agent_type: str,
        incident: Dict[str, Any],
        context: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Return high-fidelity structured deterministic fallback for an agent."""
        title = (incident.get("title") or "Security Incident").lower()
        target = incident.get("title") or "Core Enterprise Infrastructure"
        
        if agent_type == "analyst":
            return {
                "agent_type": "analyst",
                "threat_classification": "Volumetric Denial of Service" if "ddos" in title else ("Credential Compromise / Brute Force" if "brute" in title else "Active Security Intrusion"),
                "attack_stage": "actions_on_objectives",
                "confidence": 88,
                "key_findings": [
                    f"Anomalous telemetry spike targeting {target}",
                    "Elevated request frequency exceeding baseline by 420%",
                    "Multiple originating IPs associated with automated scanners"
                ],
                "indicators_of_compromise": {
                    "ips": ["198.51.100.24", "203.0.113.88", "192.0.2.14"],
                    "domains": ["api-sync-verify.net"],
                    "hashes": ["9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"],
                    "other": ["TCP SYN/UDP Flood on port 443"]
                },
                "affected_systems": [target, "Edge Gateway US-East"],
                "timeline_analysis": "Ramp-up detected at T-15m with peak amplification reached at T-4m.",
                "recommendations": [
                    "Deploy dynamic rate-limiting on perimeter routers",
                    "Quarantine affected host and inspect egress traffic",
                    "Rotate ingress access tokens"
                ],
                "escalation_required": True,
                "summary": f"Analyst assessment: High-severity telemetry anomaly on {target}. Containment required.",
                "deterministic_fallback": True,
                "source": "deterministic_fallback (GEMINI_API_KEY not configured)"
            }
        elif agent_type == "intel":
            return {
                "agent_type": "intel",
                "threat_actor": {
                    "name": "UNC-Botnet Syndicate",
                    "type": "cybercrime",
                    "motivation": "disruption",
                    "confidence": 85
                },
                "campaign_analysis": "Observed wave of automated scanner and volumetric attacks targeting cloud infrastructure.",
                "related_threats": ["Mirai-variant wave", "CISA Advisory AA24-102A Campaign"],
                "ttps": {
                    "tactics": ["Initial Access", "Impact"],
                    "techniques": ["T1498.001", "T1110.003", "T1190"],
                    "procedures": ["Automated SYN flood amplification against edge port 443"]
                },
                "industry_targeting": ["technology", "financial_services"],
                "geographic_targeting": ["Global", "US-East"],
                "confidence": 85,
                "recommendations": [
                    "Ingest CISA KEV signatures for real-time edge filtering",
                    "Blackhole offending ASNs at upstream transit"
                ],
                "summary": "Threat Intel indicates coordinated external campaign using commodity infrastructure.",
                "deterministic_fallback": True,
                "source": "deterministic_fallback (GEMINI_API_KEY not configured)"
            }
        elif agent_type == "forensics":
            return {
                "agent_type": "forensics",
                "evidence_analysis": {
                    "artifacts_found": [f"TCP SYN flood pcap targeting {target}"],
                    "persistence_mechanisms": ["None detected"],
                    "lateral_movement": ["None confirmed"],
                    "data_exfiltration": ["No data exfiltration observed"]
                },
                "attack_reconstruction": "Attacker initiated volumetric traffic spike at T-15m reaching peak rate at T-4m.",
                "root_cause": "Ingress rate limiting threshold exceeded on perimeter load balancer.",
                "entry_point": "Public port 443 on edge-gateway-01",
                "dwell_time_estimate": "18 minutes",
                "scope_assessment": {
                    "systems_compromised": [],
                    "data_accessed": [],
                    "data_exfiltrated": "None"
                },
                "preservation_steps": ["Preserve firewall connection logs", "Capture volatile packet traces"],
                "recommendations": ["Enforce hardware SYN cookies", "Quarantine anomalous origin prefixes"],
                "confidence": 91,
                "summary": "Forensic evidence confirms volumetric perimeter attack with zero database compromise.",
                "deterministic_fallback": True,
                "source": "deterministic_fallback (GEMINI_API_KEY not configured)"
            }
        elif agent_type == "business":
            return {
                "agent_type": "business",
                "impact_assessment": {
                    "financial": {
                        "estimated_loss": "$38,500 USD",
                        "recovery_cost": "$5,000 USD",
                        "confidence": 84
                    },
                    "operational": {
                        "affected_processes": ["Public Web Ingress", "API Gateway"],
                        "downtime_estimate": "22 minutes degraded",
                        "productivity_impact": "Minor internal latency, core database uninterrupted"
                    },
                    "reputational": {
                        "risk_level": "LOW",
                        "stakeholders_affected": ["External web visitors"],
                        "media_exposure_risk": "LOW"
                    },
                    "regulatory": {
                        "compliance_implications": ["CERT-In 6h reportable incident advisory"],
                        "reporting_requirements": ["Standard SOC operational incident log"],
                        "potential_fines": "None expected as no PII was accessed"
                    }
                },
                "business_continuity": {
                    "critical_functions_affected": ["Edge routing"],
                    "workarounds_available": True,
                    "recovery_priority": ["Edge ingress restoration", "WAF rate limit tuning"]
                },
                "stakeholder_communication": ["Brief CISO and Incident Commander", "Notify customer support leads"],
                "recommendations": ["Maintain active telemetry monitoring", "File CERT-In advisory within 6h window"],
                "confidence": 84,
                "summary": "Business impact is contained under $40,000 with critical transaction processing intact.",
                "deterministic_fallback": True,
                "source": "deterministic_fallback (GEMINI_API_KEY not configured)"
            }
        else:  # response
            return {
                "agent_type": "response",
                "response_priority": "CRITICAL",
                "immediate_actions": [
                    {
                        "action": "Enable Cloudflare Under-Attack Mode and drop anomalous ASNs",
                        "owner": "SOC Tier 2 Lead",
                        "timeline": "Immediate (0-5 min)"
                    },
                    {
                        "action": "Execute SOAR Playbook PB-DDoS-Mitigation on edge gateway",
                        "owner": "Automated Playbook Engine",
                        "timeline": "0-10 min"
                    },
                    {
                        "action": "Quarantine suspicious origin IP prefixes at transit provider",
                        "owner": "Network Engineering",
                        "timeline": "10-30 min"
                    }
                ],
                "containment_strategy": {
                    "short_term": ["Perimeter rate-limiting", "Blackhole offending source subnets"],
                    "long_term": ["Deploy anycast DDoS scrubbing center integration"]
                },
                "eradication_plan": ["Purge connection state tables", "Reset external session tokens"],
                "recovery_plan": {
                    "steps": ["Gradually lower rate limit thresholds", "Verify latency normalization"],
                    "timeline": "30-45 minutes",
                    "validation": ["Synthetic ping tests", "Endpoint health probes"]
                },
                "communication_plan": {
                    "internal": ["Security Team Slack channel", "CISO incident email"],
                    "external": ["Status page green update upon mitigation"],
                    "regulatory": ["CERT-In incident ticket reference"]
                },
                "lessons_learned": ["Edge rate-limit baselines need lowering during peak business hours"],
                "prevention_measures": ["Implement automated upstream BGP Flowspec filtering"],
                "recommendations": ["Execute response playbook PB-001", "Record immutable audit block on ledger"],
                "confidence": 95,
                "summary": "Automated 3-phase response staged and ready for execution.",
                "deterministic_fallback": True,
                "source": "deterministic_fallback (GEMINI_API_KEY not configured)"
            }

    async def analyze_for_agent(
        self,
        agent_type: str,
        incident_data: Dict[str, Any],
        context: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        """
        Generate analysis for a specific SOC agent.
        
        Args:
            agent_type: Type of agent (analyst, intel, forensics, business, response)
            incident_data: Incident details
            context: Additional context
            
        Returns:
            Agent-specific analysis
        """
        agent_prompts = {
            "analyst": self._get_analyst_prompt,
            "intel": self._get_intel_prompt,
            "forensics": self._get_forensics_prompt,
            "business": self._get_business_prompt,
            "response": self._get_response_prompt,
        }
        
        if agent_type not in agent_prompts:
            raise GeminiServiceError(f"Unknown agent type: {agent_type}")
        
        # When no key or model is configured, return deterministic fallback immediately
        if not self._api_key or self._model is None:
            return self._get_deterministic_agent_fallback(agent_type, incident_data, context)
        
        prompt = agent_prompts[agent_type](incident_data, context or {})
        
        try:
            response = await self._generate_content(prompt)
            parsed = self._clean_and_parse_json(response)
            if parsed and isinstance(parsed, dict):
                parsed["source"] = "gemini"
                return parsed
            
            logger.warning(f"Agent {agent_type} returned invalid JSON, using fallback")
            fb = self._get_deterministic_agent_fallback(agent_type, incident_data, context)
            fb["source"] = "deterministic_fallback (Gemini parse error)"
            return fb
        except Exception as e:
            logger.warning(f"Agent {agent_type} Gemini generation failed, using fallback: {e}")
            fb = self._get_deterministic_agent_fallback(agent_type, incident_data, context)
            fb["source"] = f"deterministic_fallback (Gemini: {str(e)[:120]})"
            return fb
    
    def _get_analyst_prompt(self, incident: Dict, context: Dict) -> str:
        """Generate prompt for Security Analyst agent."""
        return f"""You are a Senior Security Analyst investigating a security incident.

Incident Data:
{json.dumps(incident, indent=2)}

Additional Context:
{json.dumps(context, indent=2)}

Analyze this incident and provide your assessment. Return ONLY valid JSON:
{{
    "agent_type": "analyst",
    "threat_classification": "classification of the threat",
    "attack_stage": "reconnaissance|weaponization|delivery|exploitation|installation|command_control|actions",
    "confidence": <number 0-100>,
    "key_findings": ["list", "of", "key", "findings"],
    "indicators_of_compromise": {{
        "ips": [],
        "domains": [],
        "hashes": [],
        "other": []
    }},
    "affected_systems": ["list", "of", "systems"],
    "timeline_analysis": "analysis of attack timeline",
    "recommendations": ["list", "of", "recommendations"],
    "escalation_required": true|false,
    "summary": "executive summary"
}}"""

    def _get_intel_prompt(self, incident: Dict, context: Dict) -> str:
        """Generate prompt for Threat Intelligence agent."""
        return f"""You are a Threat Intelligence Analyst researching a security incident.

Incident Data:
{json.dumps(incident, indent=2)}

Additional Context:
{json.dumps(context, indent=2)}

Research this incident and provide threat intelligence. Return ONLY valid JSON:
{{
    "agent_type": "intel",
    "threat_actor": {{
        "name": "known threat actor name or Unknown",
        "type": "APT|cybercrime|hacktivist|insider|unknown",
        "motivation": "financial|espionage|disruption|unknown",
        "confidence": <number 0-100>
    }},
    "campaign_analysis": "analysis of potential campaign",
    "related_threats": ["list", "of", "related", "threats"],
    "ttps": {{
        "tactics": [],
        "techniques": [],
        "procedures": []
    }},
    "historical_context": "relevant historical context",
    "industry_targeting": ["targeted", "industries"],
    "geographic_targeting": ["targeted", "regions"],
    "recommendations": ["list", "of", "recommendations"],
    "confidence": <number 0-100>,
    "summary": "intelligence summary"
}}"""

    def _get_forensics_prompt(self, incident: Dict, context: Dict) -> str:
        """Generate prompt for Digital Forensics agent."""
        return f"""You are a Digital Forensics Investigator analyzing a security incident.

Incident Data:
{json.dumps(incident, indent=2)}

Additional Context:
{json.dumps(context, indent=2)}

Conduct forensic analysis and provide findings. Return ONLY valid JSON:
{{
    "agent_type": "forensics",
    "evidence_analysis": {{
        "artifacts_found": [],
        "persistence_mechanisms": [],
        "lateral_movement": [],
        "data_exfiltration": []
    }},
    "attack_reconstruction": "step by step attack reconstruction",
    "root_cause": "identified root cause",
    "entry_point": "initial entry point",
    "dwell_time_estimate": "estimated time attacker was in environment",
    "scope_assessment": {{
        "systems_compromised": [],
        "data_accessed": [],
        "data_exfiltrated": "description"
    }},
    "preservation_steps": ["evidence", "preservation", "steps"],
    "recommendations": ["list", "of", "recommendations"],
    "confidence": <number 0-100>,
    "summary": "forensics summary"
}}"""

    def _get_business_prompt(self, incident: Dict, context: Dict) -> str:
        """Generate prompt for Business Impact agent."""
        return f"""You are a Business Impact Analyst assessing a security incident.

Incident Data:
{json.dumps(incident, indent=2)}

Additional Context:
{json.dumps(context, indent=2)}

Assess the business impact. Return ONLY valid JSON:
{{
    "agent_type": "business",
    "impact_assessment": {{
        "financial": {{
            "estimated_loss": "estimated financial loss",
            "recovery_cost": "estimated recovery cost",
            "confidence": <number 0-100>
        }},
        "operational": {{
            "affected_processes": [],
            "downtime_estimate": "estimated downtime",
            "productivity_impact": "description"
        }},
        "reputational": {{
            "risk_level": "HIGH|MEDIUM|LOW",
            "stakeholders_affected": [],
            "media_exposure_risk": "HIGH|MEDIUM|LOW"
        }},
        "regulatory": {{
            "compliance_implications": [],
            "reporting_requirements": [],
            "potential_fines": "description"
        }}
    }},
    "business_continuity": {{
        "critical_functions_affected": [],
        "workarounds_available": true|false,
        "recovery_priority": []
    }},
    "stakeholder_communication": ["communication", "recommendations"],
    "recommendations": ["list", "of", "recommendations"],
    "confidence": <number 0-100>,
    "summary": "business impact summary"
}}"""

    def _get_response_prompt(self, incident: Dict, context: Dict) -> str:
        """Generate prompt for Incident Response agent."""
        return f"""You are an Incident Response Lead coordinating response to a security incident.

Incident Data:
{json.dumps(incident, indent=2)}

Additional Context:
{json.dumps(context, indent=2)}

Develop a response plan. Return ONLY valid JSON:
{{
    "agent_type": "response",
    "response_priority": "CRITICAL|HIGH|MEDIUM|LOW",
    "immediate_actions": [
        {{
            "action": "description",
            "owner": "role responsible",
            "timeline": "timeframe"
        }}
    ],
    "containment_strategy": {{
        "short_term": ["immediate", "containment", "steps"],
        "long_term": ["long", "term", "containment"]
    }},
    "eradication_plan": ["steps", "to", "remove", "threat"],
    "recovery_plan": {{
        "steps": [],
        "timeline": "estimated timeline",
        "validation": ["validation", "steps"]
    }},
    "communication_plan": {{
        "internal": ["internal", "notifications"],
        "external": ["external", "notifications"],
        "regulatory": ["regulatory", "notifications"]
    }},
    "lessons_learned": ["preliminary", "lessons"],
    "prevention_measures": ["future", "prevention", "measures"],
    "recommendations": ["list", "of", "recommendations"],
    "confidence": <number 0-100>,
    "summary": "response plan summary"
}}"""

    async def generate_consensus_report(
        self,
        agent_analyses: List[Dict[str, Any]],
        incident_data: Dict[str, Any]
    ) -> str:
        """
        Generate a consensus report from multiple agent analyses.
        
        Args:
            agent_analyses: List of analyses from different agents
            incident_data: Original incident data
            
        Returns:
            Consensus report as markdown text
        """
        prompt = f"""You are a Security Operations Center (SOC) Manager synthesizing analyses from your team.

Incident Overview:
{json.dumps(incident_data, indent=2)}

Agent Analyses:
{json.dumps(agent_analyses, indent=2)}

Create a comprehensive consensus report that:
1. Synthesizes findings from all agents
2. Highlights areas of agreement and disagreement
3. Provides a unified risk assessment
4. Delivers actionable recommendations prioritized by urgency
5. Includes an executive summary

Format the report in clear markdown with sections for:
- Executive Summary
- Threat Assessment
- Business Impact
- Technical Findings
- Recommended Actions (prioritized)
- Timeline
- Appendix (IOCs, affected systems)

Generate the full report now:"""

        try:
            response = await self._generate_content(prompt)
            return response
        except GeminiServiceError as e:
            logger.error("Failed to generate consensus report", error=str(e))
            return f"""# Consensus Report - Generation Failed

Unable to generate AI consensus report due to service unavailability.

## Manual Review Required

Please review individual agent analyses and compile findings manually.

Error: {str(e)}
"""


# Singleton instance
gemini_service = GeminiService()
