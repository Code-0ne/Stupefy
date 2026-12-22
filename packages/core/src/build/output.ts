import fs from "node:fs/promises";
import path from "node:path";

/**
 * Options for preparing the build output directory.
 */
export interface PrepareOutputOptions {
  /** Destination directory for generated build files. */
  outputDir: string;
  /** Root directory of the project. */
  projectRoot: string;
  /** Optional content directory protected from output cleanup. */
  contentDir?: string;
  /** Optional assets directory protected from output cleanup. */
  assetsDir?: string;
  /** Whether to remove existing output contents. Defaults to true. */
  clean?: boolean;
}

/**
 * Resolves a directory path against the supplied root.
 *
 * @throws If the path is empty or contains a null character.
 */
function resolveDirectory(value: string, field: string, root = process.cwd()): string {
  if (!value.trim() || value.includes("\0")) {
    throw new Error(`Invalid ${field}: ${JSON.stringify(value)}`);
  }
  return path.resolve(root, value);
}

/**
 * Checks whether a path is equal to or located inside another path.
 */
function contains(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

/**
 * Checks whether either directory contains the other.
 */
function overlaps(first: string, second: string): boolean {
  return contains(first, second) || contains(second, first);
}

/**
 * Resolves symbolic links, including paths that do not yet exist,
 * by resolving their nearest existing ancestor.
 */
async function resolveRealPath(location: string): Promise<string> {
  try {
    return await fs.realpath(location);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }

    const parent = path.dirname(location);
    if (parent === location) throw error;

    return path.join(await resolveRealPath(parent), path.basename(location));
  }
}

/**
 * Checks the output directory against the project and source directories.
 *
 * @throws If the output is a filesystem root, contains the project,
 * or overlaps a protected source directory.
 */
function validateOutput(output: string, project: string, sources: string[]): void {
  if (output === path.parse(output).root || contains(output, project)) {
    throw new Error(`Unsafe outputDir: ${output}`);
  }

  for (const source of sources) {
    if (overlaps(output, source)) {
      throw new Error(`Unsafe outputDir ${output}: overlaps source ${source}`);
    }
  }
}

/**
 * Validates and prepares the build output directory.
 *
 * Creates the directory if needed and removes existing contents
 * unless the clean option is explicitly disabled.
 *
 * @param options - Output directory and source protection settings.
 * @returns The absolute path of the prepared output directory.
 * @throws If the output path is invalid, unsafe, or cannot be prepared.
 */
export async function prepareOutputDirectory(options: PrepareOutputOptions): Promise<string> {
  const project = resolveDirectory(options.projectRoot, "projectRoot");
  const output = resolveDirectory(options.outputDir, "outputDir", project);

  const sources = [options.contentDir, options.assetsDir]
    .filter((value): value is string => value !== undefined)
    .map((value) => resolveDirectory(value, "source directory", project));

  validateOutput(output, project, sources);

  try {
    const [realOutput, realProject, ...realSources] = await Promise.all([
      resolveRealPath(output),
      resolveRealPath(project),
      ...sources.map(resolveRealPath),
    ]);

    validateOutput(realOutput, realProject, realSources);

    try {
      const stats = await fs.lstat(output);
      if (!stats.isDirectory()) {
        throw new Error(`outputDir is not a directory: ${output}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    await fs.mkdir(output, { recursive: true });

    if (options.clean !== false) {
      for (const entry of await fs.readdir(output)) {
        await fs.rm(path.join(output, entry), {
          recursive: true,
          force: true,
        });
      }
    }

    return output;
  } catch (error) {
    throw new Error(`Failed to prepare output directory: ${output}`, {
      cause: error,
    });
  }
}

/**
 * Writes generated content to a file inside the output directory.
 *
 * Creates missing parent directories and validates the destination
 * against path traversal and symbolic link escapes.
 *
 * @param outputDir - Base directory for generated files.
 * @param relativePath - Relative destination path within the output directory.
 * @param content - Text or binary content to write.
 * @returns The absolute path of the written file.
 * @throws If the destination is unsafe or the file cannot be written.
 */
export async function writeOutputFile(
  outputDir: string,
  relativePath: string,
  content: string | Uint8Array,
): Promise<string> {
  const output = resolveDirectory(outputDir, "outputDir");

  if (
    !relativePath.trim() ||
    relativePath.includes("\0") ||
    path.isAbsolute(relativePath) ||
    path.win32.isAbsolute(relativePath) ||
    /^[a-z]:/i.test(relativePath)
  ) {
    throw new Error(`Unsafe output file path: ${relativePath}`);
  }

  const destination = path.resolve(output, relativePath.replace(/\\/g, "/"));

  if (destination === output || !contains(output, destination)) {
    throw new Error(`Output file escapes outputDir: ${relativePath}`);
  }

  try {
    const realOutput = await resolveRealPath(output);
    const realDestination = await resolveRealPath(destination);

    if (realDestination === realOutput || !contains(realOutput, realDestination)) {
      throw new Error(`Output file escapes outputDir: ${relativePath}`);
    }

    try {
      const stats = await fs.lstat(destination);
      if (stats.isSymbolicLink()) {
        throw new Error(`Cannot write to symbolic link: ${destination}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, content);

    return destination;
  } catch (error) {
    throw new Error(`Failed to write output file: ${destination}`, {
      cause: error,
    });
  }
}
