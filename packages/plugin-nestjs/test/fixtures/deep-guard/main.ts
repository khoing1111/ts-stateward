// A guard nine classes below the class that states `__authenticates`: past the limit of the
// follow, so whether it authenticates is not checked; one eight classes below is read.
import { Controller, Get, Module, UseGuards } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";

type AuthenticationGuard = { readonly __authenticates?: true } & object;

export class G1 extends AuthGuard("jwt") implements AuthenticationGuard {}
export class G2 extends G1 {}
export class G3 extends G2 {}
export class G4 extends G3 {}
export class G5 extends G4 {}
export class G6 extends G5 {}
export class G7 extends G6 {}
export class G8 extends G7 {}
export class G9 extends G8 {}

@Controller("deep")
export class DeepController {
  @UseGuards(G8)
  @Get("eight")
  eight() {
    return {};
  }

  @UseGuards(G9)
  @Get("nine")
  nine() {
    return {};
  }
}

@Module({ controllers: [DeepController] })
class AppModule {}

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
