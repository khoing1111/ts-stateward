import {
  DEFAULT_RESTARTS,
  parseSlicesText,
  parseRestartsText,
  strategyOfSetting,
} from "@stateward/core/internal";
import type { CheckerSetting, CheckerStrategy } from "@stateward/core/internal";

/** Where a setting that has several sources is read: the flag, then the environment, then the config. */
export const SLICES_ENV = "STATEWARD_SLICES";
export const RESTARTS_ENV = "STATEWARD_RESTARTS";

/** A setting of the environment that is not valid: said as a message, exit code 2. */
export class SettingsError extends Error {}

type Sources<T> = {
  /** The command line's flag, already checked (args.ts). */
  flag: T | undefined;
  /** The config's key, already checked (config.ts). */
  config: T | undefined;
  environment: Readonly<Record<string, string | undefined>>;
};

/** When a project's type checker is renewed: `--slices`, then `STATEWARD_SLICES`, then the config's `slices`, then `auto`. */
export function checkerStrategyOf({
  flag,
  config,
  environment,
}: Sources<CheckerSetting>): CheckerStrategy {
  if (flag !== undefined) return strategyOfSetting(flag);
  const given = environment[SLICES_ENV];
  if (given !== undefined && given !== "") {
    const parsed = parseSlicesText(given, SLICES_ENV);
    if (!parsed.ok) throw new SettingsError(parsed.error);
    return strategyOfSetting(parsed.value);
  }
  return strategyOfSetting(config);
}

/** How many more processes a check that runs out of memory may start: `--restarts`, then `STATEWARD_RESTARTS`, then `restarts`, then 4. */
export function restartsOf({ flag, config, environment }: Sources<number>): number {
  if (flag !== undefined) return flag;
  const given = environment[RESTARTS_ENV];
  if (given !== undefined && given !== "") {
    const parsed = parseRestartsText(given, RESTARTS_ENV);
    if (!parsed.ok) throw new SettingsError(parsed.error);
    return parsed.value;
  }
  return config ?? DEFAULT_RESTARTS;
}
