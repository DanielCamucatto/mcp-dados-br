import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ApiError } from "./http.js";

/** Tool success: pretty JSON for the model plus structured content for clients. */
export function ok(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/** Tool failure as data (isError), so the model can read it and recover. */
export function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Wraps a tool handler so API/validation errors become readable tool errors. */
export function safe<A>(fn: (args: A) => Promise<CallToolResult>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(args);
    } catch (err) {
      if (err instanceof ApiError || err instanceof Error) return fail(err.message);
      return fail("Unexpected error");
    }
  };
}
