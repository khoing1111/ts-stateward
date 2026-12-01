type Status = "idle" | "loading" | "failed";

export function show(status: Status, render: (text: string) => void): void {
  switch (status) {
    case "idle":
      render("Idle");
      break;
    case "loading":
      render("Loading");
      break;
  }
}
