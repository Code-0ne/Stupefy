import fs from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";

/**
 * Options for discovering Markdown content files.
 */
export interface DiscoverContentOptions {
  /** Directory containing Markdown content files. */
  contentDir: string;
  /** Optional glob patterns to exclude from discovery. */
  exclude?: string[];
}

/**
 * Represents a discovered Markdown file with normalized native and POSIX paths.
 */
export interface DiscoveredFile {
  /** Resolved native filesystem path to the file. */
  absolutePath: string;
  /** Path relative to `contentDir`, normalized with POSIX `/` separators. */
  relativePath: string;
}

/**
 * Recursively discovers `.md` and `.markdown` files inside `options.contentDir`.
 *
 * Ignores hidden files/directories, `node_modules`, and any patterns provided
 * in `options.exclude`. Results are deduplicated and sorted deterministically
 * by `relativePath` using code-point order.
 *
 * @param options - Discovery options including the target `contentDir`.
 * @returns A deterministically sorted list of discovered Markdown files.
 * @throws If `options.contentDir` does not exist, cannot be accessed, or is not a directory.
 */
export async function discoverContentFiles(
  options: DiscoverContentOptions,
): Promise<DiscoveredFile[]> {
  const rootDir = path.resolve(options.contentDir);

  let stats;
  try {
    stats = await fs.stat(rootDir);
  } catch (error) {
    throw new Error(
      `Content directory does not exist or cannot be accessed: "${options.contentDir}"`,
      { cause: error },
    );
  }

  if (!stats.isDirectory()) {
    throw new Error(`Content path is not a directory: "${options.contentDir}"`);
  }

  const matches = await fg("**/*.{md,markdown}", {
    cwd: rootDir,
    onlyFiles: true,
    dot: false,
    unique: true,
    ignore: ["**/node_modules/**", ...(options.exclude ?? [])],
  });

  const files: DiscoveredFile[] = matches.map((entry) => {
    const relativePath = path.posix.normalize(entry.split(path.sep).join("/"));
    const absolutePath = path.resolve(rootDir, relativePath);

    return {
      absolutePath,
      relativePath,
    };
  });

  files.sort((a, b) =>
    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
  );

  return files;
}
