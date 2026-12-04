import { api } from "@/api/client";

export const MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024; // server hard ceiling

/** Decode base64 → bytes (browser-native, no deps). */
export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface FetchedBytes {
  bytes: Uint8Array;
  size: number;
  truncated: boolean;
}

/** Pull a file's content out of a disk image by inode. */
export async function fetchFileBytes(
  evidenceId: string,
  inode: string,
  offset: number | null | undefined,
  maxBytes: number,
  name?: string,
): Promise<FetchedBytes> {
  const { data } = await api.get<{ size: number; truncated: boolean; content_b64: string }>(
    `/evidence/${evidenceId}/file`,
    { params: { inode, offset: offset ?? undefined, name, max_bytes: maxBytes } },
  );
  return { bytes: b64ToBytes(data.content_b64), size: data.size, truncated: data.truncated };
}

/** Trigger a browser download of raw bytes. */
export function downloadBytes(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "file.bin";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Fetch a file by inode and save it (used by file rows and Recycle Bin recovery). */
export async function downloadFileByInode(
  evidenceId: string,
  inode: string,
  offset: number | null | undefined,
  filename: string,
): Promise<boolean> {
  const { bytes, truncated } = await fetchFileBytes(
    evidenceId, inode, offset, MAX_DOWNLOAD_BYTES, filename,
  );
  downloadBytes(bytes, filename);
  return truncated;
}
