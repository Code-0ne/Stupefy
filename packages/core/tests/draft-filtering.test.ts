import { describe, expect, it } from "vitest";
import type { ContentDocument, ContentType, PublicationStatus } from "@stupefy/shared";

import { filterDraftDocuments, shouldIncludeDrafts } from "../src/content/collection.js";

function createDocument(
  slug: string,
  type: ContentType,
  status: PublicationStatus,
): ContentDocument {
  return {
    id: `${type}:${slug}`,
    type,
    title: slug,
    slug,
    source: {
      sourcePath: `content/${type}s/${slug}.md`,
      content: `# ${slug}`,
      metadata: {},
      status,
    },
    generated: {},
  };
}

describe("shouldIncludeDrafts", () => {
  it("excludes drafts by default in production", () => {
    expect(shouldIncludeDrafts()).toBe(false);
    expect(shouldIncludeDrafts({})).toBe(false);
    expect(shouldIncludeDrafts({ includeDrafts: false })).toBe(false);
    expect(shouldIncludeDrafts({ isDev: false })).toBe(false);
    expect(shouldIncludeDrafts({ isDev: false, includeDraftsInDev: true })).toBe(false);
  });

  it("includes drafts in production when includeDrafts is true", () => {
    expect(shouldIncludeDrafts({ includeDrafts: true })).toBe(true);
    expect(shouldIncludeDrafts({ isDev: false, includeDrafts: true })).toBe(true);
  });

  it("excludes drafts by default in development mode", () => {
    expect(shouldIncludeDrafts({ isDev: true })).toBe(false);
    expect(
      shouldIncludeDrafts({
        isDev: true,
        includeDrafts: false,
        includeDraftsInDev: false,
      }),
    ).toBe(false);
  });

  it("includes drafts in development mode when includeDrafts or includeDraftsInDev is true", () => {
    expect(shouldIncludeDrafts({ isDev: true, includeDrafts: true })).toBe(true);
    expect(shouldIncludeDrafts({ isDev: true, includeDraftsInDev: true })).toBe(true);
    expect(
      shouldIncludeDrafts({
        isDev: true,
        includeDrafts: true,
        includeDraftsInDev: true,
      }),
    ).toBe(true);
  });
});

describe("filterDraftDocuments", () => {
  const documents: ContentDocument[] = [
    createDocument("first-post", "post", "published"),
    createDocument("draft-post", "post", "draft"),
    createDocument("about", "page", "published"),
    createDocument("draft-page", "page", "draft"),
    createDocument("second-post", "post", "published"),
  ];

  it("excludes draft posts and pages by default in production", () => {
    const result = filterDraftDocuments(documents);

    expect(result.map((doc) => doc.slug)).toEqual(["first-post", "about", "second-post"]);
  });

  it("excludes drafts in production when includeDrafts is false", () => {
    const result = filterDraftDocuments(documents, {
      includeDrafts: false,
      isDev: false,
    });

    expect(result.map((doc) => doc.slug)).toEqual(["first-post", "about", "second-post"]);
  });

  it("includes draft posts and pages in production when includeDrafts is true", () => {
    const result = filterDraftDocuments(documents, { includeDrafts: true });

    expect(result.map((doc) => doc.slug)).toEqual([
      "first-post",
      "draft-post",
      "about",
      "draft-page",
      "second-post",
    ]);
  });

  it("excludes drafts by default in development mode", () => {
    const result = filterDraftDocuments(documents, { isDev: true });

    expect(result.map((doc) => doc.slug)).toEqual(["first-post", "about", "second-post"]);
  });

  it("includes drafts in development mode when includeDrafts is true", () => {
    const result = filterDraftDocuments(documents, {
      isDev: true,
      includeDrafts: true,
    });

    expect(result.map((doc) => doc.slug)).toEqual([
      "first-post",
      "draft-post",
      "about",
      "draft-page",
      "second-post",
    ]);
  });

  it("includes drafts in development mode when includeDraftsInDev is true", () => {
    const result = filterDraftDocuments(documents, {
      isDev: true,
      includeDraftsInDev: true,
    });

    expect(result.map((doc) => doc.slug)).toEqual([
      "first-post",
      "draft-post",
      "about",
      "draft-page",
      "second-post",
    ]);
  });

  it("preserves input order and does not mutate the input array", () => {
    const snapshot = [...documents];
    const result = filterDraftDocuments(documents, { includeDrafts: false });

    expect(documents).toEqual(snapshot);
    expect(result).not.toBe(documents);
    expect(result.map((doc) => doc.slug)).toEqual(["first-post", "about", "second-post"]);
  });
});
