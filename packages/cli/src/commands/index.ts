import type { Command } from "commander";
import { registerInitCommand } from "./init.js";

/**
 * Registers all CLI subcommands on the root Commander program.
 *
 * @param program - The root Commander program instance.
 */
export function registerCommands(program: Command): void {
  registerInitCommand(program);

  program
    .command("*", { hidden: true })
    .argument("<commandName>")
    .action((commandName: string) => {
      program.error(`error: unknown command '${commandName}'`);
    });
}
