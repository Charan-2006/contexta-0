"""
Contexta Backend - Business-Weighted Vulnerability Score (BWVS) Calculator

This module implements the BWVS scoring algorithm that weighs vulnerabilities
based on both technical severity and business context.

BWVS Formula:
=============
BWVS = (
    CVSS_Score           × 0.20 +
    Exploit_Activity     × 0.20 +
    Exposure_Level       × 0.15 +
    Asset_Criticality    × 0.20 +
    Business_Impact      × 0.15 +
    AI_Relevance_Score   × 0.10
) × 10

Final score range: 0-100

Factor Definitions:
==================

CVSS_Score (0-10):
    Direct from CVE feed CVSS v3 base score.

Exploit_Activity (0-10):
    | Condition            | Score |
    |---------------------|-------|
    | Public exploit      | 10    |
    | GitHub PoC          | 8     |
    | Threat reports      | 6     |
    | No evidence         | 2     |

Exposure_Level (0-10):
    | Asset Type          | Score |
    |---------------------|-------|
    | Internet-facing     | 10    |
    | VPN                 | 7     |
    | Internal            | 4     |
    | Isolated            | 1     |

Asset_Criticality (0-10):
    | Role                | Score |
    |---------------------|-------|
    | Payment/Payroll     | 10    |
    | Core backend        | 8     |
    | CRM/HR              | 6     |
    | Dev/Test            | 3     |

Business_Impact (0-10):
    | Loss / Day (₹)      | Score |
    |---------------------|-------|
    | > ₹10L              | 10    |
    | ₹5-10L              | 8     |
    | ₹1-5L               | 6     |
    | < ₹1L               | 3     |

AI_Relevance_Score (0-10):
    Converted from Gemini relevance percentage:
    | %                   | Score |
    |---------------------|-------|
    | 90-100              | 10    |
    | 75-89               | 8     |
    | 50-74               | 6     |
    | 25-49               | 4     |
    | <25                 | 2     |
"""

from dataclasses import dataclass, field
from typing import Dict, Any, Optional, Union
import structlog

logger = structlog.get_logger()


@dataclass
class BWVSInput:
    """Input parameters for BWVS calculation."""
    cvss_score: float = 0.0
    exploit_available: bool = False
    exposure_level: str = "internal"
    asset_criticality: str = "medium"
    business_impact: str = "moderate"
    ai_relevance_score: float = 0.5

    def __post_init__(self):
        # Validate CVSS score bounds
        if not (0.0 <= self.cvss_score <= 10.0):
            raise ValueError(f"CVSS score must be between 0.0 and 10.0, got {self.cvss_score}")


class BWVSResult(dict):
    """
    BWVS calculation result supporting both dictionary indexing and property access.
    """
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.__dict__ = self

    @property
    def bwvs_score(self) -> float:
        return self.get("final_bwvs", 0.0)

    @property
    def risk_level(self) -> str:
        score = self.bwvs_score
        if score >= 80.0:
            return "critical"
        elif score >= 60.0:
            return "high"
        elif score >= 40.0:
            return "medium"
        return "low"


@dataclass
class BWVSWeights:
    """
    Configurable weights for BWVS calculation.
    
    Default weights sum to 1.0 for proper scaling.
    """
    cvss: float = 0.20
    exploit_activity: float = 0.20
    exposure_level: float = 0.15
    asset_criticality: float = 0.20
    business_impact: float = 0.15
    ai_relevance: float = 0.10
    
    def validate(self) -> bool:
        """Validate that weights sum to 1.0."""
        total = (
            self.cvss +
            self.exploit_activity +
            self.exposure_level +
            self.asset_criticality +
            self.business_impact +
            self.ai_relevance
        )
        return abs(total - 1.0) < 0.001


