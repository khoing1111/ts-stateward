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
import { KitRolesGuard, KitScopes } from "@acme/nest-kit";

// The key is built at run time: a guard's read cannot be matched to it.
export const HasPermission = (area: string) => SetMetadata(`permission:${area}`, true);

// Made with `Reflector.createDecorator()`: the decorator is its own key.
export const Areas = Reflector.createDecorator<string[]>();

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permitted = this.reflector.get<boolean>("permission:teams", context.getHandler());
    // A package's decorator made with `Reflector.createDecorator()`, read by the decorator itself.
    const scopes = this.reflector.get(KitScopes, context.getHandler());
    return permitted === true && scopes !== undefined;
  }
}

@Controller("teams")
@UseGuards(PermissionGuard)
@HasPermission("teams")
export class TeamsController {
  @Get()
  list() {
    return [];
  }
}

@Controller("scopes")
@UseGuards(PermissionGuard)
@KitScopes(["scopes:read"])
export class ScopesController {
  @Get()
  list() {
    return [];
  }
}

// A package guard whose facts say it reads what the project's `Areas` sets, from the handler.
@Controller("areas")
@UseGuards(KitRolesGuard)
@Areas(["north"])
export class AreasController {
  @Get()
  list() {
    return [];
  }
}

function keyOf(area: string): string {
  return `permission:${area}`;
}

// Keys made at run time in other ways: a function's result, a `const` inside the decorator, a
// parameter.
export const ByCall = (area: string) => SetMetadata(keyOf(area), true);
export const ByLocal = (area: string) => {
  const key = keyOf(area);
  return SetMetadata(key, true);
};
export const ByParameter = (key: string) => SetMetadata(key, true);

@Controller("calls")
@UseGuards(PermissionGuard)
@ByCall("calls")
@ByLocal("calls")
@ByParameter("permission:calls")
export class CallsController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [TeamsController, ScopesController, AreasController, CallsController] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
