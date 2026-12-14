// VeilID Guard — TEE Guardrail Contract (Rust → WASM)
// Compiled with `cargo build --target wasm32-unknown-unknown`
// Registered via `tenant.contracts.register()` inside Terminal 3 Network enclave.
//
// This contract enforces:
//   1. Valid delegated DID + required claim attribute
//   2. Allowlisted target domain
//   3. Secret placeholder injection inside the TEE (raw values never exposed to LLM)

use std::collections::HashSet;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PolicyDecision {
    Allow,
    Deny { reason: String },
}

pub struct GuardrailConfig {
    pub allowlisted_domains: HashSet<String>,
    pub required_claim: Option<String>,
}

impl GuardrailConfig {
    pub fn new() -> Self {
        let mut domains = HashSet::new();
        domains.insert("api.openai.com".to_string());
        domains.insert("api.anthropic.com".to_string());
        Self {
            allowlisted_domains: domains,
            required_claim: Some("agent:verified".to_string()),
        }
    }

    pub fn evaluate(&self, did: &str, domain: &str, claims: &[String]) -> PolicyDecision {
        // 1. Delegated DID must be present and non-empty
        if did.is_empty() {
            return PolicyDecision::Deny { reason: "missing_delegated_did".to_string() };
        }

        // 2. Required claim attribute (selective-disclosure identity)
        if let Some(req) = &self.required_claim {
            if !claims.iter().any(|c| c == req) {
                return PolicyDecision::Deny { reason: "missing_required_claim".to_string() };
            }
        }

        // 3. Allowlisted target domain
        if !self.allowlisted_domains.contains(domain) {
            return PolicyDecision::Deny { reason: "domain_not_allowlisted".to_string() };
        }

        PolicyDecision::Allow
    }

    /// Inject secrets into placeholders inside the TEE only — raw values never leave the enclave.
    pub fn resolve_placeholders(&self, text: &str, secrets: &[(&str, &str)]) -> String {
        let mut out = text.to_string();
        for (placeholder, secret) in secrets {
            out = out.replace(placeholder, secret);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlisted_domain_passes() {
        let cfg = GuardrailConfig::new();
        assert!(matches!(
            cfg.evaluate("did:t3n:abc", "api.openai.com", &["agent:verified".to_string()]),
            PolicyDecision::Allow
        ));
    }

    #[test]
    fn blocked_domain_denied() {
        let cfg = GuardrailConfig::new();
        assert!(matches!(
            cfg.evaluate("did:t3n:abc", "api.evil.example", &["agent:verified".to_string()]),
            PolicyDecision::Deny { .. }
        ));
    }

    #[test]
    fn missing_claim_denied() {
        let cfg = GuardrailConfig::new();
        assert!(matches!(
            cfg.evaluate("did:t3n:abc", "api.openai.com", &[]),
            PolicyDecision::Deny { .. }
        ));
    }
}
