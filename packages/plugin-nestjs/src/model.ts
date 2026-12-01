// The route model as each file's summary holds it: plain JSON, so a project rule can join files
// (the app's pipes in main.ts, the controllers elsewhere) and its results can be cached.
import type { BuiltinType, FactKey, Location } from "@stateward/core";

/** The options of a `ValidationPipe` that decide what a handler receives. */
export type PipeOptions = {
  transform: boolean;
  /**
   * class-validator options are set (`whitelist`, `forbidUnknownValues`, …): what the handler
   * gets then without `transform`, no docs page states.
   */
  validatorOptions: boolean;
  /** `transformOptions.enableImplicitConversion` */
  implicitConversion: boolean;
  validateCustomDecorators: boolean;
  whitelist: boolean;
  /** With `whitelist`: a request with a property that has no validator is rejected, not stripped. */
  forbidNonWhitelisted: boolean;
};

/** The pipes `@nestjs/common` ships that convert a value, and what each gives. */
export type ParsePipeName =
  | "ParseIntPipe"
  | "ParseFloatPipe"
  | "ParseBoolPipe"
  | "ParseArrayPipe"
  | "ParseUUIDPipe"
  | "ParseEnumPipe"
  | "ParseDatePipe"
  | "ParseFilePipe";

/** A behaviour of Nest's pipes the NestJS documentation states (`DOCUMENTED` in facts.ts). */
export type DocumentedKey =
  | "paramsAreStrings"
  | "transformConverts"
  | "validatesClasses"
  | "customNotValidated"
  | "defaultValue"
  | "paramKey"
  | "forbidsNonWhitelisted";

/** Whether the docs of the NestJS version a file runs state a behaviour; or why that is not known. */
export type DocumentedRead = { kind: "stated" } | { kind: "unread"; reason: string; hint: string };

/** A pipe as the code writes it, read as far as the pack can. */
export type PipeRead =
  | { kind: "validation"; options: PipeOptions; location: Location }
  | {
      kind: "parse";
      name: ParsePipeName;
      /**
       * `{ optional: true }`, and whether the docs of the NestJS version the file runs state it
       * (`PARSE_OPTIONAL`): the pipe then gives `undefined` for a missing value.
       */
      optional: { kind: "off" } | { kind: "on"; documented: DocumentedRead };
      /** Whether the docs of the NestJS version the file runs name the pipe (`PARSE_PIPES`). */
      documented: DocumentedRead;
      fits: Fit;
    }
  | { kind: "default-value" }
  /** A pipe class of the project, or of a package whose types declare its output: what `transform` returns, or null when that is not typed. */
  | { kind: "custom"; name: string; returns: string | null; location: Location; fits: Fit }
  /** A pipe the pack cannot read: why, and what to write instead. */
  | { kind: "unread"; message: string; hint: string; location: Location };

/**
 * Whether what a pipe gives is assignable to the type of the parameter it is applied to, by the
 * type checker. `not-compared`: the pipe is not on a parameter, or what it gives is not known.
 */
export type Fit = "fits" | "differs" | "not-compared";

/** A place the pack could not read, with what would make it readable (an unknown finding). */
export type Unread = { message: string; hint: string; location: Location };

/** A runtime type as the decorator metadata names it: `Number`, `Object`, a class name. */
export type Metadata =
  | { kind: "not-emitted" }
  | { kind: "emitted"; type: string; withoutNullish: string; isClass: boolean };

/**
 * One kind of value, as the validators and the declared types are compared: a set of values is a
 * list of atoms (accepted.ts). `object` is any object that is not an array.
 */
export type Atom =
  /** Any value: an `any` or `unknown` type, `@Allow()`. */
  | { kind: "any" }
  | { kind: "string" }
  /** `finite`: `NaN` and `Infinity` are left out (`@IsNumber()`, `@IsInt()`), not by `@Min()`. */
  | { kind: "number"; finite: boolean }
  | { kind: "boolean" }
  /** `label` as the code writes the value: `"paid"`, `2`, `Role.Admin`. */
  | { kind: "literal"; value: string | number | boolean; label: string }
  | { kind: "date" }
  | { kind: "object" }
  | { kind: "class"; name: string }
  | { kind: "array"; items: Atom[] }
  | { kind: "null" }
  | { kind: "undefined" };

