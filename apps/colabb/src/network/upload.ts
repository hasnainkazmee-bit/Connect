import { ApiError } from "../api";
import { networkApi } from "./client";
import type { NetworkAttachment } from "./types";

const CHUNK = 768 * 1024;
async function retry<T>(work: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (
        attempt >= 2 ||
        (error instanceof ApiError &&
          error.status < 500 &&
          ![408, 429].includes(error.status))
      )
        throw error;
      // Large videos can cross a rate-limit window. Respect the server's reset
      // instead of exhausting retries while the same window is still closed.
      const delay =
        error instanceof ApiError && error.status === 429
          ? Math.max(1000, error.retryAfterMs || 60000) + 250
          : 1000 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
async function dimensions(
  file: File,
): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("video/")) return null;
  const url = URL.createObjectURL(file),
    video = document.createElement("video");
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 4000);
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve({ width: video.videoWidth, height: video.videoHeight });
      };
      video.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      video.src = url;
    });
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
export async function uploadNetworkFile(
  file: File,
  id: string,
  community: string | undefined,
  progress: (value: number) => void,
  personal = false,
) {
  const q = new URLSearchParams({
    name: file.name,
    purpose: "post",
    ...(personal ? { personal: "true" } : {}),
    upload_id: id,
    size_bytes: String(file.size),
    ...(community ? { community_id: community } : {}),
  });
  const size = await dimensions(file);
  if (size?.width && size.height) {
    q.set("width", String(size.width));
    q.set("height", String(size.height));
  }
  const total = Math.ceil(file.size / CHUNK);
  if (total > 1) {
    const saved = await retry(() =>
      networkApi<{ parts: { part: number; size: number }[] }>(
        `/files/chunks?${q}`,
      ),
    );
    const completed = new Set(
      saved.parts
        .filter((p) => p.size === Math.min(CHUNK, file.size - p.part * CHUNK))
        .map((p) => p.part),
    );
    const remaining = Array.from({ length: total }, (_, i) => i).filter(
      (i) => !completed.has(i),
    );
    let cursor = 0,
      failed = false;
    const worker = async () => {
      while (cursor < remaining.length && !failed) {
        const part = remaining[cursor++];
        const query = new URLSearchParams(q);
        query.set("part", String(part));
        query.set("total", String(total));
        try {
          await retry(() =>
            networkApi(`/files/chunks?${query}`, {
              method: "POST",
              headers: { "Content-Type": "application/octet-stream" },
              body: file.slice(part * CHUNK, (part + 1) * CHUNK),
            }),
          );
          completed.add(part);
          progress(Math.round((completed.size / total) * 95));
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    };
    const result = await Promise.allSettled(
      Array.from({ length: Math.min(3, remaining.length) }, worker),
    );
    const failure = result.find((r) => r.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
    q.set("parts", String(total));
  }
  const value = await retry(() =>
    networkApi<{ file: NetworkAttachment }>(`/files?${q}`, {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: total > 1 ? new Blob([], { type: file.type }) : file,
    }),
  );
  progress(100);
  return value;
}
