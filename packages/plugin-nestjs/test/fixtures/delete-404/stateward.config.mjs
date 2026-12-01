// The packs as built: `pnpm run build` writes them before the tests run.
import { errors } from "@stateward/plugin-errors";
import { nestjs } from "../../../dist/index.js";

export default {
  preset: "recommended",
  plugins: [errors(), nestjs()],
  addons: ["nestjs/delete-returns-404"],
};