/** A property's declared type, as a set of values. */
export type Declared = {
  /** As written (`"draft" | "paid"`), with `| undefined` when only `?` makes it optional. */
  text: string;
  atoms: Atom[];
  /** The enum the type names (`role: Role`), with its members as the code names them. */
  enum: { name: string; numeric: boolean; members: string[] } | null;
  /**
   * The object shapes of a union of two or more of them (`CardPayment | BankPayment`), as
   * written; null for any other type.
   */
  shapes: string[] | null;
  /**
   * `Record<string, Action>` or `{ [key: string]: Action }`, as written, and whether its values
   * are typed `unknown` or `any` (there is nothing to validate per value); null for any other type.
   */
  record: { text: string; unknownValues: boolean } | null;
};

/** A validator on a property, as far as it decides the values the property accepts. */
export type Validator =
  /** A class-validator decorator, or a custom one with a type predicate: the values it accepts. */
  | {
      kind: "set";
      written: string;
      atoms: Atom[];
      /** `@IsEnum(E)` on a numeric enum: the member names it also accepts without conversion. */
      names: Atom[];
      /** Literals it rejects although `atoms` hold them: `""` for `@IsNotEmpty()`. */
      rejects: Atom[];
      /** The constraint class whose `validate` states the values (`value is T`); null for a library decorator. */
      constraint: string | null;
    }
  /** `@Validate(C)` or a registered decorator whose constraint's `validate` states no type. */
  | { kind: "untyped-constraint"; written: string; constraint: string; location: Location }
  /** `@ValidateNested()`, with the class `@Type(() => C)` names, or null without `@Type`. */
  | { kind: "nested"; written: string; type: string | null }
  /** `@IsOptional()` (`nullish`), `@ValidateIf((_, value) => value !== undefined)` (`undefined`). */
  | {
      kind: "optional";
      written: string;
      skips: "nullish" | "undefined";
      /**
       * Added by `PartialType`, whose `skipNullProperties` option the docs of the project's
       * NestJS describe; null for a decorator written on the property.
       */
      mapped: { skipNullOption: "read" } | null;
    }
  /** A decorator that may validate, whose values the pack cannot read: the property is not checked. */
  | { kind: "unread"; written: string; message: string; hint: string; location: Location };

/** A class-transformer decorator: the value is converted before it is validated. */
export type Conversion =
  /** `@Type(() => Number)`: the class or global the factory returns. */
  | {
      kind: "type";
      to: string;
      /** `to` is the platform's own `Date`, `Number` or `Boolean`, not a project class of that name. */
      platform: "Date" | "Number" | "Boolean" | null;
      /** The classes `discriminator.subTypes` names: class-transformer builds one of them. */
      subTypes: string[];
    }
  /**
   * `@Transform(fn)`: what `fn` returns, or null when that is `any` or not readable. `readsRaw`:
   * `fn` reads the request's value (`obj[key]`), not `value`, which implicit conversion has
   * already converted.
   */
  | { kind: "transform"; returns: string | null; readsRaw: boolean };

/** A property of a DTO class, as far as it decides a conversion and the values it accepts. */
export type DtoField = {
  name: string;
  location: Location;
  /** `Number` for `width: number` and `width?: number`. */
  type: string;
  /** The metadata type is `Array` (`Inner[]`): implicit conversion cannot tell the items' class. */
  metadataArray: boolean;
  /** The first class-validator decorator that rejects a string, as written: `@IsInt()`. */
  rejectsString: string | null;
  /** `@Type(() => Number)`, `@Type(() => Boolean)` or `@Transform(…)` on it. */
  converted: boolean;
  declared: Declared;
  validators: Validator[];
  conversions: Conversion[];
  /**
   * With both a `@Type` and a `@Transform`: why the order they run in is not known (the
   * class-transformer README does not state it); null otherwise.
   */
  transformAfterType: { kind: "unread"; reason: string; hint: string } | null;
  /** The class of a `@ValidateNested()` property (from `@Type`, else the declared class). */
  nested: DtoClass | null;
};

