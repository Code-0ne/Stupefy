import { shouldIncludeContent, type ContentDocument } from "@stupefy/shared";

/**
 * Options controlling whether draft content documents are included.
 */
export interface FilterDraftsOptions {
  /**
   * Explicitly include draft documents in any environment.
   * Defaults to `false`.
   */
  includeDrafts?: boolean;
  /**
   * Whether the current run is a development build or server.
   * Defaults to `false` (production mode).
   */
  isDev?: boolean;
  /**
   * Include draft documents when `isDev` is `true`.
   * Ignored in production mode. Defaults to `false`.
   */
  includeDraftsInDev?: boolean;
}

/**
 * Determines whether draft documents should be included based on the environment and options.
 *
 * - In production (`isDev` is `false` or omitted), returns `true` only when `includeDrafts === true`.
 * - In development (`isDev` is `true`), returns `true` when `includeDrafts === true` or `includeDraftsInDev === true`.
 *
 * @param options - Optional draft-filtering flags.
 * @returns `true` if drafts should be included; otherwise `false`.
 */
export function shouldIncludeDrafts(options?: FilterDraftsOptions): boolean {
  if (options?.isDev !== true) {
    return options?.includeDrafts === true;
  }

  return options.includeDrafts === true || options.includeDraftsInDev === true;
}

/**
 * Filters a list of content documents using `shouldIncludeContent` from `@stupefy/shared`.
 *
 * Preserves the original document order and does not mutate the input array.
 *
 * @param documents - Read-only array of content documents to filter.
 * @param options - Optional draft-filtering flags.
 * @returns A new array containing only the documents that should be included.
 */
export function filterDraftDocuments(
  documents: readonly ContentDocument[],
  options?: FilterDraftsOptions,
): ContentDocument[] {
  const includeDrafts = shouldIncludeDrafts(options);

  return documents.filter((doc) => shouldIncludeContent(doc, includeDrafts));
}
