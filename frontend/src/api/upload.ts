import { api } from "@/api/client";
import type { Evidence } from "@/types/api";

const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB

// First-segment extension of an EWF set, and a raw/dd split part suffix. Used
// only to derive a sensible format + label client-side; the worker re-resolves
// the authoritative ordering of the set at hash/analysis time.
const EWF_FIRST_RE = /\.(e01|ex01|s01|l01|lx01)$/i;
const SPLIT_PART_RE = /\.(\d{1,4}|[a-z]{2,4})$/i;

export interface UploadMeta {
  label: string;
  evidence_type: string;
  format: string;
}

export interface UploadProgress {
  fraction: number; // 0..1 of the byte-upload phase
  uploadedBytes: number;
  totalBytes: number;
  bytesPerSec: number; // smoothed transfer rate
}

/** Natural order so `.2 < .10 < .100` and `E01 < E02` (backend re-sorts too). */
export function sortSegments(files: File[]): File[] {
  return [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  );
}

/**
 * Decide whether a selection is one image or an ordered fragment set, and derive
 * the logical `format` + a default label (the common stem of the segments).
 */
export function deriveImageMeta(files: File[]): {
  format: string;
  segmented: boolean;
  label: string;
} {
  if (files.length <= 1) {
    const name = files[0]?.name ?? "";
    return { format: (name.split(".").pop() ?? "raw").toLowerCase(), segmented: false, label: name };
  }
  const first = sortSegments(files)[0].name;
  const stem = first.replace(/\.[^.]+$/, "");
  const ewf = first.match(EWF_FIRST_RE);
  // EWF set keeps its first-segment format; a raw/dd split is just "raw".
  return { format: ewf ? ewf[1].toLowerCase() : "raw", segmented: true, label: stem };
}

/** True when the selection looks like an ordered fragment set (EWF/raw split). */
export function looksSegmented(files: File[]): boolean {
  if (files.length < 2) return false;
  return files.every((f) => EWF_FIRST_RE.test(f.name) || SPLIT_PART_RE.test(f.name) || /\.e\d{2}$/i.test(f.name));
}

/**
 * Chunked evidence upload, single file OR an ordered fragment set:
 *   1. POST /cases/{id}/evidence            -> create record (size = sum of parts)
 *   2. PUT  /evidence/{id}/chunk  (xN)       -> stream each part; a segmented
 *      upload tags every chunk with ?segment=<name> so parts land side by side
 *   3. POST /evidence/{id}/complete          -> trigger hashing in the worker
 * `onProgress` reports aggregate fraction + smoothed speed across all parts.
 */
async function uploadParts(
  caseId: string,
  files: File[],
  meta: UploadMeta,
  segmented: boolean,
  onProgress?: (p: UploadProgress) => void,
): Promise<Evidence> {
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const created = await api.post<Evidence>(`/cases/${caseId}/evidence`, {
    ...meta,
    size_bytes: totalBytes,
  });
  const evidenceId = created.data.id;

  // Speed tracking (EWMA-smoothed) across the whole transfer.
  let lastTime = performance.now();
  let lastBytes = 0;
  let speed = 0;
  let uploadedTotal = 0; // bytes fully committed across all prior chunks/parts

  for (const file of files) {
    let offset = 0;
    while (offset < file.size) {
      const end = Math.min(offset + CHUNK_SIZE, file.size);
      const chunkLen = end - offset;
      const slice = file.slice(offset, end);
      const form = new FormData();
      form.append("chunk", slice, file.name);
      const base = uploadedTotal;
      const url = segmented
        ? `/evidence/${evidenceId}/chunk?segment=${encodeURIComponent(file.name)}`
        : `/evidence/${evidenceId}/chunk`;
      await api.put(url, form, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (e) => {
          const uploaded = Math.min(totalBytes, base + e.loaded);
          const now = performance.now();
          const dt = (now - lastTime) / 1000;
          if (dt >= 0.2) {
            const inst = Math.max(0, (uploaded - lastBytes) / dt);
            speed = speed === 0 ? inst : speed * 0.7 + inst * 0.3;
            lastTime = now;
            lastBytes = uploaded;
          }
          onProgress?.({ fraction: uploaded / totalBytes, uploadedBytes: uploaded, totalBytes, bytesPerSec: speed });
        },
      });
      uploadedTotal = base + chunkLen;
      offset = end;
      onProgress?.({
        fraction: uploadedTotal / totalBytes,
        uploadedBytes: uploadedTotal,
        totalBytes,
        bytesPerSec: speed,
      });
    }
  }

  const finalized = await api.post<Evidence>(`/evidence/${evidenceId}/complete`);
  return finalized.data;
}

export function uploadEvidence(
  caseId: string,
  file: File,
  meta: UploadMeta,
  onProgress?: (p: UploadProgress) => void,
): Promise<Evidence> {
  return uploadParts(caseId, [file], meta, false, onProgress);
}

export function uploadEvidenceSegments(
  caseId: string,
  files: File[],
  meta: UploadMeta,
  onProgress?: (p: UploadProgress) => void,
): Promise<Evidence> {
  return uploadParts(caseId, sortSegments(files), meta, true, onProgress);
}