/** A DTO class: its own and inherited properties, through `extends` and the mapped types. */
export type DtoClass = {
  name: string;
  location: Location;
  fields: DtoField[];
  /** Mapped types or bases the pack could not read (`PickType(A, keys)` with keys it cannot read). */
  unread: Unread[];
};

/** What the declared type of a parameter is, for whether `ValidationPipe` validates it. */
export type Shape =
  | { kind: "class"; name: string; dto: DtoClass }
  | { kind: "interface"; name: string }
  | { kind: "alias"; name: string }
  | { kind: "union" }
  | { kind: "object-type" }
  | { kind: "array"; item: string | null }
  /** `unknown` or `any`: the declared type admits every value, so no value differs from it. */
  | { kind: "any-value" }
  | { kind: "other" };

/** Where a parameter's value comes from: the decorator, as Nest names its sources. */
export type Source = "param" | "query" | "headers" | "body" | "file" | "custom";

/**
 * What a custom parameter decorator's factory returns: request input (`request.body`,
 * `request.query`, `request.params`, `request.headers`), a value the request carries that is not
 * input (`request.user`, set by a guard or a middleware), or something stateward does not read.
 */
export type CustomReads =
  { kind: "input" } | { kind: "request-state" } | { kind: "unread"; reason: string };

/**
 * Whether `ValidationPipe` validates a parameter by its metatype (`toValidate`), custom decorators
 * aside: a class it does, a global it skips (`Object`, `String`, …), or why it is not known.
 */
export type Validates =
  | { kind: "validates" }
  | { kind: "skips"; metatype: string }
  | { kind: "unread"; reason: string; hint: string };

export type ParamModel = {
  name: string;
  location: Location;
  /** The decorator as written: `@Param("id")`, `@Body()`, `@Tenant()`. */
  decorator: string;
  /** The key the decorator reads (`"id"` in `@Param("id")`), or null for the whole object. */
  key: string | null;
  pipes: PipeRead[];
  /** The declared type as written, `unknown` when there is none. */
  declared: string;
  /** The parameter is optional (`page?: number`) or its type includes `undefined`. */
  optional: boolean;
  metadata: Metadata;
  validates: Validates;
  /** The declared type's form, for the wording of a message only. */
  shape: Shape;
  /** `@Res()` or `@Response()` without `passthrough: true`: the handler writes the response. */
  rawResponse: boolean;
} & (
  | { source: Exclude<Source, "custom"> }
  | { source: "custom"; /** What the decorator's factory returns. */ reads: CustomReads }
);

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL" | "OPTIONS" | "HEAD";

/**
 * A metadata key a decorator sets or a guard reads: `id` is its value when it is a string
 * (written, or a `const` holding one), else the declaration that names it; `text` as written.
 */
export type MetaKey = {
  id: string;
  text: string;
  /** The key's string value (`"permissions"` for `PERMISSIONS`); null when it is not a string. */
  value: string | null;
  /** The constant a package exports, when the key is one: how the config's `facts` name it. */
  exported?: { package: string; name: string };
};

/**
 * A metadata decorator whose key stateward cannot read (`SetMetadata(\`perm:${x}\`, …)`).
 * `decorator`: the project decorator that calls `SetMetadata` (`HasPermissions`), null when the
 * mark is a `SetMetadata(…)` call itself.
 */
export type UnreadMark = { written: string; location: Location; decorator: string | null };

/**
 * A decorator that calls a function of a package the pack does not read (`@HasPermissions(…)`):
 * whether it sets metadata, and which key, is not known.
 */
export type PackageMark = { name: string; package: string; written: string; location: Location };

/**
 * The value a metadata decorator sets, as a public check reads it: `true`; a falsy literal
 * (`false`, `0`, `""`, `null`, `undefined`); or a value that is not read (a parameter, a call, no
 * argument to a decorator made with `Reflector.createDecorator()`).
 */
export type MarkValue = "true" | "falsy" | "unread";

/** A decorator that sets metadata (`@Public()` on `SetMetadata(IS_PUBLIC, true)`), as written. */
export type MetaMark = { key: MetaKey; value: MarkValue; written: string; location: Location };

