/** Best-effort guidance reads through the single graph-approved source boundary. */
import { readGraphSource, SourceReadError, type ExpectedSourceStats } from "../source/reader";
import type { CodeGraph } from "../types";
import { splitLines } from "./ground";

/** Read graph files; unavailable revisions/files are skipped for guidance only. */
export async function readSourceLines(
  graph: CodeGraph,
  fileIds: readonly string[],
  expectedStats?: Record<string, ExpectedSourceStats>,
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  for (const fileId of new Set(fileIds)) {
    try {
      result.set(fileId, splitLines(await readGraphSource(graph, fileId, expectedStats)));
    } catch (error) {
      if (!(error instanceof SourceReadError)) throw error;
      // Guidance remains best-effort; the exact source API surfaces this error.
    }
  }
  return result;
}
