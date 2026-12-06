import { useState } from "react";
import { deleteAccount, refresh, signOut, showToast } from "./api.js";

const errorMessages: Record<string, string> = { locked: "The account is locked" };

export function ProfileView() {
  const [hasDeleteErrors, setHasDeleteErrors] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState("");

  const onDeleteSuccess = async () => {
    await refresh();
    showToast("Your account was deleted");
    setHasDeleteErrors(false);
    signOut();
  };

  const onDeleteError = (error: Error) => {
    setHasDeleteErrors(true);
    setDeleteErrorMessage(errorMessages[error.message]);
  };

  return (
    <div>
      {hasDeleteErrors && <p role="alert">{deleteErrorMessage}</p>}
      <button onClick={() => deleteAccount().then(onDeleteSuccess, onDeleteError)}>Delete</button>
    </div>
  );
}
