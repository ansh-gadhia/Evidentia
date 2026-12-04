import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { type MalwareUploadOptions, uploadMalwareSample } from "@/api/malware";
import { useAuth } from "@/lib/auth";
import type {
  AuditLog,
  Case,
  CaseAccessLevel,
  CaseMember,
  CustodyEvent,
  CustomRule,
  Evidence,
  Finding,
  Indicator,
  IntegrationProvider,
  IntegrationStatus,
  Job,
  JobModule,
  KeyInfo,
  LoginEvent,
  MalwareScan,
  MalwareScanSummary,
  ModuleSummary,
  Note,
  PermissionInfo,
  Report,
  Role,
  Severity,
  TimelineEvent,
  TokenResponse,
  User,
  UserDirectoryEntry,
  UserSession,
} from "@/types/api";

// ── Auth ─────────────────────────────────────────────────────────────────--
export function useLogin() {
  const { setTokens, setUser } = useAuth();
  return useMutation({
    mutationFn: async (creds: { email: string; password: string }) => {
      const { data } = await api.post<TokenResponse>("/auth/login", creds);
      setTokens(data.access_token, data.refresh_token);
      const me = await api.get<User>("/auth/me");
      setUser(me.data);
      return me.data;
    },
  });
}

/** Log out: revoke the server-side session, then clear local auth state. The
 *  local clear always runs, even if the network call fails. */
export function useLogout() {
  const { refreshToken, logout } = useAuth();
  return useMutation({
    mutationFn: async () => {
      try {
        if (refreshToken) await api.post("/auth/logout", { refresh_token: refreshToken });
      } finally {
        logout();
      }
    },
  });
}

// ── Sessions & login log ─────────────────────────────────────────────────--
/** All login sessions (admin). */
export function useSessions(params?: { userId?: string; activeOnly?: boolean }) {
  return useQuery({
    queryKey: ["sessions", params ?? null],
    queryFn: async () =>
      (
        await api.get<UserSession[]>("/sessions", {
          params: { user_id: params?.userId, active_only: params?.activeOnly },
        })
      ).data,
    refetchInterval: 15000, // keep active/inactive status reasonably live
  });
}

/** The current user's own sessions. */
export function useMySessions() {
  return useQuery({
    queryKey: ["sessions", "me"],
    queryFn: async () => (await api.get<UserSession[]>("/sessions/me")).data,
  });
}

/** The login log — successful and failed sign-in attempts (admin). */
export function useLoginEvents(failedOnly = false) {
  return useQuery({
    queryKey: ["login-events", failedOnly],
    queryFn: async () =>
      (await api.get<LoginEvent[]>("/sessions/login-events", { params: { failed_only: failedOnly } }))
        .data,
    refetchInterval: 15000,
  });
}

/** Revoke a single session (admin, or the owner's own). */
export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.post<UserSession>(`/sessions/${id}/revoke`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

/** Force-log-out every session of one user (admin). */
export function useRevokeUserSessions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      (await api.post<{ revoked: number }>("/sessions/revoke-all", { user_id: userId })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

// ── Access control: users & roles (admin) ────────────────────────────────--
export interface UserCreateInput {
  email: string;
  password: string;
  full_name?: string | null;
  role_names: string[];
}

export interface UserUpdateInput {
  full_name?: string | null;
  is_active?: boolean;
  role_names?: string[];
  password?: string;
}

export function useUsers() {
  return useQuery({
    queryKey: ["users"],
    queryFn: async () => (await api.get<User[]>("/users")).data,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: UserCreateInput) => (await api.post<User>("/users", p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  const setUser = useAuth((s) => s.setUser);
  const currentId = useAuth((s) => s.user?.id);
  return useMutation({
    mutationFn: async ({ id, ...patch }: UserUpdateInput & { id: string }) =>
      (await api.patch<User>(`/users/${id}`, patch)).data,
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["users"] });
      // Keep the header/nav in sync if an admin edits their own account.
      if (updated.id === currentId) setUser(updated);
    },
  });
}

export function useDeactivateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
}

export function useRoles() {
  return useQuery({
    queryKey: ["roles"],
    queryFn: async () => (await api.get<Role[]>("/roles")).data,
  });
}

export function usePermissionCatalog() {
  return useQuery({
    queryKey: ["permission-catalog"],
    staleTime: Infinity, // static catalog — never changes at runtime
    queryFn: async () => (await api.get<PermissionInfo[]>("/roles/permissions")).data,
  });
}

export function useCreateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { name: string; description?: string | null; permissions: string[] }) =>
      (await api.post<Role>("/roles", p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

export function useUpdateRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...patch
    }: {
      id: string;
      description?: string | null;
      permissions?: string[];
    }) => (await api.patch<Role>(`/roles/${id}`, patch)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

export function useDeleteRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/roles/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["roles"] }),
  });
}

