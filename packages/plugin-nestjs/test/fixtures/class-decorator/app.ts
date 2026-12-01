import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  Post,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { KitRolesGuard, ROLES } from "@acme/nest-kit";

export const PERMISSIONS = "permissions";
export const HasPermissions = (...names: string[]) => SetMetadata(PERMISSIONS, names);
export const Scopes = Reflector.createDecorator<string[]>();

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const needed = this.reflector.get<string[]>(PERMISSIONS, context.getHandler());
    const scopes = this.reflector.get(Scopes, context.getHandler());
    return needed === undefined && scopes === undefined;
  }
}

@Injectable()
export class ClassAwareGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<string[]>(PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    return needed === undefined;
  }
}

@Controller("issues")
@UseGuards(PermissionGuard)
@HasPermissions("issues:read")
export class IssuesController {
  @Get()
  list() {
    return [];
  }

  @Get(":id")
  find() {
    return {};
  }

  @Post()
  @HasPermissions("issues:write")
  create() {
    return {};
  }
}

@Controller("projects")
@UseGuards(PermissionGuard)
@Scopes(["projects"])
export class ProjectsController {
  @Get()
  list() {
    return [];
  }

  @Get(":id")
  find() {
    return {};
  }
}

@Controller("labels")
@UseGuards(ClassAwareGuard)
@HasPermissions("labels:read")
export class LabelsController {
  @Get()
  list() {
    return [];
  }
}

const area = "teams";

@Controller("teams")
@UseGuards(PermissionGuard)
@SetMetadata(`permission:${area}`, true)
export class TeamsController {
  @Get()
  list() {
    return [];
  }
}

@Controller("roles")
@UseGuards(KitRolesGuard)
@SetMetadata(ROLES, ["admin"])
export class RolesController {
  @Get()
  list() {
    return [];
  }
}

@Module({
  controllers: [IssuesController, ProjectsController, LabelsController, TeamsController, RolesController],
})
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
