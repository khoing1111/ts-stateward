import { createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";

export const Tenant = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request: { body: { tenant?: unknown } } = context.switchToHttp().getRequest();
  return request.body.tenant;
});
