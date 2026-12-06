import { useEffect, useState } from "react";
import { search } from "./api.js";

// From plane: `isSearching` starts false and is only ever set to false again, so it is a constant
// and says nothing about `isLoading`.
export function SearchModal() {
  const [isLoading, setIsLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const handleSearch = () => {
    setIsLoading(true);
    search().finally(() => {
      setIsSearching(false);
      setIsLoading(false);
    });
  };
  return (
    <p onClick={handleSearch}>
      {isLoading ? "loading" : ""}
      {isSearching ? "searching" : ""}
    </p>
  );
}

type ColorType = "font" | "background";

// From react-admin: closing the dialog keeps `colorType`. Only the initial values pair a closed
// dialog with `"font"`: a default, not a value a write puts back, so there is no claim.
export function ColorButtons() {
  const [showDialog, setShowDialog] = useState<boolean>(false);
  const [colorType, setColorType] = useState<ColorType>("font");
  const display = (next: ColorType) => {
    setShowDialog(true);
    setColorType(next);
  };
  const close = () => {
    setShowDialog(false);
  };
  return (
    <p onClick={() => display("background")} onBlur={close}>
      {showDialog ? colorType : ""}
    </p>
  );
}

// From lobe-chat: the claim is about `step` and `completion`; `title` is declared first and set
// in runs of its own, and an effect starts an unnamed async function.
export function ShareDevice({ ready }: { ready: boolean }) {
  const [title, setTitle] = useState("");
  const [step, setStep] = useState<"form" | "done">("form");
  const [completion, setCompletion] = useState<string | null>(null);
  const rename = (next: string) => {
    setTitle(next);
    setStep("form");
    setCompletion(null);
  };
  const clear = () => {
    setTitle("");
  };
  useEffect(() => {
    if (!ready) return;
    void (async () => {
      setStep("done");
      setCompletion("shared");
    })();
  }, [ready]);
  return (
    <p onClick={() => rename("x")} onBlur={clear}>
      {title}
      {step === "done" ? completion : ""}
    </p>
  );
}
