/** Small fetch wrapper: timeout, readable errors and an in-memory TTL cache. */

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

const cache = new Map<string, { expires: number; value: unknown }>();

export function clearCache(): void {
  cache.clear();
}

export async function getJson<T>(url: string, opts: { ttlMs?: number; timeoutMs?: number } = {}): Promise<T> {
  const { ttlMs = 5 * 60_000, timeoutMs = 15_000 } = opts;
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "mcp-dados-br" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === "TimeoutError" ? "timed out" : "failed";
    throw new ApiError(`Request to ${new URL(url).host} ${reason}`);
  }
  if (!res.ok) {
    throw new ApiError(`${new URL(url).host} answered HTTP ${res.status}`, res.status);
  }
  const value = (await res.json()) as T;
  if (ttlMs > 0) cache.set(url, { expires: Date.now() + ttlMs, value });
  return value;
}
