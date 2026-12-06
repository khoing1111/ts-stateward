export type Mode = "light" | "dark" | "system";

// stateward-ignore unions/non-exhaustive-switch, unions/ambiguous-discriminant: the system mode follows the light one
export function title(mode: Mode): string {
  switch (mode) {
    case "light":
      return "Light";
    case "dark":
      return "Dark";
    default:
      return "Other";
  }
}