/** A key a guard reads with `Reflector`, and on which levels. */
export type KeyRead = {
  key: MetaKey;
  call: "get" | "getAllAndOverride" | "getAllAndMerge";
  handler: boolean;
  class: boolean;
  /**
   * The read lets the request through by itself (`if (reflector.get(IS_PUBLIC, …)) return true`):
   * how a guard reads a public mark.
   */
  lets: boolean;
};

/**
 * What makes a guard authenticate: Passport's `AuthGuard`, or a stated one ("marked"): a project
 * interface with `__authenticates`, or the config's `facts` for a package's guard.
 */
export type Authenticates = "passport" | "marked" | "no";

/** A guard as a `@UseGuards`, `useGlobalGuards` or `APP_GUARD` names it. */
export type GuardRef =
  /**
   * `AuthGuard("jwt")` itself, which the project's `facts` do not state either way (stated, it is
   * a `class` of the package). Nest sets the request user for it, which is what the current-user
   * checks read; whether it authenticates is for the project to state.
   */
  | {
      kind: "passport";
      strategy: string | null;
      written: string;
      location: Location;
      /** The `facts` key that names `AuthGuard` (core's `factKeyOf`). */
      key: FactKey;
      /** Why the config's `facts` line for it is not applied, and what to change; null when it has none. */
      withheld: { reason: string; hint: string } | null;
    }
  /** A guard class of the project. */
  | {
      kind: "class";
      name: string;
      authenticates: Authenticates;
      strategy: string | null;
      /** The metadata keys it reads; empty for a guard of a package, whose code is not read. */
      reads: KeyRead[];
      written: string;
      location: Location;
      /** The class's declaration: the same guard wherever it is applied. */
      id: string;
      /** The package that declares it, whose code is not read; null for a class of the project. */
      package: string | null;
      /** With `package`: the `facts` key that names it (core's `factKeyOf`); null for the project's. */
      key: FactKey | null;
      /** What its own `handleRequest` gives as the user, which replaces the strategy's; null without one. */
      user: UserType | null;
      /** The properties its methods assign on other objects (`request.user = …`): it may change the user another guard set. */
      assigns: string[];
    }
  /** A guard class from a package the pack does not know. */
  | {
      kind: "package";
      name: string;
      package: string;
      /** The `facts` key that names it (core's `factKeyOf`). */
      key: FactKey;
      written: string;
      location: Location;
      /**
       * Why the config's `facts` line for it is not applied (it is for other versions of the
       * package than the project runs), and what to change; null when it has none.
       */
      withheld: { reason: string; hint: string } | null;
    }
  /**
   * A guard written in a form the pack does not read; `reason` when it is a guard class whose
   * base classes or decorators are followed past stateward's limit.
   */
  | { kind: "unread"; written: string; location: Location; reason: string | null };

/** An interceptor: a class of the project, with the request properties it assigns, or another. */
export type InterceptorRef =
  { kind: "project"; name: string; location: Location; assigns: string[] } | { kind: "other" };

/**
 * A request property other than the input a handler reads (`req.user`), or a parameter decorator
 * that reads one; `key` is the property, compared with Passport's for the project.
 */
export type UserRead = { written: string; key: string; location: Location };

export type RouteModel = {
  method: HttpMethod;
  /** The method's path (`":id"`), or null when it is not a string literal. */
  path: string | null;
  handler: string;
  location: Location;
  pipes: PipeRead[];
  /** A file interceptor runs on the route (multer): the body is multipart form data. */
  multipart: boolean;
  params: ParamModel[];
  guards: GuardRef[];
  marks: MetaMark[];
  interceptors: InterceptorRef[];
  userReads: UserRead[];
  /** The parameters a current-user decorator gives. */
  userParams: UserParam[];
  /** `@HttpCode(204)`, as written, with its status; null when the route has none. */
  httpCode: { status: number; written: string } | null;
  /** The handler returns a value: its return type is not `void`, `undefined` or a promise of one. */
  returnsValue: boolean;
};

