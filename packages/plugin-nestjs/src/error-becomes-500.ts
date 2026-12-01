import { defineRule, option } from "@stateward/core";
import type { ThrowsAnalysis } from "@stateward/plugin-errors";
import { errorFindings } from "./errors-500.js";
import { reportAll } from "./project.js";
import { readErrorRoutes } from "./read-errors.js";
import type { ErrorRoutesFile } from "./read-errors.js";

const EXPLAIN = `# nestjs/error-becomes-500

An error a NestJS route handler can throw that is neither an \`HttpException\` nor caught by an exception filter of the route: NestJS answers it with 500 Internal Server Error.

\`\`\`ts example-bad
import { Body, Controller, Injectable, Module, Post } from "@nestjs/common";

export class CardDeclinedError extends Error {}

@Injectable()
export class PaymentsService {
  charge(amount: number): string {
    if (amount > 1000) throw new CardDeclinedError("card declined");
    return "paid";
  }
}

@Controller("payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  pay(@Body("amount") amount: number) {
    return this.paymentsService.charge(amount);
  }
}

@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class AppModule {}
\`\`\`

Make the error an \`HttpException\` subclass, so it carries its status:

\`\`\`ts example-good
import { Body, Controller, Injectable, Module, Post, UnprocessableEntityException } from "@nestjs/common";

export class CardDeclinedError extends UnprocessableEntityException {}

@Injectable()
export class PaymentsService {
  charge(amount: number): string {
    if (amount > 1000) throw new CardDeclinedError("card declined");
    return "paid";
  }
}

@Controller("payments")
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  pay(@Body("amount") amount: number) {
    return this.paymentsService.charge(amount);
  }
}

@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class AppModule {}
\`\`\`

The other fix keeps the error class as it is and adds an exception filter with \`@Catch(CardDeclinedError)\` that sends the status: register it with \`@UseFilters\` on the controller or the method, \`app.useGlobalFilters(…)\` or an \`APP_FILTER\` provider. For an error from a package, such as TypeORM's \`QueryFailedError\`, catch it in the service and throw an \`HttpException\` subclass, or add the filter. For a plain \`Error\` only the first fix is given: \`@Catch(Error)\` would also catch every \`HttpException\`. There is no quick fix: which status an error means is your call.

## Why it matters

NestJS sends every error a handler throws, or a promise it returns rejects with, to the exception filters of the route. When none of them catches it, NestJS's built-in global exception filter answers, as the NestJS docs describe it (Exception filters): an \`HttpException\`, or a class that extends it, gets its own status and message, and any other error gets 500 with \`{ "statusCode": 500, "message": "Internal server error" }\`. A filter with \`@Catch\` of the error's class, or of a class it extends, catches it, and a filter with \`@Catch()\` catches every error.

A 500 says the server failed. For an expected error, such as a declined card or a duplicate key, the client cannot tell that its request was the problem, retries what will fail again, and the error is logged as a server failure. The fix is to say which status the error means.

The rule reads what each route handler can throw, or reject with, from the errors pack (\`errors/throws\`): through the services it calls, across files, and into packages. It checks the code you own and knows a package only by what it promises. An error counts when it comes from a \`throw\` in your code, a \`@throws\` tag on one of your functions, a class or call your config's \`facts\` state (a \`QueryFailedError\` from TypeORM's \`save()\` once a line states it), or the platform's facts and a pack's model. A package call whose errors no \`facts\` line states is left out of the route's answer: the route is judged on what is known. The run counts such routes in one line, "12 places call package functions whose errors are not stated (nestjs/error-becomes-500 12); \`stateward coverage --facts\` lists them", and \`stateward coverage --facts\` gives the lines to add. It reports an error only when it is sure the handler can throw it, once per route, at the handler. The notes show the call in the handler it comes from and the \`throw\` (or the call of a package) that makes it. A \`throw\` no value reaches, such as the \`default\` of a \`switch\` that handles every value of an enum, is not counted.

It counts an error as handled when:

- its class, or a class it extends, declares a \`statusCode\` field, on NestJS 8 to 11: the NestJS docs of those versions say the default filter sends an error's \`statusCode\` and \`message\`. The NestJS 12 docs say this only for an error in the shape \`http-errors\` produces, so on 12 such a class of the project is "not checked", as it is with an unknown NestJS version;
- its class extends \`HttpException\` (all of \`NotFoundException\`, \`UnprocessableEntityException\` and the other exceptions of \`@nestjs/common\` do), or it comes from the \`http-errors\` package, whose status the default filter reads;
- an exception filter of the route catches its class or a class it extends: \`@Catch(CardDeclinedError)\` on a filter registered with \`app.useGlobalFilters(…)\`, an \`APP_FILTER\` provider, or \`@UseFilters\` on the controller, a class it extends, or the method;
- a filter of the route catches every error: \`@Catch()\` with no arguments, or no \`@Catch\` at all. Such a filter chooses the status itself, so the route is not reported.

An \`APP_FILTER\` provider, and \`app.useGlobalFilters(…)\`, count for every route of the project: the rule does not read which modules the app's root module imports, so a filter provided in a module the app does not load is still counted.

It is an add-on, off by default, and needs the errors pack in \`plugins\`. The pack is experimental: its findings have not yet been measured on enough real projects.

## When it says “not checked”

One finding per route, listing up to three reasons:

- a call the errors pack cannot follow (a package without types, a callback): state what it throws with \`@throws {ErrorClass}\` on a function of the project, or import the package so its types load. With the option \`unstatedCalls: "not-checked"\`, a package call no \`facts\` line states is one too, and the hint gives the line, named as the file imports the function, with the version the project runs: \`facts: { "typeorm": { "@versions": "0.3.17", "Repository.save": { rejects: ["ErrorClass"] } } }\`;
- a package call whose \`facts\` are for other versions of the package than the project runs (\`"@versions"\`): check them against this version, then add it to the range;
- an error that may already be caught by a test the errors pack does not decide (\`if (error instanceof Error && error.message === "missing") return null\`): test it with \`instanceof\` of its class;
- an error class whose parent class cannot be followed: a package's class is followed through its declarations (\`.d.ts\`), from the package root; when they do not say, state its parent in the config, for the version the project runs: \`facts: { "@acme/kit": { "@versions": "2.1.0", KitError: { extends: "KitBaseError" } } }\`;
- an exception filter whose \`@Catch\` arguments are not classes, or a filter from a package (its \`@Catch\` is not read): state what a package's filter catches with \`facts\` in the config, \`facts: { "@acme/nest-kit": { AxiosErrorExceptionFilter: { catches: ["package:axios#AxiosError"] } } }\`. A class is named as \`errors/throws\` names it: \`package:<package>#<Class>\`, or a bare name, which is a class of the filter's package or a platform error such as \`Error\`; \`["*"]\` catches every error. A project filter that extends the package's filter is read the same way;
- an interceptor of the project on the route (\`@UseInterceptors\`, \`useGlobalInterceptors\` or \`APP_INTERCEPTOR\`) that calls rxjs's \`catchError\`: it may turn the error into a response or another error;
- a route declared in a class the controller extends, and an \`@Sse\` route: one finding each, at the method.

Without the errors pack in \`plugins\`, the rule reports once that it is not checked and names the pack to add.

## What it does not catch

- errors the errors pack cannot see: errors of the runtime itself (a \`TypeError\` from reading a property of \`undefined\`), and calls it reports as not followed;
- errors of a package call that no \`facts\` line states: its code is not read, so the route is judged without them and counted in the run's line;
- the platform's own errors other than \`Error\` that a call into the platform raises (TypeScript's lib, Node's modules, the config's \`platform\`), such as a \`RangeError\` from \`toFixed\` or a \`TypeError\` from \`new URL\`: they come from its checks of arguments, a bug or a bad setting, for which 500 is the answer. One the project throws itself (\`throw new TypeError(…)\`), or one a package's \`facts\` line states, is reported;
- filters registered in ways not read: a filter given by \`useFactory\`, or built in a function; a global filter counts for every route of the project, even with two apps or in a module the app does not import;
- whether a filter answers with a useful status: a filter that catches an error is trusted, including one that calls \`super.catch\` and so answers 500 again;
- GraphQL resolvers, microservice handlers and gateways: their errors are handled differently, and the rule reads HTTP routes only;
- errors thrown in guards, pipes, interceptors and middleware.

## Turn it on or off

\`\`\`ts
plugins: [errors(), nestjs()] // the errors pack works out what each handler throws
addons: ["nestjs/error-becomes-500"]
rules: { "nestjs/error-becomes-500": "warning" } // on, as a warning
rules: { "nestjs/error-becomes-500": ["error", { unstatedCalls: "not-checked" }] } // a route that calls a package function no facts line states is "not checked"
\`\`\`
`;