class BWVSCalculator:
    """
    Business-Weighted Vulnerability Score Calculator.
    
    Calculates risk scores by combining technical vulnerability data
    with business context and AI-derived relevance.
    """
    
    # Weight constants for testing and configuration
    WEIGHT_CVSS = 0.20
    WEIGHT_EXPLOIT = 0.20
    WEIGHT_EXPOSURE = 0.15
    WEIGHT_ASSET_CRIT = 0.20
    WEIGHT_BUSINESS = 0.15
    WEIGHT_AI_RELEVANCE = 0.10

    # Scoring constants
    EXPLOIT_SCORES = {
        "public_exploit": 10,
        "github_poc": 8,
        "threat_reports": 6,
        "no_evidence": 2
    }
    
    EXPOSURE_SCORES = {
        "internet_facing": 10,
        "dmz": 8,
        "internal_broad": 5,
        "internal": 4,
        "internal_segmented": 2,
        "isolated": 1
    }
    
    CRITICALITY_SCORES = {
        "critical": 10,
        "payment_payroll": 10,
        "high": 8,
        "core_backend": 8,
        "medium": 5,
        "crm_hr": 6,
        "low": 1,
        "dev_test": 3
    }
    
    BUSINESS_IMPACT_SCORES = {
        "catastrophic": 10,
        "major": 7,
        "moderate": 4,
        "minor": 2,
        "minimal": 1
    }
    
    BUSINESS_IMPACT_THRESHOLDS = [
        (10.0, 10),  # > 10 Lakhs = 10
        (5.0, 8),    # 5-10 Lakhs = 8
        (1.0, 6),    # 1-5 Lakhs = 6
        (0.0, 3)     # < 1 Lakh = 3
    ]
    
    AI_RELEVANCE_THRESHOLDS = [
        (90, 10),  # 90-100% = 10
        (75, 8),   # 75-89% = 8
        (50, 6),   # 50-74% = 6
        (25, 4),   # 25-49% = 4
        (0, 2)     # <25% = 2
    ]
    
    def __init__(self, weights: Optional[BWVSWeights] = None):
        """
        Initialize calculator with optional custom weights.
        """
        self.weights = weights or BWVSWeights(
            cvss=self.WEIGHT_CVSS,
            exploit_activity=self.WEIGHT_EXPLOIT,
            exposure_level=self.WEIGHT_EXPOSURE,
            asset_criticality=self.WEIGHT_ASSET_CRIT,
            business_impact=self.WEIGHT_BUSINESS,
            ai_relevance=self.WEIGHT_AI_RELEVANCE
        )
        if not self.weights.validate():
            logger.warning("BWVS weights do not sum to 1.0")
    
    def calculate(
        self,
        input_or_cvss: Any = None,
        exploit_activity_score: Optional[int] = None,
        exposure_score: Optional[int] = None,
        criticality_score: Optional[int] = None,
        business_impact_score: Optional[int] = None,
        ai_relevance_percentage: Optional[float] = None,
        **kwargs
    ) -> BWVSResult:
        """
        Calculate the Business-Weighted Vulnerability Score.
        Supports both BWVSInput object and separate scalar parameters.
        """
        if isinstance(input_or_cvss, BWVSInput):
            cvss_score = input_or_cvss.cvss_score
            exploit_activity_score = 10 if input_or_cvss.exploit_available else 0
            exposure_score = self.EXPOSURE_SCORES.get(input_or_cvss.exposure_level.lower(), 4)
            criticality_score = self.CRITICALITY_SCORES.get(input_or_cvss.asset_criticality.lower(), 5)
            business_impact_score = self.BUSINESS_IMPACT_SCORES.get(input_or_cvss.business_impact.lower(), 4)
            ai_score = input_or_cvss.ai_relevance_score
            ai_relevance_percentage = (ai_score * 100) if ai_score <= 1.0 else ai_score
        else:
            cvss_score = float(input_or_cvss) if input_or_cvss is not None else kwargs.get("cvss_score", 0.0)
            exploit_activity_score = exploit_activity_score if exploit_activity_score is not None else kwargs.get("exploit_activity_score", 0)
            exposure_score = exposure_score if exposure_score is not None else kwargs.get("exposure_score", 0)
            criticality_score = criticality_score if criticality_score is not None else kwargs.get("criticality_score", 0)
            business_impact_score = business_impact_score if business_impact_score is not None else kwargs.get("business_impact_score", 0)
            ai_relevance_percentage = ai_relevance_percentage if ai_relevance_percentage is not None else kwargs.get("ai_relevance_percentage", 0.0)

        # Validate and clamp inputs to valid ranges
        cvss_score = self._clamp(cvss_score, 0, 10)
        exploit_activity_score = self._clamp(exploit_activity_score, 0, 10)
        exposure_score = self._clamp(exposure_score, 0, 10)
        criticality_score = self._clamp(criticality_score, 0, 10)
        business_impact_score = self._clamp(business_impact_score, 0, 10)
        
        # Convert AI relevance percentage to 0-10 score
        ai_relevance_score = self._convert_ai_relevance(ai_relevance_percentage)
        
        # Calculate weighted sum
        weighted_sum = (
            cvss_score * self.weights.cvss +
            exploit_activity_score * self.weights.exploit_activity +
            exposure_score * self.weights.exposure_level +
            criticality_score * self.weights.asset_criticality +
            business_impact_score * self.weights.business_impact +
            ai_relevance_score * self.weights.ai_relevance
        )
        
        # Scale to 0-100
        final_bwvs = round(weighted_sum * 10, 2)
        
        result = BWVSResult({
            "cvss_score": cvss_score,
            "exploit_activity": exploit_activity_score,
            "exposure_level": exposure_score,
            "asset_criticality": criticality_score,
            "business_impact": business_impact_score,
            "ai_relevance": ai_relevance_score,
            "ai_relevance_percentage": ai_relevance_percentage,
            "final_bwvs": final_bwvs,
            "weights_used": {
                "cvss": self.weights.cvss,
                "exploit_activity": self.weights.exploit_activity,
                "exposure_level": self.weights.exposure_level,
                "asset_criticality": self.weights.asset_criticality,
                "business_impact": self.weights.business_impact,
                "ai_relevance": self.weights.ai_relevance
            }
        })
        
        logger.debug("Calculated BWVS", **result)
        return result
    
    def _clamp(self, value: float, min_val: float, max_val: float) -> float:
        """Clamp a value to a range."""
        return max(min_val, min(max_val, value))
    
    def _convert_ai_relevance(self, percentage: float) -> int:
        """
        Convert AI relevance percentage to 0-10 score.
        
        Args:
            percentage: AI relevance (0-100)
            
        Returns:
            Score (0-10)
        """
        percentage = self._clamp(percentage, 0, 100)
        
        for threshold, score in self.AI_RELEVANCE_THRESHOLDS:
            if percentage >= threshold:
                return score
        return 2  # Default minimum
    
    @classmethod
    def get_exploit_score(cls, exploit_info: Dict[str, Any]) -> int:
        """
        Determine exploit activity score from exploit information.
        
        Args:
            exploit_info: Dictionary with exploit details
            
        Returns:
            Exploit activity score (0-10)
        """
        sources = exploit_info.get("sources", [])
        cisa_kev = exploit_info.get("cisa_kev", False)
        has_exploit = exploit_info.get("has_exploit", False)
        
        # Check for CISA KEV or public exploit databases
        if cisa_kev or "exploit-db" in sources or "metasploit" in sources:
            return cls.EXPLOIT_SCORES["public_exploit"]
        
        # Check for GitHub PoC
        if "github" in sources:
            return cls.EXPLOIT_SCORES["github_poc"]
        
        # Check for any exploit evidence
        if has_exploit or len(sources) > 0:
            return cls.EXPLOIT_SCORES["threat_reports"]
        
        return cls.EXPLOIT_SCORES["no_evidence"]
    
    @classmethod
    def get_exposure_score(cls, exposure_level: str) -> int:
        """
        Get exposure score from exposure level string.
        
        Args:
            exposure_level: Exposure level enum value
            
        Returns:
            Exposure score (0-10)
        """
        level_map = {
            "internet_facing": cls.EXPOSURE_SCORES["internet_facing"],
            "vpn": cls.EXPOSURE_SCORES["vpn"],
            "internal": cls.EXPOSURE_SCORES["internal"],
            "isolated": cls.EXPOSURE_SCORES["isolated"],
        }
        return level_map.get(exposure_level.lower(), cls.EXPOSURE_SCORES["internal"])
    
    @classmethod
    def get_criticality_score(cls, criticality: str) -> int:
        """
        Get criticality score from criticality string.
        
        Args:
            criticality: Criticality enum value
            
        Returns:
            Criticality score (0-10)
        """
        crit_map = {
            "payment_payroll": cls.CRITICALITY_SCORES["payment_payroll"],
            "core_backend": cls.CRITICALITY_SCORES["core_backend"],
            "crm_hr": cls.CRITICALITY_SCORES["crm_hr"],
            "dev_test": cls.CRITICALITY_SCORES["dev_test"],
        }
        return crit_map.get(criticality.lower(), cls.CRITICALITY_SCORES["dev_test"])
    
    @classmethod
    def get_business_impact_score(cls, daily_revenue_lakhs: float) -> int:
        """
        Get business impact score from daily revenue impact.
        
        Args:
            daily_revenue_lakhs: Daily revenue impact in INR Lakhs
            
        Returns:
            Business impact score (0-10)
        """
        for threshold, score in cls.BUSINESS_IMPACT_THRESHOLDS:
            if daily_revenue_lakhs > threshold:
                return score
        return 3  # Default minimum
    
    def calculate_from_models(
        self,
        cve_data: Dict[str, Any],
        asset_data: Dict[str, Any],
        ai_relevance: float
    ) -> Dict[str, Any]:
        """
        Calculate BWVS from CVE and Asset model data.
        
        Args:
            cve_data: CVE model dictionary
            asset_data: Asset model dictionary
            ai_relevance: AI relevance percentage
            
        Returns:
            BWVS calculation result
        """
        # Extract CVSS score
        cvss_score = cve_data.get("cvss_score", 5.0)
        
        # Calculate exploit activity score
        exploit_score = self.get_exploit_score({
            "sources": cve_data.get("exploit_sources", []),
            "cisa_kev": cve_data.get("cisa_kev", False),
            "has_exploit": cve_data.get("has_exploit", False)
        })
        
        # Get asset scores
        exposure_score = self.get_exposure_score(
            asset_data.get("exposure_level", "internal")
        )
        criticality_score = self.get_criticality_score(
            asset_data.get("criticality", "dev_test")
        )
        business_impact_score = self.get_business_impact_score(
            asset_data.get("daily_revenue_impact", 0)
        )
        
        return self.calculate(
            cvss_score=cvss_score,
            exploit_activity_score=exploit_score,
            exposure_score=exposure_score,
            criticality_score=criticality_score,
            business_impact_score=business_impact_score,
            ai_relevance_percentage=ai_relevance
        )
    
    def get_severity_label(self, bwvs_score: float) -> str:
        """
        Get severity label from BWVS score.
        
        Args:
            bwvs_score: BWVS score (0-100)
            
        Returns:
            Severity label
        """
        if bwvs_score >= 80:
            return "CRITICAL"
        elif bwvs_score >= 60:
            return "HIGH"
        elif bwvs_score >= 40:
            return "MEDIUM"
        elif bwvs_score >= 20:
            return "LOW"
        else:
            return "INFO"
