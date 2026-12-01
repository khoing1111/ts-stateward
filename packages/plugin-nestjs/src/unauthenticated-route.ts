import { defineRule, option } from "@stateward/core";
import { authOf, guardProofFindings } from "./auth.js";
import { invariantAt, linkedTo } from "./stated.js";
import type { FileModel } from "./model.js";
import { projectOf, reportAll } from "./project.js";
import { readFile } from "./read.js";

const EXPLAIN = `# nestjs/convention/unauthenticated-route

A NestJS route that no guard the project states as authenticating covers and that is not marked public. Also a public decorator the guard ignores, and \`request.user\` read on a route with no guard.

\`\`\`ts example-bad
import { CanActivate, Controller, Delete, ExecutionContext, Get, Injectable, Module, Param, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
export class JwtAuthGuard extends AuthGuard("jwt") implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext) {
    return super.canActivate(context);
  }
}

@Controller("users")
export class UsersController {
  @UseGuards(JwtAuthGuard)
  @Get(":id")
  find(@Param("id") id: string) {
    return { id };
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return { id };
  }
}

@Module({ controllers: [UsersController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
\`\`\`

Register the authentication guard globally, and mark the public routes with a decorator the guard reads:

\`\`\`ts example-good
import { CanActivate, Controller, Delete, ExecutionContext, Get, Injectable, Module, Param, SetMetadata } from "@nestjs/common";
import { APP_GUARD, NestFactory, Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

const IS_PUBLIC = "isPublic";
const Public = () => SetMetadata(IS_PUBLIC, true);

type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
class JwtAuthGuard extends AuthGuard("jwt") implements CanActivate, AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    return super.canActivate(context);
  }
}

@Controller("users")
export class UsersController {
  @Public()
  @Get(":id")
  find(@Param("id") id: string) {
    return { id };
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return { id };
  }
}

@Module({ controllers: [UsersController], providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
\`\`\`

There is no quick fix: the choice between adding the authentication guard and marking the route public depends on who may call it. \`stateward routes\` lists the guards of every route.

## Why it matters

A route Nest serves with no guard answers anyone: \`DELETE /users/:id\` above deletes for any caller, and nothing fails to compile.

The rule reads only what the project states, and nothing it would have to guess. A guard authenticates for this rule when the project says so, in one of two ways:

- a class of the project implements a type with a property named \`__authenticates\` (below);
- the config's \`facts\` has \`authenticates: true\` for a guard of a package.

No guard is judged by its name, the name of its Passport strategy, a Passport option or its code: \`AuthGuard("jwt")\` and a class that extends it count only when stated. The reason is predictability: a finding rests on a statement the developer can find, and no time goes into digging for why a guard was or was not taken for authentication.

What it reports depends on what the project states and on the config:

| The project states an authenticating guard | The config turns the rule on | What it reports |
| --- | --- | --- |
| no | no | nothing: no route, no "not checked", no summary |
| no | yes | one "not checked" for the project, at the app: no guard is stated as authenticating |
| yes | either | each route that no stated guard covers and that is not marked public, and the cases below |

Each \`facts\` line with \`authenticates\` that applies to no guard (its package has no types in the project, it exports no such name, or the line is for another version) gets its own "not checked" at the app, naming the line and why, whatever else the project states.

The config turns it on by its id (\`rules: { "nestjs/convention/unauthenticated-route": "error" }\`) or with \`conventions: true\`.

It reads the guards of each route in Nest's order: \`app.useGlobalGuards(…)\`, \`APP_GUARD\` providers, \`@UseGuards\` on the controller and its base classes, and on the method, through \`applyDecorators\` and decorators of the project. It reports:

- a route that no stated guard covers and that is not marked public;
- a controller marked public with a decorator that the guard reads on the handler only;
- \`request.user\` (on an \`@Req()\` parameter) or a parameter decorator that returns it, on a route with no guard at all: it is always \`undefined\` there.

A route is marked public by a decorator that sets the value \`true\` as metadata (\`SetMetadata\`, or \`Reflector.createDecorator\`) under a key a stated guard reads with \`reflector.get\`, \`getAllAndOverride\` or \`getAllAndMerge\`; a key or a value held in a \`const\` is followed to its value. \`SetMetadata(IS_PUBLIC, false)\` marks nothing public. A global guard counts for the routes of its own app: one set with \`useGlobalGuards\` for the app that sets it, and an \`APP_GUARD\` provider for each app whose module graph holds the provider's module, from the module given to \`NestFactory.create\` through \`imports\`. A module no app imports guards nothing. A route that several apps serve counts a global guard only when every one of them has it.

The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

- the config turns the rule on and the project states no authenticating guard: once for the project (the table above);
- a guard of a package, or \`AuthGuard(…)\`, with no \`authenticates\` line: once for the guard, not for each route it guards, with the line to add. The routes it guards are not reported;
- a route whose guard is written in a form stateward does not read;
- a route marked under a public key with a value that is not read: a parameter (\`SetMetadata(IS_PUBLIC, open)\`), a call, or no argument to a decorator made with \`Reflector.createDecorator()\`, whose value then no contract states;
- an \`APP_GUARD\` provider whose apps are not read: it is written outside a \`@Module\` decorator, or a module between the app and it lists its \`imports\` or \`controllers\` in a form stateward does not read (a spread, a variable, a module returned by a function of the project), or the project has no \`NestFactory.create\` call. Once for the provider; the routes it may guard are not reported.

## What it does not catch

- routes of controllers outside the project's source, such as those a package registers: they are not seen;
- authentication done in the handler. A middleware of the project that sets the request user makes a read of it on a route with no guard "not checked": which routes \`consumer.apply(…).forRoutes(…)\` covers is not read;
- whether a guard checks the right thing: a guard stated to authenticate is trusted, as far as the guarantee \`guard-sets-user\` proves;
- a guard that reads a public key on the class only, while the mark is on the method.

## Getting the best from it

State each guard that authenticates. For a guard of the project, implement a type with the property \`__authenticates\`:

\`\`\`ts
// \`& object\`: a class cannot implement a type whose properties are all optional (TS2559).
type AuthenticationGuard = { readonly __authenticates?: true } & object;

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard { … }
\`\`\`

The guarantee \`guard-sets-user\` then holds the guard to it: \`canActivate\` returns \`true\` only after it sets \`request.user\`, or lets a public route through.

For a guard of a package, including Passport's \`AuthGuard\`, state it in the config's \`facts\`: \`facts: { "@acme/nest-kit": { JwtGuard: { authenticates: true } } }\` (\`false\` for a guard that limits or logs requests). A guard stated to authenticate counts as one marked with \`__authenticates\`, for this rule and the guarantees.

## Turn it on or off

It checks a team convention, that every route runs the guard the project states as authenticating or is marked public, so it reads only what the project states. It runs once the project states a guard, with no \`conventions: true\`. Turn it on by its id, so a project that states nothing gets the one "not checked" instead of silence; turn it off, or change its severity:

\`\`\`ts
rules: { "nestjs/convention/unauthenticated-route": "error" } // on, and says so when nothing is stated
rules: { "nestjs/convention/unauthenticated-route": "off" } // or "warning"
conventions: true // turns on every convention rule, this one included
\`\`\`
`;