// ── Cases ────────────────────────────────────────────────────────────────--
export function useCases() {
  return useQuery({
    queryKey: ["cases"],
    queryFn: async () => (await api.get<Case[]>("/cases")).data,
  });
}

export function useCase(id: string) {
  return useQuery({
    queryKey: ["cases", id],
    queryFn: async () => (await api.get<Case>(`/cases/${id}`)).data,
    enabled: Boolean(id),
  });
}

export function useCreateCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { title: string; description?: string; classification?: string }) =>
      (await api.post<Case>("/cases", p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cases"] }),
  });
}

export function useDeleteCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/cases/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cases"] }),
  });
}

/** Close (or reopen) a case. Closing marks the investigation complete; reversible. */
export function useSetCaseClosed(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (closed: boolean) =>
      (await api.post<Case>(`/cases/${caseId}/${closed ? "close" : "reopen"}`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cases", caseId] });
      qc.invalidateQueries({ queryKey: ["cases"] });
      qc.invalidateQueries({ queryKey: ["case-summary", caseId] });
    },
  });
}

// ── Case sharing (per-case access control) ───────────────────────────────--
/** Who has access to a case: the owner plus shared collaborators. */
export function useCaseMembers(caseId: string) {
  return useQuery({
    queryKey: ["cases", caseId, "members"],
    queryFn: async () => (await api.get<CaseMember[]>(`/cases/${caseId}/members`)).data,
    enabled: Boolean(caseId),
  });
}

/** Active users as a share-picker source (any authenticated user may read it). */
export function useUserDirectory() {
  return useQuery({
    queryKey: ["user-directory"],
    queryFn: async () => (await api.get<UserDirectoryEntry[]>("/users/directory")).data,
  });
}

/** Share a case with a user (or, if already shared, change their level). */
export function useShareCase(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { user_id: string; access_level: CaseAccessLevel }) =>
      (await api.post<CaseMember>(`/cases/${caseId}/members`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cases", caseId, "members"] }),
  });
}

/** Change an existing collaborator's access level. */
export function useUpdateCaseMember(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { user_id: string; access_level: CaseAccessLevel }) =>
      (
        await api.patch<CaseMember>(`/cases/${caseId}/members/${p.user_id}`, {
          access_level: p.access_level,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cases", caseId, "members"] }),
  });
}

