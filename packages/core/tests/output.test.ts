import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { prepareOutputDirectory, writeOutputFile } from "../src/build/output.js";

const tempDirs: string[] = [];

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "stupefy-output-"));
  tempDirs.push(root);

  const projectRoot = path.join(root, "site");
  const contentDir = path.join(projectRoot, "content");
  const assetsDir = path.join(projectRoot, "assets");
  const outputDir = path.join(projectRoot, "dist");

  await fs.mkdir(contentDir, { recursive: true });
  await fs.mkdir(assetsDir);

  return { root, projectRoot, contentDir, assetsDir, outputDir };
}

afterEach(async () => {
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe("output directory management", () => {
  it("creates a missing output directory", async () => {
    const options = await fixture();

    expect(await prepareOutputDirectory(options)).toBe(options.outputDir);
    expect((await fs.stat(options.outputDir)).isDirectory()).toBe(true);
  });

  it("removes stale files and nested directories", async () => {
    const options = await fixture();
    const nested = path.join(options.outputDir, "old");

    await fs.mkdir(nested, { recursive: true });
    await fs.writeFile(path.join(nested, "index.html"), "old");
    await fs.writeFile(path.join(options.outputDir, "stale.txt"), "old");
    await fs.writeFile(path.join(options.contentDir, "post.md"), "source");

    await prepareOutputDirectory(options);

    expect(await fs.readdir(options.outputDir)).toEqual([]);
    expect(await fs.readFile(path.join(options.contentDir, "post.md"), "utf8")).toBe("source");
  });

  it("preserves existing files when clean is false", async () => {
    const options = await fixture();
    await fs.mkdir(options.outputDir);

    const file = path.join(options.outputDir, "keep.txt");
    await fs.writeFile(file, "keep");

    await prepareOutputDirectory({ ...options, clean: false });

    expect(await fs.readFile(file, "utf8")).toBe("keep");
  });

  it("creates missing directories when clean is false", async () => {
    const options = await fixture();

    await prepareOutputDirectory({ ...options, clean: false });

    expect((await fs.stat(options.outputDir)).isDirectory()).toBe(true);
  });

  it("writes nested text and binary files", async () => {
    const options = await fixture();
    await prepareOutputDirectory(options);

    const html = await writeOutputFile(options.outputDir, "posts/index.html", "hello");

    const binary = await writeOutputFile(
      options.outputDir,
      "images/icon.png",
      new Uint8Array([1, 2, 3]),
    );

    expect(await fs.readFile(html, "utf8")).toBe("hello");
    expect([...(await fs.readFile(binary))]).toEqual([1, 2, 3]);
  });

  it.each([
    "../outside.html",
    "nested/../../outside.html",
    "..\\outside.html",
    "/absolute.html",
    "C:\\outside.html",
    "",
    ".",
    "bad\0file",
  ])("rejects unsafe file path %s", async (relativePath) => {
    const options = await fixture();
    await prepareOutputDirectory(options);

    await expect(writeOutputFile(options.outputDir, relativePath, "bad")).rejects.toThrow();
  });

  it("rejects filesystem roots and project ancestors", async () => {
    const options = await fixture();

    for (const outputDir of [options.projectRoot, options.root, path.parse(options.root).root]) {
      await expect(prepareOutputDirectory({ ...options, outputDir })).rejects.toThrow();
    }
  });

  it("rejects content and assets overlaps", async () => {
    const options = await fixture();

    for (const outputDir of [
      options.contentDir,
      options.assetsDir,
      path.join(options.contentDir, "nested"),
      path.join(options.assetsDir, "nested"),
    ]) {
      await expect(prepareOutputDirectory({ ...options, outputDir })).rejects.toThrow();
    }
  });

  it("rejects an output directory containing a source directory", async () => {
    const options = await fixture();

    await expect(
      prepareOutputDirectory({
        ...options,
        contentDir: path.join(options.outputDir, "content"),
      }),
    ).rejects.toThrow();

    await expect(
      prepareOutputDirectory({
        ...options,
        assetsDir: path.join(options.outputDir, "assets"),
      }),
    ).rejects.toThrow();
  });

  it.each(["", "   ", "bad\0folder"])("rejects invalid output directory %s", async (outputDir) => {
    const options = await fixture();

    await expect(prepareOutputDirectory({ ...options, outputDir })).rejects.toThrow();
  });

  it("rejects existing files without overwriting them", async () => {
    const options = await fixture();
    await fs.writeFile(options.outputDir, "keep");

    await expect(prepareOutputDirectory(options)).rejects.toThrow(options.outputDir);

    expect(await fs.readFile(options.outputDir, "utf8")).toBe("keep");
  });

  it("rejects output links pointing to source directories", async () => {
    const options = await fixture();

    await fs.symlink(
      options.contentDir,
      options.outputDir,
      process.platform === "win32" ? "junction" : "dir",
    );

    await expect(prepareOutputDirectory(options)).rejects.toThrow();
  });

  it("rejects writes through links outside outputDir", async () => {
    const options = await fixture();
    await prepareOutputDirectory(options);

    await fs.symlink(
      options.contentDir,
      path.join(options.outputDir, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );

    await expect(writeOutputFile(options.outputDir, "linked/escape.txt", "bad")).rejects.toThrow();

    expect(await fs.readdir(options.contentDir)).toEqual([]);
  });
});
