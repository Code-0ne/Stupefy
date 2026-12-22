import { existsSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { confirm } from "@inquirer/prompts";
import type { Command } from "commander";

/**
 * Options accepted by {@link initProject}.
 */
export interface InitOptions {
  /** Skip confirmation when the target directory is non-empty. */
  force?: boolean;
  /** Working directory used to resolve relative target paths. Defaults to `process.cwd()`. */
  cwd?: string;
  /** Optional confirmation handler used in tests or non-interactive callers. */
  confirmOverwrite?: (targetDir: string) => Promise<boolean>;
  /** Output logger function. Defaults to `console.log`. */
  log?: (message: string) => void;
}

/**
 * Result returned by {@link initProject}.
 */
export interface InitResult {
  /** Absolute path to the target project directory. */
  targetDir: string;
  /** Whether template files were written to the target directory. */
  created: boolean;
  /** Whether initialization was cancelled by the user. */
  aborted: boolean;
}

interface ResolvedTarget {
  targetDir: string;
  displayTarget: string;
  isCurrentDir: boolean;
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Locates `templates/starter` by walking upward from the current module directory,
 * working reliably from both `packages/cli/src/` and `packages/cli/dist/`.
 *
 * @returns Absolute path to the `templates/starter` directory.
 * @throws If the starter template directory cannot be found.
 */
export function resolveStarterTemplateDir(): string {
  let currentDir = path.dirname(fileURLToPath(import.meta.url));

  while (true) {
    const candidate = path.join(currentDir, "templates", "starter");
    const configFile = path.join(candidate, "stupefy.config.json");

    if (existsSync(configFile) && statSync(candidate).isDirectory()) {
      return candidate;
    }

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  throw new Error("Could not locate the templates/starter directory.");
}

function resolveTarget(projectName: string | undefined, cwd: string): ResolvedTarget {
  const baseDir = path.resolve(cwd);

  if (projectName === undefined) {
    return { targetDir: baseDir, displayTarget: ".", isCurrentDir: true };
  }

  if (projectName.includes("\0")) {
    throw new Error("Invalid project path: path contains null characters.");
  }

  const trimmed = projectName.trim();
  if (trimmed.length === 0) {
    throw new Error("Invalid project name: target path cannot be empty.");
  }

  if (trimmed === ".") {
    return { targetDir: baseDir, displayTarget: ".", isCurrentDir: true };
  }

  const targetDir = path.resolve(baseDir, trimmed);
  return {
    targetDir,
    displayTarget: trimmed,
    isCurrentDir: targetDir === baseDir,
  };
}

async function promptForOverwrite(targetDir: string): Promise<boolean> {
  try {
    return await confirm({
      message: `Directory "${targetDir}" is not empty. Overwrite existing files?`,
      default: false,
    });
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      (error.name === "ExitPromptError" || error.name === "AbortPromptError")
    ) {
      return false;
    }
    throw error;
  }
}

async function prepareTargetDirectory(
  targetDir: string,
  options: InitOptions,
): Promise<{ proceed: boolean }> {
  let stats;
  try {
    stats = await fs.stat(targetDir);
  } catch (error: unknown) {
    if (isErrnoCode(error, "ENOENT")) {
      try {
        await fs.mkdir(targetDir, { recursive: true });
      } catch (mkdirError: unknown) {
        throw new Error(
          `Failed to create directory "${targetDir}": ${formatErrorMessage(mkdirError)}`,
          { cause: mkdirError },
        );
      }
      return { proceed: true };
    }

    throw new Error(`Cannot access target path "${targetDir}": ${formatErrorMessage(error)}`, {
      cause: error,
    });
  }

  if (!stats.isDirectory()) {
    throw new Error(`Target path "${targetDir}" exists and is not a directory.`);
  }

  const entries = await fs.readdir(targetDir);
  if (entries.length === 0 || options.force) {
    return { proceed: true };
  }

  const ask = options.confirmOverwrite ?? promptForOverwrite;
  const confirmed = await ask(targetDir);
  return { proceed: confirmed };
}

function formatNextSteps(target: ResolvedTarget): string {
  const lines = [`Initialized a new Stupefy site in ${target.targetDir}`, "", "Next steps:"];
  if (!target.isCurrentDir) {
    const cdArg = target.displayTarget.includes(" ")
      ? `"${target.displayTarget}"`
      : target.displayTarget;
    lines.push(`  cd ${cdArg}`);
  }
  lines.push("  stupefy dev", "  stupefy build");
  return lines.join("\n");
}

/**
 * Scaffolds a new Stupefy site from `templates/starter` into the target directory.
 *
 * @param projectName - Target directory name or path (defaults to current working directory).
 * @param options - Optional flags and hooks for testing or non-interactive runs.
 * @returns Result describing the target directory and whether files were written.
 * @throws When paths are invalid, target is a file, or filesystem operations fail.
 */
export async function initProject(
  projectName?: string,
  options: InitOptions = {},
): Promise<InitResult> {
  const cwd = options.cwd ?? process.cwd();
  const log = options.log ?? console.log;
  const target = resolveTarget(projectName, cwd);
  const templateDir = resolveStarterTemplateDir();

  const relativeToTemplate = path.relative(templateDir, target.targetDir);
  if (
    relativeToTemplate === "" ||
    (!relativeToTemplate.startsWith("..") && !path.isAbsolute(relativeToTemplate))
  ) {
    throw new Error("Cannot initialize a site inside the starter template directory.");
  }

  const { proceed } = await prepareTargetDirectory(target.targetDir, options);
  if (!proceed) {
    log("Initialization cancelled. Existing files were not modified.");
    return { targetDir: target.targetDir, created: false, aborted: true };
  }

  try {
    await fs.cp(templateDir, target.targetDir, { recursive: true, force: true });
  } catch (error: unknown) {
    throw new Error(
      `Failed to copy starter template into "${target.targetDir}": ${formatErrorMessage(error)}`,
      { cause: error },
    );
  }

  log(formatNextSteps(target));
  return { targetDir: target.targetDir, created: true, aborted: false };
}

/**
 * Registers the `init` subcommand on the root Commander program.
 *
 * @param program - Root Commander program instance.
 */
export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .description("Initialize a new Stupefy project from the starter template")
    .argument("[project-name]", "Directory for the new project (defaults to current directory)")
    .option("-f, --force", "Overwrite existing files without asking for confirmation")
    .action(async (projectName?: string, commandOptions?: { force?: boolean }) => {
      try {
        await initProject(projectName, { force: Boolean(commandOptions?.force) });
      } catch (error: unknown) {
        program.error(`error: ${formatErrorMessage(error)}`, { exitCode: 1 });
      }
    });
}
