import { errors } from "@stateward/plugin-errors";

export default {
  preset: "recommended",
  plugins: [errors()],
  include: ["src/**"],
};
