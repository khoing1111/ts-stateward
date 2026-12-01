// Probe: `nest4-singleton.ts` (NestJS 12.5.1): a second request read the `lastUser` the first set.
import { Inject, Injectable, Module } from "@nestjs/common";

let lastRun = 0;
const seen = new Set<string>();

@Injectable()
export class Mailer {
  send(to: string) {
    return to;
  }
}

@Injectable()
export class ReportService {
  private lastUser = "";
  private readonly items: string[] = [];
  private readonly stats = { last: "" };
  private readonly byId = new Map<string, number>();
  private count = 0;

  constructor(private readonly mailer: Mailer) {}

  run(user: string) {
    this.lastUser = user;
    this.mailer.send(user);
    return this.lastUser;
  }

  rerun(user: string) {
    this.lastUser = user.trim();
  }

  add(item: string) {
    this.items.push(item);
    this.stats.last = item;
    this.byId.set(item, this.items.length);
    this.count++;
  }

  mark(id: string) {
    lastRun = Date.now();
    seen.add(id);
  }
}

@Injectable()
export class TokenUser {
  private cache: string[] = [];

  constructor(@Inject("MAILER_TRANSPORT") readonly transport: unknown) {}

  remember(value: string) {
    this.cache.push(value);
  }
}

@Module({ providers: [Mailer, ReportService, TokenUser] })
export class AppModule {}
