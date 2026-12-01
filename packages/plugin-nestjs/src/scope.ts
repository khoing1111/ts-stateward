// Each provider's scope across the project (read-scope.ts): request scope from
// `Scope.REQUEST` or `@Inject(REQUEST)`, carried up through constructor dependencies, and the
// classes Nest needs as singletons that it reaches. Pure: `nestjs/singleton-becomes-request-scoped`
// reports from it.
import type {
  Dependency,
  FileModel,
  ProviderClass,
  SingletonKind,
  StateWrite,
  TokenProvider,
} from "./model.js";
import type { Problem, Unknown } from "./received.js";

/** How a provider is request-scoped: the names from its first dependency to the source. */
type Chain = { names: string[]; durable: boolean };

type Decided =
  | { kind: "request"; chain: Chain }
  | { kind: "singleton" }
  | { kind: "unknown"; dependency: Extract<Dependency, { kind: "token" | "package" | "unread" }> };

export type ScopeResult = {
  problems: Problem[];
  unknowns: Unknown[];
};

const FIX = "keep per-request data in `AsyncLocalStorage` instead of a request-scoped provider";

/** What request scope breaks on a class, as the end of the headline. */
function consequence(kind: SingletonKind): string {
  switch (kind.kind) {
    case "strategy":
      return "so Passport cannot register it";
    case "schedule":
      return `so \`${kind.decorator}\` never runs on it`;
    case "gateway":
      return "so `@WebSocketGateway` never runs on it";
    case "hook":
      return `so \`${kind.name}\` never runs`;
    case "declared-default":
      return "although it is declared `Scope.DEFAULT`";
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

class Scopes {
  private readonly classes = new Map<string, ProviderClass>();
  private readonly tokens = new Map<string, TokenProvider>();
  private readonly decided = new Map<string, Decided>();

  constructor(files: readonly FileModel[]) {
    for (const file of files) {
      for (const provider of file.providers) this.classes.set(provider.id, provider);
      for (const token of file.tokens) {
        // A token provided twice: a request-scoped provider wins, as it would for any module that has it.
        const known = this.tokens.get(token.key);
        if (known === undefined || token.target.kind === "request")
          this.tokens.set(token.key, token);
      }
    }
  }

  providers(): ProviderClass[] {
    return [...this.classes.values()];
  }

  /**
   * The scope a provider's own declaration gives it: `@Injectable({ scope })`, or the scope of a
   * `{ provide: Class, useClass: Class, scope }` that registers it.
   */
  ownScope(provider: ProviderClass): "default" | "request" | "transient" {
    const token = this.tokens.get(provider.id);
    if (token?.target.kind === "request") return "request";
    const declared =
      token?.target.kind === "class" && token.target.scope.declared !== null
        ? token.target.scope.declared
        : provider.scope.declared;
    return declared ?? "default";
  }

  /** The scope of a class, by its id. */
  ofClass(id: string, seen: ReadonlySet<string>): Decided {
    const known = this.decided.get(id);
    if (known !== undefined) return known;
    const provider = this.classes.get(id);
    if (provider === undefined || seen.has(id)) return { kind: "singleton" };
    const decided = this.decide(provider, new Set(seen).add(id));
    this.decided.set(id, decided);
    return decided;
  }

  private decide(provider: ProviderClass, seen: ReadonlySet<string>): Decided {
    if (provider.scope.declared === "request") {
      return { kind: "request", chain: { names: [], durable: provider.scope.durable } };
    }
    // A transient provider is built for each consumer, from its own dependencies: request scope
    // reaches it as it reaches any other (NestJS 12.5.1: DEFAULT → TRANSIENT → REQUEST is built
    // per request).
    return this.throughDependencies(provider, seen);
  }

  /** Request scope one of a provider's dependencies brings, or what keeps it unknown. */
  throughDependencies(provider: ProviderClass, seen: ReadonlySet<string>): Decided {
    let unknown: Decided | undefined;
    for (const dependency of provider.dependencies) {
      const found = this.ofDependency(dependency, seen);
      if (found.kind === "request") return found;
      if (found.kind === "unknown") unknown ??= found;
    }
    return unknown ?? { kind: "singleton" };
  }

  private ofDependency(dependency: Dependency, seen: ReadonlySet<string>): Decided {
    switch (dependency.kind) {
      case "request":
        return { kind: "request", chain: { names: [dependency.written], durable: false } };
      case "class": {
        const token = this.tokens.get(dependency.id);
        if (token !== undefined) return this.ofToken(token, dependency.name, seen);
        return prefixed(dependency.name, this.ofClass(dependency.id, seen));
      }
      case "token": {
        const token = this.tokens.get(dependency.key);
        if (token === undefined) return { kind: "unknown", dependency };
        return this.ofToken(token, dependency.written, seen);
      }
      case "package": {
        const token = this.tokens.get(dependency.key);
        if (token === undefined) return { kind: "unknown", dependency };
        return this.ofToken(token, dependency.name, seen);
      }
      case "unread":
        return { kind: "unknown", dependency };
      default: {
        const unreachable: never = dependency;
        return unreachable;
      }
    }
  }

  private ofToken(token: TokenProvider, written: string, seen: ReadonlySet<string>): Decided {
    const { target } = token;
    switch (target.kind) {
      case "request":
        return { kind: "request", chain: { names: [written], durable: false } };
      case "static":
        return { kind: "singleton" };
      case "class":
        if (target.scope.declared === "request") {
          return { kind: "request", chain: { names: [written], durable: target.scope.durable } };
        }
        return prefixed(
          written,
          written === target.name
            ? this.ofClass(target.id, seen)
            : prefixed(target.name, this.ofClass(target.id, seen)),
        );
      default: {
        const unreachable: never = target;
        return unreachable;
      }
    }
  }
}

function prefixed(name: string, decided: Decided): Decided {
  return decided.kind === "request"
    ? {
        kind: "request",
        chain: { names: [name, ...decided.chain.names], durable: decided.chain.durable },
      }
    : decided;
}

/** Why a dependency's scope is not known, as "not checked: whether `X` stays a singleton: …". */
function unknownScope(
  provider: ProviderClass,
  dependency: Extract<Dependency, { kind: "token" | "package" | "unread" }>,
): Unknown {
  if (dependency.kind === "unread") {
    return {
      message: `not checked: whether \`${provider.name}\` stays a singleton: its constructor is not read: ${dependency.reason}`,
      hint: "declare the constructor nearer to the provider: fewer base classes between them",
      location: dependency.location,
    };
  }
  if (dependency.kind === "package") {
    return {
      message: `not checked: whether \`${provider.name}\` stays a singleton: the scope of \`${dependency.name}\` from \`${dependency.package}\` is not readable`,
      hint: `provide \`${dependency.name}\` in the project with \`useFactory\` or \`useValue\`, so its scope is read there`,
      location: dependency.location,
    };
  }
  return {
    message: `not checked: whether \`${provider.name}\` stays a singleton: no provider of \`${dependency.written}\` is in the project`,
    hint: `provide \`${dependency.written}\` in the project with \`useClass\`, \`useValue\` or \`useFactory\``,
    location: dependency.location,
  };
}

/** What makes a provider a singleton Nest needs, as the guarantee names its statement. */
function statementOf(kind: SingletonKind): string {
  switch (kind.kind) {
    case "strategy":
      return "PassportStrategy";
    case "schedule":
      return kind.decorator;
    case "gateway":
      return "@WebSocketGateway";
    case "hook":
      return `${kind.name}()`;
    case "declared-default":
      return "Scope.DEFAULT";
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/**
 * The providers that state the `singleton` guarantee: those declared `Scope.DEFAULT`, and those
 * Nest needs as singletons (a strategy, `@Cron`, a gateway, lifecycle hooks), with
 * what states it. A provider declared request-scoped states the opposite and is left out.
 */
export function singletonsOf(
  files: readonly FileModel[],
): { provider: ProviderClass; why: string }[] {
  return new Scopes(files)
    .providers()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .flatMap((provider) => {
      const [kind] = provider.kinds;
      return kind === undefined || provider.scope.declared === "request"
        ? []
        : [{ provider, why: statementOf(kind) }];
    });
}

/** `nestjs/singleton-becomes-request-scoped` over every provider of the project. */
export function scopeFindings(files: readonly FileModel[]): ScopeResult {
  const scopes = new Scopes(files);
  const result: ScopeResult = { problems: [], unknowns: [] };
  const providers = scopes.providers().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const provider of providers) {
    const [kind] = provider.kinds;
    if (provider.scope.declared === "request") continue;
    if (kind === undefined) {
      const { unstated } = provider;
      if (unstated === null) continue;
      // Nest may need it as a singleton, but the docs of the project's version do not say so.
      const decided = scopes.throughDependencies(provider, new Set([provider.id]));
      if (decided.kind === "request") {
        result.unknowns.push({
          message: `not checked: ${unstated.what}: \`${provider.name}\` becomes request-scoped, and ${unstated.reason}`,
          hint: unstated.hint,
          location: provider.location,
          against: [provider.location],
        });
      }
      continue;
    }
    const decided = scopes.throughDependencies(provider, new Set([provider.id]));
    if (decided.kind === "request") {
      const names = decided.chain.names.map((name) => `\`${name}\``);
      const last = names.length - 1;
      if (decided.chain.durable && last >= 0) names[last] = `${names[last] ?? ""} (durable)`;
      result.problems.push({
        message: `\`${provider.name}\` becomes request-scoped through ${names.join(" → ")}, ${consequence(kind)}`,
        hint: FIX,
        location: provider.location,
        related: [],
        against: [provider.location],
        stated: true,
      });
    } else if (decided.kind === "unknown") {
      result.unknowns.push({
        ...unknownScope(provider, decided.dependency),
        against: [provider.location],
      });
    }
  }
  return result;
}

const STATE_FIX_FIELD =
  "pass the value as a parameter, keep per-request data in `AsyncLocalStorage`, or type the field `Owned<…>` if it is a shared cache";
const STATE_FIX_MODULE =
  "pass the value as a parameter, keep per-request data in `AsyncLocalStorage`, or type the variable `Owned<…>` if it is a shared cache";

/**
 * The fix for a field every write fills once, lazily, from no parameter: a shared cache, so
 * `Owned<…>` comes first; a cached promise also keeps a rejection.
 */
function lazyFix(writes: readonly StateWrite[]): string | undefined {
  if (!writes.every((write) => write.lazy !== null)) return undefined;
  const promise = writes.some((write) => write.lazy?.promise === true);
  return `type the field \`Owned<…>\`: a shared cache filled once without request data${
    promise ? "; a rejection stays cached; clear the field when it rejects" : ""
  }`;
}

/** "`run()` sets `this.lastUser`", "`add()` changes `this.items` with `push`". */
function stateText(write: StateWrite, owner?: string): string {
  const what =
    write.target.kind === "module"
      ? `the module variable \`${write.written}\``
      : `\`${write.written}\``;
  const who =
    owner === undefined
      ? `\`${write.method}()\``
      : `\`${write.method}()\` of \`${owner}\`, a singleton that all requests share,`;
  return write.how.kind === "assign"
    ? `${who} sets ${what}`
    : `${who} changes ${what} with \`${write.how.method}\``;
}

/** `nestjs/stateful-singleton`: one finding per field or module variable a singleton's methods write. */
export function stateFindings(files: readonly FileModel[]): ScopeResult {
  const scopes = new Scopes(files);
  const result: ScopeResult = { problems: [], unknowns: [] };
  const providers = scopes.providers().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const provider of providers) {
    const [first] = provider.state;
    if (first === undefined || scopes.ownScope(provider) !== "default") continue;
    const decided = scopes.throughDependencies(provider, new Set([provider.id]));
    if (decided.kind === "request") continue;
    // A class from a package is taken as a singleton here, as before the guarantee: this add-on
    // is a check, not a proof.
    if (decided.kind === "unknown" && decided.dependency.kind === "unread") {
      result.unknowns.push({
        message: `not checked: whether \`${provider.name}\` is shared by all requests: its constructor is not read: ${decided.dependency.reason}`,
        hint: "declare the constructor nearer to the provider: fewer base classes between them",
        location: decided.dependency.location,
      });
      continue;
    }
    if (decided.kind === "unknown" && decided.dependency.kind === "token") {
      result.unknowns.push({
        message: `not checked: whether \`${provider.name}\` is shared by all requests: no provider of \`${decided.dependency.written}\` is in the project`,
        hint: `provide \`${decided.dependency.written}\` in the project with \`useClass\`, \`useValue\` or \`useFactory\``,
        location: decided.dependency.location,
      });
      continue;
    }
    const byTarget = new Map<string, StateWrite[]>();
    for (const write of provider.state) {
      const key = `${write.target.kind}:${write.target.name}`;
      byTarget.set(key, [...(byTarget.get(key) ?? []), write]);
    }
    for (const [head, ...rest] of byTarget.values()) {
      if (head === undefined) continue;
      result.problems.push({
        message: stateText(head, provider.name),
        hint:
          head.target.kind === "module"
            ? STATE_FIX_MODULE
            : (lazyFix([head, ...rest]) ?? STATE_FIX_FIELD),
        location: head.location,
        related: rest.map((write) => ({ location: write.location, message: stateText(write) })),
      });
    }
  }
  return result;
}
