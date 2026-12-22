import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { loadConfig } from "@stupefy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const execFileAsync = promisify(execFile);

const mockConfirm = vi.fn<() => Promise<boolean>>();

vi.mock("@inquirer/prompts", () => ({
  confirm: mockConfirm,
}));

const { initProject, resolveStarterTemplateDir } = await import("../src/commands/init.js");
const { createProgram } = await import("../src/program.js");

const tempDirs: string[] = [];

async function makeTempDir(prefix = "stupefy-cli-init-"): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  mockConfirm.mockReset();
  mockConfirm.mockResolvedValue(false);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe("stupefy init", () => {
  it("resolves templates/starter containing stupefy.config.json", async () => {
    const templateDir = resolveStarterTemplateDir();
    const stats = await fs.stat(path.join(templateDir, "stupefy.config.json"));
    expect(stats.isFile()).toBe(true);
  });

  it("creates a new project directory from templates/starter without a stray pages folder", async () => {
    const workspace = await makeTempDir();
    const logs: string[] = [];

    const result = await initProject("my site", {
      cwd: workspace,
      log: (msg) => logs.push(msg),
    });

    const targetDir = path.join(workspace, "my site");
    expect(result).toEqual({ targetDir, created: true, aborted: false });

    const expectedFiles = [
      "stupefy.config.json",
      "README.md",
      path.join("content", "posts", "hello-world.md"),
      path.join("content", "pages", "about.md"),
      path.join("assets", "style.css"),
    ];
    for (const relPath of expectedFiles) {
      const stat = await fs.stat(path.join(targetDir, relPath));
      expect(stat.isFile(), `Expected ${relPath} to exist`).toBe(true);
    }

    const rootEntries = await fs.readdir(targetDir);
    expect(rootEntries).not.toContain("pages");

    const output = logs.join("\n");
    expect(output).toContain('cd "my site"');
    expect(output).toContain("stupefy dev");
    expect(output).toContain("stupefy build");
  });

  it("initializes in an existing empty directory without prompting", async () => {
    const emptyDir = await makeTempDir();

    const result = await initProject(".", {
      cwd: emptyDir,
      log: () => {},
    });

    expect(result).toEqual({ targetDir: emptyDir, created: true, aborted: false });
    expect(mockConfirm).not.toHaveBeenCalled();
    expect((await fs.stat(path.join(emptyDir, "stupefy.config.json"))).isFile()).toBe(true);
  });

  it("initializes in the current directory when project-name is '.' or omitted", async () => {
    const dirDot = await makeTempDir();
    const dotLogs: string[] = [];
    const dotResult = await initProject(".", {
      cwd: dirDot,
      log: (msg) => dotLogs.push(msg),
    });

    expect(dotResult).toEqual({ targetDir: dirDot, created: true, aborted: false });
    expect((await fs.stat(path.join(dirDot, "stupefy.config.json"))).isFile()).toBe(true);
    expect(dotLogs.join("\n")).not.toContain("cd .");
    expect(dotLogs.join("\n")).toContain("stupefy dev");

    const dirOmitted = await makeTempDir();
    const omittedResult = await initProject(undefined, {
      cwd: dirOmitted,
      log: () => {},
    });

    expect(omittedResult).toEqual({ targetDir: dirOmitted, created: true, aborted: false });
    expect((await fs.stat(path.join(dirOmitted, "content", "pages", "about.md"))).isFile()).toBe(
      true,
    );
  });

  it("generates a stupefy.config.json accepted by @stupefy/core loadConfig", async () => {
    const workspace = await makeTempDir();
    await initProject("valid-site", { cwd: workspace, log: () => {} });

    const projectRoot = path.join(workspace, "valid-site");
    const config = await loadConfig({ projectRoot });

    expect(config.title).toBe("My Stupefy Site");
    expect(config.contentDir).toBe(path.join(projectRoot, "content"));
    expect(config.outputDir).toBe(path.join(projectRoot, "dist"));
    expect(config.assetsDir).toBe(path.join(projectRoot, "assets"));
  });

  it("prompts via @inquirer/prompts on a non-empty directory and aborts cleanly when declined or Ctrl+C pressed", async () => {
    const workspace = await makeTempDir();
    const targetDir = path.join(workspace, "existing-site");
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(path.join(targetDir, "notes.txt"), "keep me");
    await fs.writeFile(path.join(targetDir, "stupefy.config.json"), '{"title":"Custom"}');

    mockConfirm.mockResolvedValueOnce(false);
    const logs: string[] = [];

    const declined = await initProject("existing-site", {
      cwd: workspace,
      log: (msg) => logs.push(msg),
    });

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(declined).toEqual({ targetDir, created: false, aborted: true });
    expect(await fs.readFile(path.join(targetDir, "notes.txt"), "utf-8")).toBe("keep me");
    expect(await fs.readFile(path.join(targetDir, "stupefy.config.json"), "utf-8")).toBe(
      '{"title":"Custom"}',
    );
    await expect(fs.stat(path.join(targetDir, "content"))).rejects.toThrow();
    expect(logs.join("\n")).toContain("cancelled");

    const exitErr = new Error("User force closed the prompt");
    exitErr.name = "ExitPromptError";
    mockConfirm.mockRejectedValueOnce(exitErr);

    const abortedByCtrlC = await initProject("existing-site", {
      cwd: workspace,
      log: () => {},
    });
    expect(abortedByCtrlC).toEqual({ targetDir, created: false, aborted: true });
  });

  it("overwrites template files when confirmation is accepted or --force is passed", async () => {
    const workspace = await makeTempDir();
    const confirmedDir = path.join(workspace, "confirmed-site");
    await fs.mkdir(confirmedDir, { recursive: true });
    await fs.writeFile(path.join(confirmedDir, "stupefy.config.json"), '{"title":"Old"}');
    mockConfirm.mockResolvedValueOnce(true);

    const confirmed = await initProject("confirmed-site", {
      cwd: workspace,
      log: () => {},
    });

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(confirmed.created).toBe(true);
    const config = await loadConfig({ projectRoot: confirmedDir });
    expect(config.title).toBe("My Stupefy Site");

    const forcedDir = path.join(workspace, "forced-site");
    await fs.mkdir(forcedDir, { recursive: true });
    await fs.writeFile(path.join(forcedDir, "existing.txt"), "existing");

    const forced = await initProject("forced-site", {
      cwd: workspace,
      force: true,
      log: () => {},
    });

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(forced.created).toBe(true);
    expect((await fs.stat(path.join(forcedDir, "assets", "style.css"))).isFile()).toBe(true);
  });

  it("handles invalid target paths cleanly with readable errors", async () => {
    const workspace = await makeTempDir();
    const filePath = path.join(workspace, "not-a-dir.txt");
    await fs.writeFile(filePath, "data");

    await expect(initProject("not-a-dir.txt", { cwd: workspace, log: () => {} })).rejects.toThrow(
      /not a directory/i,
    );
    await expect(initProject("   ", { cwd: workspace, log: () => {} })).rejects.toThrow(
      /cannot be empty/i,
    );
    await expect(initProject("bad\0path", { cwd: workspace, log: () => {} })).rejects.toThrow(
      /null characters/i,
    );

    const templateDir = resolveStarterTemplateDir();
    await expect(initProject(templateDir, { cwd: workspace, log: () => {} })).rejects.toThrow(
      /starter template directory/i,
    );
  });

  it("executes init and error handling through the Commander program", async () => {
    const workspace = await makeTempDir();
    const targetDir = path.join(workspace, "cmd-site");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const program = createProgram();
    program.exitOverride();
    const initCmd = program.commands.find((cmd) => cmd.name() === "init");
    expect(initCmd).toBeDefined();

    const helpText = initCmd?.helpInformation() ?? "";
    expect(helpText).toContain("[project-name]");
    expect(helpText).toContain("--force");

    await program.parseAsync(["node", "stupefy", "init", targetDir, "--force"]);
    expect((await fs.stat(path.join(targetDir, "stupefy.config.json"))).isFile()).toBe(true);
    expect(logSpy).toHaveBeenCalled();

    const badFile = path.join(workspace, "file-target");
    await fs.writeFile(badFile, "x");
    const errProgram = createProgram();
    errProgram.exitOverride();
    errProgram.configureOutput({ writeErr: () => {} });

    await expect(errProgram.parseAsync(["node", "stupefy", "init", badFile])).rejects.toThrow(
      /not a directory/i,
    );
  });

  it("resolves templates/starter and executes cleanly from built dist output when present", async () => {
    const distInitPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../dist/commands/init.js",
    );
    const distCliPath = path.resolve(path.dirname(distInitPath), "../index.js");
    if (!existsSync(distInitPath) || !existsSync(distCliPath)) {
      return;
    }

    const distModule = (await import(pathToFileURL(distInitPath).href)) as {
      resolveStarterTemplateDir: () => string;
    };
    expect(distModule.resolveStarterTemplateDir()).toBe(resolveStarterTemplateDir());

    const workspace = await makeTempDir();
    const { stdout: helpOut } = await execFileAsync(
      process.execPath,
      [distCliPath, "init", "--help"],
      {
        cwd: workspace,
      },
    );
    expect(helpOut).toContain("init [options] [project-name]");

    const { stdout: initOut } = await execFileAsync(
      process.execPath,
      [distCliPath, "init", "built-site"],
      { cwd: workspace },
    );
    expect(initOut).toContain("cd built-site");
    expect(
      (
        await fs.stat(path.join(workspace, "built-site", "content", "posts", "hello-world.md"))
      ).isFile(),
    ).toBe(true);
  });
});