export type ControllerModel = {
  name: string;
  /** Where its name is: `RouterModule` routes name it by its module's `controllers`. */
  key: ClassKey;
  location: Location;
  /** The controller's path (`"users"`), or null when it is not a string literal. */
  prefix: string | null;
  pipes: PipeRead[];
  multipart: boolean;
  routes: RouteModel[];
  /** With those of its base classes. */
  guards: GuardRef[];
  marks: MetaMark[];
  /** The metadata decorators on the class whose key is not read. */
  unreadMarks: UnreadMark[];
  /** The project's NestJS has `Reflector.createDecorator` (10.2.0 and later); false when not known. */
  createDecorator: boolean;
  /** The class decorators that call a function of a package whose body is not read. */
  packageMarks: PackageMark[];
  interceptors: InterceptorRef[];
  /** The tsconfig of this file does not emit decorator metadata. */
  metadataOff: boolean;
  /** The Nest major the file runs, or null when its version is not known. */
  nestMajor: number | null;
  /** Which documented behaviours of Nest's pipes hold for the version the file runs. */
  documented: Record<DocumentedKey, DocumentedRead>;
};

/** One `NestFactory.create(…)` call: an app, and its global pipes and prefix as read. */
export type AppModel = {
  location: Location;
  /** The file it is in, as the developer names it in a fix (`main.ts`). */
  fileName: string;
  /** The module class `NestFactory.create` is given; null when it is not a class of the project by name. */
  root: ClassKey | null;
  pipes: PipeRead[];
  guards: GuardRef[];
  interceptors: InterceptorRef[];
  /** `app.setGlobalPrefix("api")`; null when none, or when it is not a literal (`prefixUnread`). */
  prefix: string | null;
  prefixUnread: boolean;
  /** The Nest major the app runs, or null when its version is not known. */
  nestMajor: number | null;
  nestVersionFrom: "installed" | "lockfile" | "declared" | null;
};

/** What a provider's scope is decided by. */
export type ScopeRead = {
  /** `@Injectable({ scope })` as written; null when no scope is written. */
  declared: "default" | "request" | "transient" | null;
  durable: boolean;
};

/** A constructor dependency of a provider class. */
export type Dependency =
  | { kind: "class"; id: string; name: string }
  /** `@Inject(REQUEST)` or `@Inject(CONTEXT)`. */
  | { kind: "request"; written: string }
  | { kind: "token"; key: string; written: string; location: Location }
  /** A class from a package other than Nest's, injected by its type: its scope is not readable. */
  | { kind: "package"; key: string; name: string; package: string; location: Location }
  /** The constructor's dependencies are not read: its base classes are followed past the limit. */
  | { kind: "unread"; reason: string; location: Location };

/** What Nest makes or keeps a singleton, and that request scope breaks. */
export type SingletonKind =
  | { kind: "strategy" }
  | { kind: "schedule"; decorator: string }
  | { kind: "gateway" }
  | { kind: "hook"; name: string }
  | { kind: "declared-default" };

/**
 * A write in a method of a provider to state that outlives the call: a field of the instance, or
 * a variable of the module.
 */
export type StateWrite = {
  target: { kind: "field" | "module"; name: string };
  /** What is written, as the code names it: `this.lastUser`, `this.stats.last`, `cache`. */
  written: string;
  /** An assignment (`=`, `+=`, `++`, `delete`), or a call of a method that changes a collection. */
  how: { kind: "assign" } | { kind: "call"; method: string };
  /** The method that writes, as written: `run`. */
  method: string;
  /**
   * A lazy initialisation (`this.x ??= …`, `if (!this.x) this.x = …`) of a value that takes nothing
   * from the method's parameters, with whether that value is a promise; null for any other write.
   */
  lazy: { promise: boolean } | null;
  location: Location;
};

/** An injectable class, as far as its scope goes. */
export type ProviderClass = {
  id: string;
  name: string;
  location: Location;
  scope: ScopeRead;
  dependencies: Dependency[];
  kinds: SingletonKind[];
  /**
   * A reason Nest may need it as a singleton that the docs of the project's NestJS version do not
   * state (or a version stateward cannot read): its scope is then "not checked"; null when none.
   */
  unstated: { what: string; reason: string; hint: string } | null;
  /** What its methods (setup hooks and the constructor aside) write that outlives a call. */
  state: StateWrite[];
};

/** A provider, module or controller class with a hook Nest calls only when the app shuts down. */
export type ShutdownClass = {
  name: string;
  location: Location;
  /** `onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown`, in that order. */
  hooks: { name: string; location: Location }[];
};

