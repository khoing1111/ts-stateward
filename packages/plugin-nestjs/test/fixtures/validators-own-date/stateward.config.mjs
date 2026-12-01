// The pack as built: `pnpm run build` writes it before the tests run.
import { nestjs } from "../../../dist/index.js";

export default {
  preset: "recommended",
  plugins: [nestjs()],
};