/** Stop sharing a case with a collaborator. */
export function useRemoveCaseMember(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => api.delete(`/cases/${caseId}/members/${userId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cases", caseId, "members"] }),
  });
}

export function useDeleteEvidence(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/evidence/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["evidence", caseId] }),
  });
}

// ── Evidence ─────────────────────────────────────────────────────────────--
export function useEvidence(caseId: string) {
  return useQuery({
    queryKey: ["evidence", caseId],
    queryFn: async () => (await api.get<Evidence[]>(`/cases/${caseId}/evidence`)).data,
    enabled: Boolean(caseId),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((e) => e.status === "verifying" || e.status === "uploading")
        ? 3000
        : false,
  });
}

export function useCustody(evidenceId: string) {
  return useQuery({
    queryKey: ["custody", evidenceId],
    queryFn: async () => (await api.get<CustodyEvent[]>(`/evidence/${evidenceId}/custody`)).data,
    enabled: Boolean(evidenceId),
  });
}

// ── Jobs ─────────────────────────────────────────────────────────────────--
export function useJobs(caseId: string) {
  return useQuery({
    queryKey: ["jobs", caseId],
    queryFn: async () => (await api.get<Job[]>(`/jobs`, { params: { case_id: caseId } })).data,
    enabled: Boolean(caseId),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "queued" || j.status === "running")
        ? 2500
        : false,
  });
}

export function useCreateJob(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      evidence_id: string;
      module: JobModule;
      params?: Record<string, unknown>;
    }) => (await api.post<Job>("/jobs", p)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["jobs", caseId] });
      qc.invalidateQueries({ queryKey: ["findings", caseId] });
    },
  });
}

export function useCancelJob(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (jobId: string) => (await api.post<Job>(`/jobs/${jobId}/cancel`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["jobs", caseId] }),
  });
}

// ── Findings / Indicators / Timeline ─────────────────────────────────────--
export function useFindings(caseId: string, filters?: { severity?: Severity; module?: JobModule }) {
  return useQuery({
    queryKey: ["findings", caseId, filters],
    queryFn: async () =>
      (await api.get<Finding[]>(`/cases/${caseId}/findings`, { params: filters })).data,
    enabled: Boolean(caseId),
  });
}

export function useMyFindings(module: JobModule, category?: string) {
  return useQuery({
    queryKey: ["my-findings", module, category ?? null],
    // Pull a fuller slice (backend caps at 500) so the cross-case module
    // dashboards have real volume to browse. Exact headline totals come from
    // useModuleSummary, which is not capped.
    queryFn: async () =>
      (
        await api.get<Finding[]>(`/me/findings`, {
          params: { module, category: category || undefined, limit: 500 },
        })
      ).data,
  });
}

/** Exact cross-case counts for a module dashboard — accurate regardless of the
 *  /me/findings row cap. Powers the KPI row and priority-signal counts. */
export function useModuleSummary(module: JobModule) {
  return useQuery({
    queryKey: ["module-summary", module],
    queryFn: async () =>
      (await api.get<ModuleSummary>(`/me/module-summary`, { params: { module } })).data,
  });
}

export interface PluginResult {
  rows: Record<string, unknown>[];
  total: number;
  truncated: boolean;
}

export function useRunMemoryPlugin(evidenceId: string | undefined) {
  return useMutation({
    mutationFn: async (p: { plugin: string; pid?: number }) =>
      (
        await api.get<PluginResult>(`/evidence/${evidenceId}/memory-plugin`, {
          params: { plugin: p.plugin, pid: p.pid || undefined },
        })
      ).data,
  });
}

export interface DiskSearchResult {
  path: string;
  inode: string;
  size: number;
  deleted: boolean;
  count: number | null;
  snippet: string | null;
}

export interface DiskSearchResponse {
  results: DiskSearchResult[];
  scanned: number;
  truncated: boolean;
}

export function useDiskSearch(evidenceId: string | undefined) {
  return useMutation({
    mutationFn: async (p: {
      query: string;
      mode: "literal" | "regex";
      scope: "filename" | "content";
      offset?: number | null;
      maxResults?: number;
    }) =>
      (
        await api.get<DiskSearchResponse>(`/evidence/${evidenceId}/search`, {
          params: {
            query: p.query,
            mode: p.mode,
            scope: p.scope,
            offset: p.offset ?? undefined,
            max_results: p.maxResults ?? 500,
          },
        })
      ).data,
  });
}

// ── Network: on-demand Wireshark-style operations ────────────────────────--
export interface PacketRow {
  [field: string]: string;
}
export interface PacketList {
  columns: string[];
  extra: string[];
  rows: PacketRow[];
  total: number;
  truncated: boolean;
}

export function useNetPackets(evidenceId: string | undefined) {
  return useMutation({
    mutationFn: async (p: { filter?: string; columns?: string[]; limit?: number }) =>
      (
        await api.get<PacketList>(`/evidence/${evidenceId}/net/packets`, {
          params: { filter: p.filter || "", columns: p.columns, limit: p.limit ?? 5000 },
          paramsSerializer: { indexes: null }, // repeat ?columns=a&columns=b
        })
      ).data,
  });
}

export interface PacketDetail {
  number: number;
  layers: Record<string, unknown>;
  hex: string;
}
export function usePacketDetail(evidenceId: string | undefined, number: number | null) {
  return useQuery({
    queryKey: ["net-packet", evidenceId, number],
    enabled: Boolean(evidenceId && number !== null),
    staleTime: 5 * 60 * 1000,
    queryFn: async () =>
      (await api.get<PacketDetail>(`/evidence/${evidenceId}/net/packet`, { params: { number } }))
        .data,
  });
}

export interface FollowResult {
  proto: string;
  stream: number;
  node0: string;
  node1: string;
  client_bytes: number;
  server_bytes: number;
  chunks: { dir: "c2s" | "s2c"; text: string; bytes: number }[];
}
export function useFollowStream(evidenceId: string | undefined) {
  return useMutation({
    mutationFn: async (p: { proto: string; stream: number }) =>
      (
        await api.get<FollowResult>(`/evidence/${evidenceId}/net/follow`, {
          params: { proto: p.proto, stream: p.stream },
        })
      ).data,
  });
}

export interface ExportResult {
  proto: string;
  objects: { filename: string; size: number; truncated: boolean; content_b64: string }[];
}
export function useExportObjects(evidenceId: string | undefined) {
  return useMutation({
    mutationFn: async (proto: string) =>
      (await api.get<ExportResult>(`/evidence/${evidenceId}/net/export`, { params: { proto } }))
        .data,
  });
}

export function useCaseSummary(caseId: string) {
  return useQuery({
    queryKey: ["case-summary", caseId],
    enabled: Boolean(caseId),
    queryFn: async () => (await api.get<CaseSummary>(`/cases/${caseId}/summary`)).data,
  });
}

export interface CaseSummary {
  case: { title: string; number: string; status: string };
  evidence: {
    count: number;
    items: {
      label: string;
      type: string;
      format: string;
      size_bytes: number;
      status: string;
      verified: boolean;
    }[];
  };
  jobs: { total: number; by_status: Record<string, number>; by_module: Record<string, number> };
  findings: {
    total: number;
    by_severity: Record<string, number>;
    modules: Record<string, number>;
  };
  disk: {
    filesystems: {
      partition: string;
      fs_type: string;
      total: number;
      user: number;
      deleted: number;
      recycle_bin: number;
    }[];
  };
  sensitive: { files: number; total: number; by_kind: Record<string, number> };
  memory: {
    os: string | null;
    processes: number;
    connections: number;
    services: number;
    suspicious: number;
    plugin_errors: number;
  };
  network: {
    conversations: number;
    dns: number;
    http: number;
    tls: number;
    credentials: number;
    files: number;
  };
  yara: { matches: number };
  iocs: { total: number; by_type: Record<string, number> };
  highlights: { severity: string; category: string; title: string }[];
}

export interface MyStats {
  running_jobs: number;
  critical_findings: number;
  high_findings: number;
}

export function useMyStats() {
  return useQuery({
    queryKey: ["my-stats"],
    queryFn: async () => (await api.get<MyStats>(`/me/stats`)).data,
    refetchInterval: 5000, // keep "running jobs" live while analyses run
  });
}

export function useIndicators(caseId: string) {
  return useQuery({
    queryKey: ["indicators", caseId],
    queryFn: async () => (await api.get<Indicator[]>(`/cases/${caseId}/indicators`)).data,
    enabled: Boolean(caseId),
  });
}

// ── Disk file content (Autopsy-style viewer) ─────────────────────────────--
export interface FileContent {
  size: number;
  truncated: boolean;
  content_b64: string;
}

export function useFileContent(
  evidenceId: string | undefined,
  inode: string | undefined,
  offset: number | null | undefined,
  enabled: boolean,
  name?: string,
) {
  return useQuery({
    queryKey: ["file-content", evidenceId, inode, offset],
    enabled: Boolean(enabled && evidenceId && inode),
    staleTime: 5 * 60 * 1000,
    queryFn: async () =>
      (
        await api.get<FileContent>(`/evidence/${evidenceId}/file`, {
          params: { inode, offset: offset ?? undefined, name, max_bytes: 1048576 },
        })
      ).data,
  });
}

export function useFileMetadata(
  evidenceId: string | undefined,
  inode: string | undefined,
  offset: number | null | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["file-metadata", evidenceId, inode, offset],
    enabled: Boolean(enabled && evidenceId && inode),
    staleTime: 5 * 60 * 1000,
    queryFn: async () =>
      (
        await api.get<{ text: string }>(`/evidence/${evidenceId}/file-metadata`, {
          params: { inode, offset: offset ?? undefined },
        })
      ).data,
  });
}

export function useTimeline(caseId: string) {
  return useQuery({
    queryKey: ["timeline", caseId],
    queryFn: async () => (await api.get<TimelineEvent[]>(`/cases/${caseId}/timeline`)).data,
    enabled: Boolean(caseId),
  });
}

export function useReviewFinding(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; reviewed?: boolean; severity?: Severity }) =>
      (await api.patch<Finding>(`/findings/${p.id}`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["findings", caseId] }),
  });
}

// ── Reports ──────────────────────────────────────────────────────────────--
export function useReports(caseId: string) {
  return useQuery({
    queryKey: ["reports", caseId],
    queryFn: async () => (await api.get<Report[]>(`/cases/${caseId}/reports`)).data.filter(Boolean),
    enabled: Boolean(caseId),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((r) => r.status === "pending" || r.status === "rendering")
        ? 2500
        : false,
  });
}

export function useCreateReport(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      title: string;
      format: string;
      sections: string[];
      finding_ids?: string[];
    }) => (await api.post<Report>(`/cases/${caseId}/reports`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reports", caseId] }),
  });
}

// ── Notes / Audit ────────────────────────────────────────────────────────--
export function useNotes(caseId: string) {
  return useQuery({
    queryKey: ["notes", caseId],
    queryFn: async () => (await api.get<Note[]>(`/cases/${caseId}/notes`)).data,
    enabled: Boolean(caseId),
  });
}

export function useAddNote(caseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) =>
      (await api.post<Note>(`/cases/${caseId}/notes`, { body })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notes", caseId] }),
  });
}

export function useAudit(caseId: string) {
  return useQuery({
    queryKey: ["audit", caseId],
    queryFn: async () => (await api.get<AuditLog[]>(`/cases/${caseId}/audit`)).data,
    enabled: Boolean(caseId),
  });
}

// ── Malware Analysis (standalone module) ─────────────────────────────────--
const malwareInProgress = (s?: string) => s === "uploading" || s === "queued" || s === "running";

export function useMalwareScans() {
  return useQuery({
    queryKey: ["malware-scans"],
    queryFn: async () => (await api.get<MalwareScanSummary[]>("/malware/scans")).data,
    refetchInterval: (q) =>
      (q.state.data ?? []).some((s) => malwareInProgress(s.status)) ? 2000 : false,
  });
}

export function useMalwareScan(id: string | undefined) {
  return useQuery({
    queryKey: ["malware-scan", id],
    enabled: Boolean(id),
    queryFn: async () => (await api.get<MalwareScan>(`/malware/scans/${id}`)).data,
    refetchInterval: (q) => (malwareInProgress(q.state.data?.status) ? 2000 : false),
  });
}

export function useUploadMalwareScan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      file: File;
      options?: MalwareUploadOptions;
      onProgress?: (fraction: number) => void;
    }) => uploadMalwareSample(p.file, p.options ?? {}, p.onProgress),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["malware-scans"] }),
  });
}

export function useDeleteMalwareScan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/malware/scans/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["malware-scans"] }),
  });
}

export interface MalwareReputationOpts {
  enable_reputation?: boolean;
  use_virustotal?: boolean;
  use_malwarebazaar?: boolean;
  enable_capa?: boolean;
}

/** Send one file from a case's disk image to the standalone malware analyzer. */
export function useScanFileForMalware() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      p: {
        evidence_id: string;
        inode: string;
        offset?: number | null;
        name?: string;
      } & MalwareReputationOpts,
    ) =>
      (
        await api.post<MalwareScan>("/malware/scans/from-evidence", {
          evidence_id: p.evidence_id,
          inode: p.inode,
          offset: p.offset ?? null,
          name: p.name,
          enable_reputation: p.enable_reputation ?? false,
          use_virustotal: p.use_virustotal ?? true,
          use_malwarebazaar: p.use_malwarebazaar ?? true,
          enable_capa: p.enable_capa ?? false,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["malware-scans"] }),
  });
}

// ── Integrations / settings ──────────────────────────────────────────────--
export function useIntegrations() {
  return useQuery({
    queryKey: ["integrations"],
    queryFn: async () => (await api.get<IntegrationStatus>("/settings/integrations")).data,
  });
}

export function useAddIntegrationKey(provider: IntegrationProvider) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { alias: string; key: string }) =>
      (await api.post<KeyInfo>(`/settings/integrations/${provider}/keys`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integrations"] }),
  });
}

export function useRemoveIntegrationKey(provider: IntegrationProvider) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/settings/integrations/${provider}/keys/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integrations"] }),
  });
}

// ── YARA rules ───────────────────────────────────────────────────────────--
export function useYaraRules(caseId?: string) {
  return useQuery({
    queryKey: ["yara-rules", caseId ?? "global"],
    queryFn: async () =>
      (await api.get<CustomRule[]>(`/yara/rules`, { params: caseId ? { case_id: caseId } : {} }))
        .data,
  });
}

export function useCreateYaraRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      name: string;
      source: string;
      description?: string;
      case_id?: string;
    }) => (await api.post<CustomRule>(`/yara/rules`, p)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["yara-rules"] }),
  });
}

export function useDeleteYaraRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/yara/rules/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["yara-rules"] }),
  });
}
