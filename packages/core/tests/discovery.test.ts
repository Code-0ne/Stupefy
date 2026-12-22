import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { discoverContentFiles } from "../src/content/discovery.js";

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "stupefy-discovery-"));

  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );

  tempDirs.length = 0;
});

describe("discoverContentFiles", () => {
  it("discovers Markdown files in nested directories", async () => {
    const contentDir = await createTempDir();

    await fs.mkdir(path.join(contentDir, "posts", "tutorials"), {
      recursive: true,
    });
    await fs.writeFile(path.join(contentDir, "posts", "hello.md"), "# Hello");
    await fs.writeFile(path.join(contentDir, "posts", "tutorials", "react.markdown"), "# React");

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual([
      "posts/hello.md",
      "posts/tutorials/react.markdown",
    ]);
  });

  it("discovers both .md and .markdown files", async () => {
    const contentDir = await createTempDir();

    await fs.writeFile(path.join(contentDir, "one.md"), "# One");
    await fs.writeFile(path.join(contentDir, "two.markdown"), "# Two");

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual(["one.md", "two.markdown"]);
  });

  it("ignores non-Markdown files", async () => {
    const contentDir = await createTempDir();

    await fs.writeFile(path.join(contentDir, "post.md"), "# Post");
    await fs.writeFile(path.join(contentDir, "image.png"), "image");
    await fs.writeFile(path.join(contentDir, "data.json"), "{}");

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual(["post.md"]);
  });

  it("ignores hidden files and hidden directories", async () => {
    const contentDir = await createTempDir();

    await fs.mkdir(path.join(contentDir, ".hidden-directory"), {
      recursive: true,
    });
    await fs.writeFile(path.join(contentDir, "visible.md"), "# Visible");
    await fs.writeFile(path.join(contentDir, ".hidden.md"), "# Hidden");
    await fs.writeFile(path.join(contentDir, ".hidden-directory", "secret.md"), "# Secret");

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual(["visible.md"]);
  });

  it("ignores node_modules directories at any depth", async () => {
    const contentDir = await createTempDir();

    await fs.mkdir(path.join(contentDir, "packages", "example", "node_modules", "dependency"), {
      recursive: true,
    });
    await fs.writeFile(path.join(contentDir, "visible.md"), "# Visible");
    await fs.writeFile(
      path.join(contentDir, "packages", "example", "node_modules", "dependency", "readme.md"),
      "# Dependency",
    );

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual(["visible.md"]);
  });

  it("respects custom exclusion patterns", async () => {
    const contentDir = await createTempDir();

    await fs.mkdir(path.join(contentDir, "posts", "drafts"), {
      recursive: true,
    });
    await fs.writeFile(path.join(contentDir, "posts", "published.md"), "# Published");
    await fs.writeFile(path.join(contentDir, "posts", "drafts", "draft.md"), "# Draft");

    const result = await discoverContentFiles({
      contentDir,
      exclude: ["posts/drafts/**"],
    });

    expect(result.map((file) => file.relativePath)).toEqual(["posts/published.md"]);
  });

  it("returns files in deterministic code-point order", async () => {
    const contentDir = await createTempDir();

    for (const filename of ["zebra.md", "apple.md", "mango.md"]) {
      await fs.writeFile(path.join(contentDir, filename), filename);
    }

    const result = await discoverContentFiles({ contentDir });

    expect(result.map((file) => file.relativePath)).toEqual(["apple.md", "mango.md", "zebra.md"]);
  });

  it("returns normalized absolute and relative paths without duplicates", async () => {
    const contentDir = await createTempDir();
    const nestedDir = path.join(contentDir, "posts", "nested");

    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(path.join(nestedDir, "hello.md"), "# Hello");

    const result = await discoverContentFiles({ contentDir });

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      absolutePath: path.resolve(nestedDir, "hello.md"),
      relativePath: "posts/nested/hello.md",
    });
    expect(new Set(result.map((file) => file.relativePath)).size).toBe(result.length);
    expect(result[0]?.relativePath).not.toContain("\\");
  });

  it("returns an empty array when the directory has no Markdown files", async () => {
    const contentDir = await createTempDir();

    await fs.writeFile(path.join(contentDir, "readme.txt"), "Not Markdown");

    await expect(discoverContentFiles({ contentDir })).resolves.toEqual([]);
  });

  it("throws an error naming contentDir when the directory does not exist", async () => {
    const parentDir = await createTempDir();
    const contentDir = path.join(parentDir, "missing");

    await expect(discoverContentFiles({ contentDir })).rejects.toThrow(contentDir);
  });

  it("throws an error naming contentDir when the path is not a directory", async () => {
    const parentDir = await createTempDir();
    const contentDir = path.join(parentDir, "not-a-directory");

    await fs.writeFile(contentDir, "This is a file");

    await expect(discoverContentFiles({ contentDir })).rejects.toThrow(contentDir);
  });
});
