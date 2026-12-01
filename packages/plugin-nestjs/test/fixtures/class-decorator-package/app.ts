import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from "@nestjs/common";
import { APP_GUARD, NestFactory, Reflector } from "@nestjs/core";
import { Audited, HasPermissions, PermsGuard, SessionGuard } from "@acme/perm-kit";

export const PERMISSIONS = "permissions";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    return this.reflector.get<string[]>(PERMISSIONS, context.getHandler()) === undefined;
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

const Guarded = (...names: string[]) =>
  applyDecorators(UseGuards(PermissionGuard), HasPermissions(...names));

// The package's decorator may set a key `PermissionGuard` reads from the handler only.
@Controller("issues")
@UseGuards(PermissionGuard)
@HasPermissions("issues:read")
export class IssuesController {
  @Get()
  list() {
    return [];
  }
}

@Controller("teams")
@Guarded("teams:read")
export class TeamsController {
  @Get()
  list() {
    return [];
  }
}

// Its guard reads the class too: whatever `Audited` sets is seen.
@Controller("labels")
@UseGuards(ClassAwareGuard)
@Audited()
export class LabelsController {
  @Get()
  list() {
    return [];
  }
}

// No guard of these routes reads a key of the project.
@Controller("reports")
@Audited()
export class ReportsController {
  @Get()
  list() {
    return [];
  }
}

// The package's own guard reads what the package's decorator sets: its facts say from where.
@Controller("projects")
@UseGuards(PermsGuard)
@HasPermissions("projects:read")
export class ProjectsController {
  @Get()
  list() {
    return [];
  }

  @Get(":id")
  @HasPermissions("projects:read")
  find() {
    return null;
  }
}

// A decorator of the project whose key is computed: the package guard's facts can name it.
export function RequirePlan(plan: string) {
  return SetMetadata(`plan:${plan}`, true);
}

@Controller("billing")
@UseGuards(PermsGuard)
@RequirePlan("pro")
export class BillingController {
  @Get()
  list() {
    return [];
  }

  @Get("invoices")
  invoices() {
    return [];
  }
}

@Controller("health")
@SetMetadata('public', true)
export class HealthController {
  @Get()
  check() {
    return "ok";
  }
}

@Module({
  controllers: [
    IssuesController,
    TeamsController,
    LabelsController,
    ReportsController,
    ProjectsController,
    BillingController,
    HealthController,
  ],
  providers: [{ provide: APP_GUARD, useClass: SessionGuard }],
})
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
