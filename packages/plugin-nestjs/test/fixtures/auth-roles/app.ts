import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";

/** A guard that sets `request.user`: stated, so its routes count as authenticated. */
export type AuthenticationGuard = { readonly __authenticates?: true } & object;

export const ROLES = "roles";
export const Roles = (...roles: string[]) => SetMetadata(ROLES, roles);
export const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.get<boolean>(IS_PUBLIC, context.getHandler())) return true;
    const request = context.switchToHttp().getRequest<{ user?: { roles: string[] } }>();
    const roles = this.reflector.get<string[]>(ROLES, context.getHandler()) ?? [];
    return request.user !== undefined && roles.every((role) => request.user?.roles.includes(role));
  }
}

@Controller("admin")
@UseGuards(SessionGuard)
@Roles("admin")
export class AdminController {
  @Get()
  list() {
    return [];
  }
}

@Controller("health")
@UseGuards(SessionGuard)
@Public()
export class HealthController {
  @Get()
  check() {
    return "ok";
  }
}

@Module({ controllers: [AdminController, HealthController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
