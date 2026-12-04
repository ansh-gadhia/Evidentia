// Shared metadata for sensitive-data categories (PII / secrets / IOCs) produced
// by the disk content scanner. Centralised here so the Disk browser, the
// dedicated Sensitive panel, and the Summary tab all agree on labels & colours.

export const SENSITIVE_LABEL: Record<string, string> = {
  aadhaar: "Aadhaar",
  credit_card: "Payment card",
  pan: "PAN",
  passport_in: "Passport",
  ssn_us: "SSN",
  ifsc: "IFSC",
  private_key: "Private key",
  aws_key: "AWS key",
  google_api: "Google API key",
  slack_token: "Slack token",
  jwt: "JWT",
  secret_assignment: "Credential",
  email: "Email",
  phone_in: "Phone",
  ipv4: "IP",
  url: "URL",
  crypto_eth: "ETH address",
  crypto_btc: "BTC address",
};

// Tailwind colour tone per category — the more sensitive, the louder.
export const SENSITIVE_TONE: Record<string, string> = {
  aadhaar: "bg-severity-high/15 text-severity-high border-severity-high/30",
  credit_card: "bg-severity-high/15 text-severity-high border-severity-high/30",
  pan: "bg-severity-high/15 text-severity-high border-severity-high/30",
  private_key: "bg-severity-critical/15 text-severity-critical border-severity-critical/30",
  aws_key: "bg-severity-critical/15 text-severity-critical border-severity-critical/30",
  google_api: "bg-severity-high/15 text-severity-high border-severity-high/30",
  slack_token: "bg-severity-high/15 text-severity-high border-severity-high/30",
  secret_assignment: "bg-severity-high/15 text-severity-high border-severity-high/30",
  jwt: "bg-severity-medium/15 text-severity-medium border-severity-medium/30",
  passport_in: "bg-severity-medium/15 text-severity-medium border-severity-medium/30",
  ssn_us: "bg-severity-medium/15 text-severity-medium border-severity-medium/30",
  crypto_eth: "bg-severity-medium/15 text-severity-medium border-severity-medium/30",
  crypto_btc: "bg-severity-medium/15 text-severity-medium border-severity-medium/30",
};
export const SENSITIVE_TONE_DEFAULT = "bg-muted text-muted-foreground border-border";

export function sensitiveLabel(kind: string): string {
  return SENSITIVE_LABEL[kind] ?? kind;
}

/** "Aadhaar ×2, Email ×1" — for a {kind: count} index (e.g. tooltips). */
export function sensitiveSummary(idx?: Record<string, number>): string {
  if (!idx) return "";
  return Object.entries(idx)
    .map(([k, n]) => `${sensitiveLabel(k)} ×${n}`)
    .join(", ");
}
