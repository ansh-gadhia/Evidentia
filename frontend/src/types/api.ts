// Hand-authored shared types mirroring the backend schemas. For full coverage,
// generate from OpenAPI: `npm run gen:api` -> src/api/generated/schema.ts.

export type Severity = "info" | "low" | "medium" | "high" | "critical";
export type CaseStatus = "open" | "active" | "on_hold" | "closed" | "archived";
export type JobModule = "network" | "memory" | "disk" | "yara";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type EvidenceStatus = "uploading" | "verifying" | "ready" | "quarantined" | "error";

export interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  is_system: boolean;
  /** Populated only by the role-list endpoint. */
  user_count?: number | null;
}

/** A permission entry from the catalog, used to build the role editor. */
export interface PermissionInfo {
  key: string;
  group: string;
  description: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string | null;
  is_active: boolean;
  is_superuser: boolean;
  roles: Role[];
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

/** The level an owner grants a collaborator when sharing a case. */
export type CaseAccessLevel = "viewer" | "editor";
/** The requesting user's effective access on a case (owner/admin included). */
export type CaseAccessEffective = "admin" | "owner" | "editor" | "viewer";

export interface Case {
  id: string;
  number: string;
  title: string;
  description: string | null;
  classification: string | null;
  status: CaseStatus;
  owner_id: string;
  /** The current user's effective access; set per-request by the API. */
  access?: CaseAccessEffective | null;
  created_at: string;
  updated_at: string;
}

/** A person with access to a case — the owner, or a shared collaborator. */
export interface CaseMember {
  user_id: string;
  email: string;
  full_name: string | null;
  access_level: CaseAccessEffective; // "owner" | "editor" | "viewer"
  is_owner: boolean;
}

/** Minimal identity for pickers (case sharing) — id/email/name only. */
export interface UserDirectoryEntry {
  id: string;
  email: string;
  full_name: string | null;
}

export type SessionStatus = "active" | "inactive" | "logged_out" | "revoked" | "expired";

/** A login session (server-side record behind a token pair). */
export interface UserSession {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string | null;
  ip_address: string | null;
  user_agent: string | null;
  device: string;
  status: SessionStatus;
  is_current: boolean;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

/** A row in the login log — successful or failed sign-in attempt. */
export interface LoginEvent {
  timestamp: string;
  action: string;
  success: boolean;
  email: string | null;
  user_id: string | null;
  ip_address: string | null;
}

export interface Evidence {
  id: string;
  case_id: string;
  label: string;
  evidence_type: string;
  format: string;
  size_bytes: number;
  md5: string | null;
  sha1: string | null;
  sha256: string | null;
  status: EvidenceStatus;
  created_at: string;
}

export interface Job {
  id: string;
  module: JobModule;
  analyzer: string;
  status: JobStatus;
  progress: number;
  error: string | null;
  created_at: string;
}

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  request_id?: string;
  errors?: { field: string; message: string }[];
}

export interface CustodyEvent {
  id: string;
  evidence_id: string;
  action: string;
  actor_id: string;
  note: string | null;
  prev_hash: string | null;
  entry_hash: string;
  created_at: string;
}

export interface Indicator {
  id: string;
  ioc_type: string;
  value: string;
  confidence: number;
}

export interface Finding {
  id: string;
  job_id: string;
  case_id: string;
  category: string;
  title: string;
  description: string | null;
  severity: Severity;
  data: Record<string, unknown>;
  reviewed: boolean;
  indicators: Indicator[];
  created_at: string;
}

export interface TimelineEvent {
  timestamp: string;
  source: string;
  title: string;
  severity: Severity;
  finding_id: string;
}

/** Exact cross-case aggregates for a module dashboard (GET /me/module-summary). */
export interface ModuleSummary {
  module: JobModule;
  cases: number;
  total: number;
  by_category: Record<string, number>;
  severity_by_category: Record<string, Partial<Record<Severity, number>>>;
  indicators: number;
}

export type ReportFormat = "pdf" | "html" | "json";
export type ReportStatus = "pending" | "rendering" | "ready" | "failed";

export interface Report {
  id: string;
  case_id: string;
  title: string;
  format: ReportFormat;
  status: ReportStatus;
  storage_uri: string | null;
  created_at: string;
}

export interface CustomRule {
  id: string;
  name: string;
  description: string | null;
  source: string;
  enabled: boolean;
  case_id: string | null;
  created_by: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  resource_label: string | null;
  ip_address: string | null;
  extra: Record<string, unknown>;
  created_at: string;
}

export interface FileEntry {
  path: string;
  name: string;
  type: "dir" | "file";
  size: number;
  inode: string;
  mode?: string | null;
  uid?: string | null;
  gid?: string | null;
  deleted: boolean;
  system: boolean;
  atime: string | null;
  mtime: string | null;
  ctime: string | null;
  crtime: string | null;
}

export interface Note {
  id: string;
  case_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface KeyInfo {
  id: string;
  alias: string;
  hint: string;
}

export type IntegrationProvider = "virustotal" | "malwarebazaar";

export interface IntegrationStatus {
  virustotal_keys: KeyInfo[];
  malwarebazaar_keys: KeyInfo[];
}

// ── Malware Analysis (standalone module) ───────────────────────────────────
export type MalwareScanStatus = "uploading" | "queued" | "running" | "succeeded" | "failed";
export type RiskBand = "clean" | "low" | "suspicious" | "malicious";

export interface MalwareScanSummary {
  id: string;
  filename: string;
  size_bytes: number;
  md5: string | null;
  sha1: string | null;
  sha256: string | null;
  detected_format: string | null;
  status: MalwareScanStatus;
  risk_score: number | null;
  risk_band: RiskBand | null;
  yara_count: number;
  ioc_count: number;
  source: "upload" | "disk";
  case_id: string | null;
  evidence_id: string | null;
  source_ref: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface MalwareScan extends MalwareScanSummary {
  options: Record<string, unknown>;
  report: MalwareReport | null;
  report_markdown: string | null;
}

// Mirrors worker/malware/schema.py MalwareReport.to_dict() (snake_case keys).
export interface MalwareReport {
  metadata: {
    analyzer_version: string;
    schema_version: string;
    input_name: string | null;
    input_path: string | null;
    started_at: string | null;
    finished_at: string | null;
    duration_ms: number | null;
    truncated: boolean;
    errors: string[];
    warnings: string[];
  };
  identity: {
    size_bytes: number;
    md5: string | null;
    sha1: string | null;
    sha256: string | null;
    tlsh: string | null;
    ssdeep: string | null;
    magic_type: string | null;
    mime_type: string | null;
    extension: string | null;
    detected_format: string;
    extension_mismatch: boolean;
    extension_mismatch_detail: string | null;
  };
  entropy: {
    overall: number;
    packed_hint: boolean;
    sections: { name: string; entropy: number; size: number; suspicious: boolean }[];
  };
  strings: {
    ascii_count: number;
    utf16_count: number;
    interesting: { value: string; category: string; encoding: string }[];
  };
  yara: {
    rule: string;
    namespace: string;
    tags: string[];
    meta: Record<string, unknown>;
    matched_strings: string[];
    severity: Severity;
  }[];
  pe: PeInfo | null;
  elf: ElfInfo | null;
  office: OfficeInfo | null;
  pdf: PdfInfo | null;
  capabilities: { name: string; namespace: string; attack: string[]; mbc: string[] }[];
  iocs: {
    domains: string[];
    ipv4: string[];
    ipv6: string[];
    urls: string[];
    emails: string[];
    paths: string[];
    registry: string[];
    mutexes: string[];
  };
  reputation: {
    source: string;
    found: boolean;
    detections: string | null;
    link: string | null;
    error: string | null;
  }[];
  risk: {
    score: number;
    band: RiskBand;
    contributions: { source: string; reason: string; weight: number; severity: Severity }[];
  };
}

export interface PeSection {
  name: string;
  virtual_address: number;
  virtual_size: number;
  raw_size: number;
  entropy: number;
  characteristics: number;
  suspicious: boolean;
}

export interface PeInfo {
  machine: string | null;
  timestamp: string | null;
  subsystem: string | null;
  is_dll: boolean;
  imphash: string | null;
  entrypoint: number;
  sections: PeSection[];
  imports: { dll: string; functions: string[] }[];
  exports: string[];
  resource_count: number;
  overlay_offset: number | null;
  overlay_size: number;
  has_authenticode: boolean;
  has_tls_callbacks: boolean;
  suspicious_imports: string[];
  packer_hints: string[];
  anomalies: string[];
}

export interface ElfInfo {
  machine: string | null;
  elf_type: string | null;
  entry: number;
  interpreter: string | null;
  is_stripped: boolean;
  is_pie: boolean;
  needed: string[];
  rpath: string[];
  runpath: string[];
  sections: string[];
  segments: string[];
  symbols_sample: string[];
  anomalies: string[];
}

export interface OfficeInfo {
  container: string | null;
  has_macros: boolean;
  macro_streams: string[];
  auto_exec: string[];
  suspicious_keywords: string[];
  iocs_in_macros: string[];
  has_dde: boolean;
  embedded_objects: number;
  external_relationships: string[];
  anomalies: string[];
}

export interface PdfInfo {
  version: string | null;
  object_count: number;
  stream_count: number;
  has_javascript: boolean;
  javascript_count: number;
  has_openaction: boolean;
  has_additional_actions: boolean;
  has_launch: boolean;
  embedded_file_count: number;
  uri_count: number;
  keyword_counts: Record<string, number>;
  name_obfuscation: boolean;
  anomalies: string[];
}