/** One `NestFactory.create*` call, as far as whether its shutdown hooks run on a signal. */
export type AppShutdown = {
  location: Location;
  /** The method, as the fix names it: `create`, `createMicroservice`. */
  factory: string;
  /** The variable that holds the app; null when none does. */
  variable: string | null;
  hooks:
    /** `app.enableShutdownHooks()`, or `app.close()` the code calls itself (on a signal). */
    | { kind: "enabled" }
    | { kind: "not-enabled" }
    | { kind: "unread"; message: string; hint: string; location: Location };
};

/** `{ provide: TOKEN, useClass | useValue | useFactory }`: what the token injects, as far as scope goes. */
export type TokenProvider = {
  key: string;
  target:
    | { kind: "class"; id: string; name: string; scope: ScopeRead }
    | { kind: "request"; written: string }
    | { kind: "static" };
};

/** The type of a config: what `validate` returns, or the `K` of `ConfigService<K>`. */
export type ConfigType = {
  name: string;
  properties: { name: string; text: string; optional: boolean }[];
};

/** A `config.get("KEY")` or `getOrThrow`. */
export type ConfigRead = {
  location: Location;
  /** The key argument. */
  keyLocation: Location;
  key: string | null;
  /** `config.get("DB_URL")`, without a leading `this.`. */
  written: string;
  /** The method and key: `get<number>("TTL")`. */
  callText: string;
  /** `T` of `get<T>(…)`, as TypeScript prints it; null without one. */
  typeArgument: string | null;
  typeArgumentWritten: string | null;
  /** `T` is `any` or `unknown`: it asserts nothing. */
  typeArgumentOpen: boolean;
  /** The `K` of a `ConfigService<K>`; null for a `ConfigService` with no type. */
  service: ConfigType | null;
  /** `{ infer: true }` or a default value: the result is typed. */
  typed: boolean;
  /** The type of the default value (`get("PORT", "3000")`: `string`); null without one. */
  defaultType: string | null;
  /** The default's type is `any` or `unknown`. */
  defaultOpen: boolean;
};

export type ConfigModel = {
  /**
   * `ConfigModule.forRoot({ validate })` with a declared return type; `load`: the call also loads
   * configs (`load: [...]`), whose keys the type does not list.
   */
  validated: (ConfigType & { location: Location; load: boolean })[];
  /** `ConfigModule.forRoot({ validationSchema })`: the property. */
  joi: Location[];
  reads: ConfigRead[];
  unread: Unread[];
  /** `process.env.X` read outside the config's `validate` and `forRoot`: the config does not cover it. */
  envReads: { written: string; location: Location }[];
};

/** A class's place in the project, as a key: its file and where its name starts. */
export type ClassKey = string;

/**
 * `@Module({ controllers: [...], imports: [...] })`: the controllers it declares and the modules of
 * the project it imports, each null when the list is not read. A module of a package is not listed.
 */
export type ModuleModel = {
  key: ClassKey;
  name: string;
  controllers: ClassKey[] | null;
  imports: ModuleImports | null;
};

/**
 * The modules of the project a module imports. `dynamic`: those imported through a call
 * (`FeatureModule.forRoot(…)`, as written), whose returned module may add imports and controllers
 * that are not read.
 */
export type ModuleImports = { keys: ClassKey[]; dynamic: string[] };

/**
 * An `APP_GUARD` provider and the module whose `@Module` lists it; null when it is written outside a
 * `@Module` decorator. It guards the routes of the apps whose module graph holds that module.
 */
export type AppGuard = { guard: GuardRef; module: ClassKey | null };

/** One route of `RouterModule.register([...])`: its path, its module, and its children. */
export type RouterRoute = { path: string; module: ClassKey | null; children: RouterRoute[] };

/** A `RouterModule.register(…)` call: its routes, or where and why they are not read. */
export type RouterRegistration =
  { kind: "read"; routes: RouterRoute[] } | { kind: "unread"; written: string; location: Location };

