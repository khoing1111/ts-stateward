import { records } from "@stateward/plugin-records";
import { unions } from "@stateward/plugin-unions";

export default {
  preset: "recommended",
  // The switches here have a `default`: the team convention that checks one is on.
  conventions: true,
  plugins: [unions(), records()],
  include: ["src/**"],
  rollout: true,
};
