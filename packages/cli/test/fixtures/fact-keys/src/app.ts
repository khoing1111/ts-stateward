// Package calls no `facts` line states, each reached in another way: a guard and a service by a
// deep path, a default re-exported by a project module, a global some module exports, a global
// no module exports, three calls in one route (a sync method, a constructor, an async method),
// a module loaded with `require`, which has no types; a package with two sets of typings, called
// as a guard, a default's method and an instance's method; and a callable module re-exported by a
// project module, called in a chain.
import { CanActivate, Controller, ExecutionContext, Get, Injectable, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { PermissionGuard } from "deepkit/lib/security/permission.guard";
import { AuditEntry, AuditLog } from "deepkit/lib/audit/audit-log";
import daytime from "./common/daytime";
import dual, { isDualError } from "dualkit";
import stamp from "./common/stamp";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

// The project states this guard: so the rule reads the project, and `PermissionGuard` is asked about.
@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    request.user = { session: true };
    return true;
  }
}

@Controller("status")
@UseGuards(SessionGuard)
export class StatusController {
  @Get()
  status(): string {
    return "ok";
  }
}

const legacy = require("legacykit");
const client = dual.create();

@Injectable()
export class ReportsService {
  constructor(private readonly audit: AuditLog) {}

  async record(text: string): Promise<void> {
    this.audit.note(text);
    new AuditEntry(text);
    await this.audit.write(text);
  }
}

@Controller("reports")
@UseGuards(PermissionGuard)
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly audit: AuditLog,
  ) {}

  @Get("deep")
  async deep(): Promise<string> {
    await this.audit.write("deep");
    return "ok";
  }

  @Get("day")
  day(): string {
    return daytime("2026-11-26").label;
  }

  @Get("bytes")
  bytes(): number {
    return ByteBlock.from("abc").size;
  }

  @Get("words")
  words(): string[] {
    return WordList.split("a b");
  }

  @Get("three")
  async three(): Promise<string> {
    await this.reports.record("three");
    return "ok";
  }

  @Get("dual")
  async dualRoute(): Promise<string> {
    try {
      return await dual.get("/dual");
    } catch (error) {
      if (isDualError(error)) return "";
      throw error;
    }
  }

  @Get("instance")
  async instance(): Promise<string> {
    return client.get("/instance");
  }

  @Get("chain")
  chain(): string {
    return stamp("2026-11-26").add(1).format();
  }

  @Get("saved")
  async saved(): Promise<string> {
    return stamp("2026-11-26").add(1).save();
  }

  @Get("legacy")
  legacy(): number {
    return legacy.run();
  }
}

@Module({ controllers: [ReportsController, StatusController], providers: [ReportsService, AuditLog] })
class AppModule {}

export async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