/** One file's part of the model. */
export type FileModel = {
  apps: AppModel[];
  /** Pipes given as `APP_PIPE` providers: they run for every route of the app. */
  appPipes: PipeRead[];
  appGuards: AppGuard[];
  appInterceptors: InterceptorRef[];
  providers: ProviderClass[];
  tokens: TokenProvider[];
  config: ConfigModel;
  controllers: ControllerModel[];
  shutdownClasses: ShutdownClass[];
  shutdowns: AppShutdown[];
  /** Passport strategies of the project. */
  strategies: StrategyModel[];
  /** Guard classes marked as authenticating (`__authenticates`). */
  markedGuards: MarkedGuard[];
  /** `PassportModule.register({ property })` calls. */
  passportProperties: PassportProperty[];
  /** The config's `authenticates` lines that name no guard the project can load, and why. */
  unloadedAuthLines: UnloadedLine[];
  /** Middleware classes (a `use` method), with the properties they assign (`req.user = …`). */
  userMiddleware: { name: string; location: Location; assigns: string[] }[];
  /** Places of the app setup the pack could not read (a conditional `useGlobalPipes`). */
  unread: Unread[];
  modules: ModuleModel[];
  routers: RouterRegistration[];
};

/** One member of a type a user is given as (`JwtPayload` in `JwtPayload | false`), as compared. */
export type UserTypeMember = {
  /** As written: `JwtPayload`. */
  text: string;
  /** Where the type it names is declared (two `User` types differ); null for any other type. */
  id: string | null;
  /** `any` or `unknown`. */
  any: boolean;
  /** Which of TypeScript's own types it is (`undefined`, `null`), read from the type; null for any other. */
  builtin: BuiltinType | null;
  /** Its properties with their types as TypeScript prints them; null when it is not an object type. */
  properties: { name: string; text: string; optional: boolean; open: boolean }[] | null;
};

/**
 * What a function gives as `request.user`, from its declared return type (`validate()`, or a
 * guard's `handleRequest`); `unread` when that type is not declared or is `any`.
 */
export type UserType =
  | { kind: "typed"; text: string; members: UserTypeMember[]; location: Location }
  | { kind: "unread"; reason: string; hint: string; location: Location };

/** A Passport strategy of the project: `class JwtStrategy extends PassportStrategy(Strategy, "jwt")`. */
export type StrategyModel = {
  name: string;
  /** Its `validate` method's name (the class name when it has none): where the guarantee is stated. */
  location: Location;
  /** The name it registers under; null when it is not a literal and the package's default is not known. */
  strategy: string | null;
  user: UserType;
};

/** A handler parameter a current-user decorator gives: `@CurrentUser() user: User`. */
export type UserParam = {
  name: string;
  location: Location;
  /** The decorator as written: `@CurrentUser()`. */
  written: string;
  /** The request property the decorator returns: `user`. */
  key: string;
  /** The parameter's type as written; `any` when it has none. */
  declared: string;
  /** The members of its type, without `undefined` and `null`. */
  members: UserTypeMember[];
  /** It is untyped, `any` or `unknown`: it claims nothing. */
  any: boolean;
  /** Its type includes `undefined`, or it is optional. */
  acceptsUndefined: boolean;
  /** Its type includes `null`. */
  acceptsNull: boolean;
  /** The decorator does not return the request property itself: why, and what would make it read. */
  unread: { reason: string; hint: string } | null;
};

/** A `PassportModule.register()` whose `property` (or options stateward cannot read) leaves where the user is not known. */
export type PassportProperty = { location: Location; reason: string; hint: string };

/** Whether a guard marked as authenticating returns `true` only after setting `request.user`. */
export type GuardProof =
  | { kind: "proven" }
  /** `return true` with no `request.user` set before it, and no public check around it. */
  | { kind: "broken"; written: string; location: Location }
  | { kind: "unread"; reason: string; hint: string; location: Location };

/** A guard class that implements the project's authentication marker (`__authenticates`). */
export type MarkedGuard = {
  /** The class's declaration id, as `GuardRef` names it. */
  id: string;
  name: string;
  location: Location;
  /** The marker interface, as written: `AuthenticationGuard`. */
  marker: string;
  /** Whether it sets each property it may set as the user (`user`, and any other it assigns). */
  proofs: { key: string; proof: GuardProof }[];
};

/** A `facts` line the config writes that applies to nothing: the line as written, and why. */
export type UnloadedLine = { line: string; reason: string; hint: string };
