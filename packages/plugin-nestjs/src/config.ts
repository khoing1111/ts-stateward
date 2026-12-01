// Each `config.get("KEY")` against the type the config is validated to (read-config.ts). Pure:
// `nestjs/config-type-mismatch` reports from it.
import type { ConfigRead, ConfigType, FileModel } from "./model.js";
import type { Problem, Unknown } from "./received.js";

export type ConfigResult = {
  problems: Problem[];
  /** Reads that return `any`: info. */
  infos: Problem[];
  unknowns: Unknown[];
};

/** `string | undefined` and `undefined | string` read the same; `undefined` is left out. */
function normalized(text: string): string {
  return text
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part !== "undefined")
    .sort()
    .join(" | ");
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j] ?? 0;
      row[j] = Math.min(
        current + 1,
        (row[j - 1] ?? 0) + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[b.length] ?? 0;
}

/** The key of `type` closest to `key`, when it is close enough to be a typo. */
function closest(key: string, type: ConfigType): string | undefined {
  const ranked = type.properties
    .map((property) => ({ name: property.name, far: distance(key, property.name) }))
    .sort((a, b) => a.far - b.far || (a.name < b.name ? -1 : 1));
  const [best] = ranked;
  return best !== undefined && best.far <= Math.max(2, Math.floor(key.length / 3))
    ? best.name
    : undefined;
}

/** A key outside the validated type: what it holds is not checked. */
function keyUnknown(read: ConfigRead, key: string, type: ConfigType): Unknown {
  const near = closest(key, type);
  return {
    message: `not checked: what \`${key}\` holds: the key is outside the validated type \`${type.name}\``,
    hint:
      near === undefined
        ? `add \`${key}\` to \`${type.name}\`, so \`validate\` checks it`
        : `use \`${near}\`, or add \`${key}\` to \`${type.name}\``,
    location: read.keyLocation,
  };
}

function typeProblem(read: ConfigRead, key: string, type: ConfigType): Problem | undefined {
  const asserted = read.typeArgument;
  if (asserted === null || read.typeArgumentOpen) return undefined;
  const property = type.properties.find((one) => one.name === key);
  if (property === undefined || normalized(property.text) === normalized(asserted))
    return undefined;
  return {
    message: `\`${read.callText}\` reads \`${key}\`, which \`${type.name}\` types as \`${normalized(property.text)}\``,
    hint: "convert it in `validate`, or read it as `" + normalized(property.text) + "`",
    location: read.location,
    related: [],
  };
}

/** `get("PORT", "3000")` with no type argument: the default's type against the key's. */
function defaultProblem(read: ConfigRead, key: string, type: ConfigType): Problem | undefined {
  if (read.typeArgument !== null || read.defaultType === null) return undefined;
  const property = type.properties.find((one) => one.name === key);
  if (property === undefined) return undefined;
  const wanted = normalized(property.text).split(" | ");
  if (read.defaultOpen || wanted.includes(read.defaultType)) return undefined;
  return {
    message: `\`${read.written}\` reads \`${key}\`, which \`${type.name}\` types as \`${normalized(property.text)}\`, with a \`${read.defaultType}\` default`,
    hint: `give a \`${normalized(property.text)}\` default`,
    location: read.location,
    related: [],
  };
}

/** `nestjs/config-type-mismatch` over every config read of the project. */
export function configFindings(files: readonly FileModel[]): ConfigResult {
  const result: ConfigResult = { problems: [], infos: [], unknowns: [] };
  const configs = files.map((file) => file.config);
  const validated = configs.flatMap((config) => config.validated)[0];
  const joi = configs.flatMap((config) => config.joi);
  for (const config of configs) result.unknowns.push(...config.unread);
  if (validated === undefined && joi.length > 0) {
    for (const location of joi) {
      result.unknowns.push({
        message:
          "not checked: whether `ConfigService` reads match the config type: a Joi `validationSchema` has no TypeScript type",
        hint: "replace `validationSchema` with `validate: (raw) => schema.parse(raw)` declared to return the config's type",
        location,
        against: [location],
      });
    }
    return result;
  }
  const typeName = validated?.name ?? "Env";
  // A read against the validated type breaks `typed-config`, which `validate` states.
  const linked = (problem: Problem): Problem =>
    validated === undefined ? problem : { ...problem, against: [validated.location], stated: true };
  for (const read of configs.flatMap((config) => config.reads)) {
    const type = read.service ?? validated;
    const against = validated === undefined ? {} : { against: [validated.location] };
    if (read.key === null && validated !== undefined) {
      result.unknowns.push({
        message: `not checked: whether \`${read.written}\` matches \`${validated.name}\`: the key is not a string literal`,
        hint: "read the key with a string literal",
        location: read.keyLocation,
        ...against,
      });
      continue;
    }
    if (read.key !== null && type !== undefined) {
      // On a `ConfigService<Env>` a key outside `Env` is already a compile error.
      if (read.service === null && !type.properties.some((one) => one.name === read.key)) {
        if (validated?.load === true) {
          // `load` adds keys the type does not list.
          result.unknowns.push({
            message: `not checked: whether \`${read.key}\` is a key of the config: \`forRoot\` also loads configs, whose keys are not read`,
            hint: `add \`${read.key}\` to \`${type.name}\`, or read it from its \`registerAs\` config`,
            location: read.keyLocation,
            ...against,
          });
          continue;
        }
        // `ConfigService.get` falls back to `process.env` for a key the config does not hold.
        result.unknowns.push({ ...keyUnknown(read, read.key, type), ...against });
        continue;
      }
      const mismatch = typeProblem(read, read.key, type) ?? defaultProblem(read, read.key, type);
      if (mismatch !== undefined) {
        result.problems.push(linked(mismatch));
        continue;
      }
    }
    if (read.service === null && read.typeArgument === null && !read.typed) {
      result.infos.push({
        message: `\`${read.written}\` returns \`any\`: \`ConfigService\` has no type`,
        hint: `inject \`ConfigService<${typeName}, true>\` and read with \`{ infer: true }\``,
        location: read.location,
        related: [],
      });
    }
  }
  return result;
}
