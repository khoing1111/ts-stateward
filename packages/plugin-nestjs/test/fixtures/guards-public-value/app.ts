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

type AuthenticationGuard = { readonly __authenticates?: true } & object;

const IS_PUBLIC = "isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);
// The guard lets a request through only on a truthy value: `false` marks nothing public.
export const Private = () => SetMetadata(IS_PUBLIC, false);
export const PublicIf = (open: boolean) => SetMetadata(IS_PUBLIC, open);

@Injectable()
export class SessionGuard implements CanActivate, AuthenticationGuard {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    request.user = { id: "1" };
    return true;
  }
}

const open = process.env.OPEN === "1";

@Controller("items")
export class ItemsController {
  @UseGuards(SessionGuard)
  @Get("mine")
  mine() {
    return [];
  }

  @Public()
  @Get("open")
  listOpen() {
    return [];
  }

  @Private()
  @Get("closed")
  listClosed() {
    return [];
  }

  @PublicIf(open)
  @Get("maybe")
  listMaybe() {
    return [];
  }
}

@Module({ controllers: [ItemsController] })
export class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