const OPTIONS = {
  asked: option.boolean({
    default: false,
    convention: true,
    internal: true,
    description:
      "Set when the config turns the rule on by its id or with `conventions: true`: with no guard stated, it says so once instead of staying silent.",
  }),
};

export const unauthenticatedRoute = defineRule<FileModel, typeof OPTIONS>({
  kind: "project",
  meta: {
    description:
      "A NestJS route that no guard the project states as authenticating covers and that is not marked public. Also a public decorator the guard ignores, and `request.user` read on a route with no guard.",
    summary:
      "a NestJS route that no stated authentication guard covers and that is not marked public",
    defaultSeverity: "error",
    tier: "convention",
    whenStated: true,
    group: "guards",
    options: OPTIONS,
    explain: EXPLAIN,
  },
  summarize: (ctx) => readFile(ctx),
  check(summaries, ctx) {
    const { files, model } = projectOf(summaries);
    const found = authOf(files, model.routes);
    const [first] = model.routes;
    const location = files.flatMap((file) => file.apps)[0]?.location ?? first?.controller.location;
    // Each line the config writes for a guard that applies to none: named, with why, whatever
    // else is stated. The lines are the config's, so every file lists the same ones.
    const unloaded = [
      ...new Map(
        files.flatMap((file) => file.unloadedAuthLines).map((one) => [one.line, one]),
      ).values(),
    ];
    if (location !== undefined) {
      for (const one of unloaded) {
        ctx.unknown({
          message: `not checked: \`${one.line}\` in \`facts\` does not load: ${one.reason}`,
          hint: one.hint,
          location,
        });
      }
    }
    // Turned on by the config with nothing stated: one "not checked" for the project, not a silent pass.
    if (
      ctx.options.asked &&
      !found.states &&
      unloaded.length === 0 &&
      first !== undefined &&
      location !== undefined
    ) {
      ctx.unknown({
        message:
          "not checked: whether routes are authenticated: no guard is stated as authenticating",
        hint: "mark a guard with `__authenticates`, or add `authenticates: true` for a package guard in `facts`",
        location,
      });
    }
    // Every finding about a route stands against the invariant "every route runs an
    // authentication guard or is marked public"; one about a guard, against its `guard-sets-user`.
    reportAll(ctx, linkedTo(found, invariantAt(files, model.routes)));
    reportAll(ctx, guardProofFindings(files));
  },
});
