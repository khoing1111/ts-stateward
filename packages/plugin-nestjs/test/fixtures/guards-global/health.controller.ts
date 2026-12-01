import { Controller, Get, UseGuards } from "@nestjs/common";
import { JwtAuthGuard, Public } from "./auth.js";

// G1 in the probe: `GET /g1` answered 401 although the controller is marked public.
@UseGuards(JwtAuthGuard)
@Public()
@Controller("health")
export class HealthController {
  @Get()
  check() {
    return { ok: true };
  }
}
