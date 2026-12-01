import { createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";

type Request = {
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  workspace?: unknown;
  user?: { id: string };
};

function getRequest(context: ExecutionContext): Request {
  return context.switchToHttp().getRequest();
}

// Twenty src/engine/decorators/auth/auth-workspace.decorator.ts: the value a guard set.
export const AuthWorkspace = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request = getRequest(context);
  if (request.workspace === undefined) throw new Error("no workspace");
  return request.workspace;
});

export const CurrentUserId = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const user = getRequest(context).user;
  return user === undefined ? null : user.id;
});

// Reads the query string: input.
export const Filter = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => getRequest(context).query["filter"],
);

// Reads a header: input.
export const Locale = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request = getRequest(context);
  return request.headers["accept-language"];
});

// Returns what a helper gives: not read.
export const Whole = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  getRequest(context),
);

function factory(_data: unknown, context: ExecutionContext): unknown {
  return context.switchToHttp().getRequest();
}

const shared: { factory: typeof factory } = { factory };

// A factory held elsewhere: not read.
export const Elsewhere = createParamDecorator(shared.factory);