const OPTIONS = {
  unstatedCalls: option.string({
    default: "summary",
    oneOf: ["summary", "not-checked"],
    description:
      'What a package call whose errors no `facts` line states does to a route. "summary": the route is judged on what is known, and the run counts such routes in one line. "not-checked": the route is "not checked".',
  }),
};

export const errorBecomes500 = defineRule<
  ErrorRoutesFile,
  typeof OPTIONS,
  string,
  { "errors/throws": ThrowsAnalysis }
>({
  kind: "project",
  meta: {
    description:
      "An error a NestJS route handler can throw that is neither an `HttpException` nor caught by an exception filter of the route: NestJS answers it with 500 Internal Server Error.",
    summary: "an error a route can throw that NestJS answers with 500",
    defaultSeverity: "error",
    tier: "addon",
    addon: "error-becomes-500",
    group: "responses",
    explain: EXPLAIN,
    options: OPTIONS,
  },
  reads: ["errors/throws"],
  summarize: (ctx) => readErrorRoutes(ctx),
  check(summaries, ctx) {
    const found = errorFindings(
      summaries,
      ctx.analyses["errors/throws"],
      ctx.options.unstatedCalls,
    );
    reportAll(ctx, found);
    for (const place of found.unstated) ctx.unstated(place);
  },
});
