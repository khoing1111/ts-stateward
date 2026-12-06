import { useEffect, useState } from "react";
// @ts-expect-error: the package is missing on purpose, as in a project whose types are not built
import type { TIssue } from "@missing/types";

type Member = { id: string; role: string };

// From supabase's `MembersView`: closing the panel keeps the member.
export function MembersView({ members }: { members: Member[] }) {
  const [showRoleUpdatePanel, setShowRoleUpdatePanel] = useState(false);
  const [memberForRoleUpdate, setMemberForRoleUpdate] = useState<Member>();
  const handleManageAccess = (member: Member) => {
    setMemberForRoleUpdate(member);
    setShowRoleUpdatePanel(true);
  };
  return (
    <>
      {members.map((member) => (
        <button key={member.id} onClick={() => handleManageAccess(member)}>
          {member.role}
        </button>
      ))}
      <p hidden={!showRoleUpdatePanel}>{memberForRoleUpdate?.role}</p>
      <button onClick={() => setShowRoleUpdatePanel(false)}>Close</button>
    </>
  );
}

declare function signIn(code: string): Promise<{ ok: boolean; error?: string }>;

// From papermark's SAML callback: a status of two literals beside a message that starts as `""`.
export function SamlCallback({ code }: { code: string | null }) {
  const [status, setStatus] = useState<"loading" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string>("");
  useEffect(() => {
    if (code) {
      void signIn(code).then((result) => {
        if (!result.ok) {
          setStatus("error");
          setErrorMessage(result.error || "SSO authentication failed.");
        }
      });
    } else {
      setStatus("error");
      setErrorMessage("No authorization code received.");
    }
  }, [code]);
  return status === "error" ? <p>{errorMessage}</p> : <p>Loading</p>;
}

// From docmost's bubble menu: at most one selector is open, 4 cases in all.
export function BubbleMenu() {
  const [isNodeSelectorOpen, setIsNodeSelectorOpen] = useState(false);
  const [isTextAlignmentSelectorOpen, setIsTextAlignmentSelectorOpen] = useState(false);
  const [isColorSelectorOpen, setIsColorSelectorOpen] = useState(false);
  const onHide = () => {
    setIsNodeSelectorOpen(false);
    setIsTextAlignmentSelectorOpen(false);
    setIsColorSelectorOpen(false);
  };
  const openNode = () => {
    setIsNodeSelectorOpen(true);
    setIsTextAlignmentSelectorOpen(false);
    setIsColorSelectorOpen(false);
  };
  const openAlignment = () => {
    setIsTextAlignmentSelectorOpen(true);
    setIsNodeSelectorOpen(false);
    setIsColorSelectorOpen(false);
  };
  const openColor = () => {
    setIsColorSelectorOpen(true);
    setIsNodeSelectorOpen(false);
    setIsTextAlignmentSelectorOpen(false);
  };
  return (
    <div onBlur={onHide}>
      <button onClick={openNode}>{isNodeSelectorOpen ? "Node" : ""}</button>
      <button onClick={openAlignment}>{isTextAlignmentSelectorOpen ? "Align" : ""}</button>
      <button onClick={openColor}>{isColorSelectorOpen ? "Color" : ""}</button>
    </div>
  );
}

type DraftIssue = { id: string; name: string };

// From plane's draft issue block: three states written together, the headline names two.
export function DraftIssueBlock({ issue }: { issue: DraftIssue }) {
  const [moveToIssue, setMoveToIssue] = useState(false);
  const [createUpdateIssueModal, setCreateUpdateIssueModal] = useState(false);
  const [issueToEdit, setIssueToEdit] = useState<DraftIssue | undefined>(undefined);
  const edit = () => {
    setIssueToEdit(issue);
    setCreateUpdateIssueModal(true);
  };
  const copy = () => {
    setCreateUpdateIssueModal(true);
  };
  const move = () => {
    setMoveToIssue(true);
    setIssueToEdit(issue);
    setCreateUpdateIssueModal(true);
  };
  const close = () => {
    setCreateUpdateIssueModal(false);
    setIssueToEdit(undefined);
    setMoveToIssue(false);
  };
  return (
    <div onBlur={close}>
      <button onClick={edit}>Edit</button>
      <button onClick={copy}>Copy</button>
      <button onClick={move}>Move</button>
      {createUpdateIssueModal && <p>{issueToEdit?.name ?? (moveToIssue ? "move" : "new")}</p>}
    </div>
  );
}

// A type whose package is missing: the state is not read, and the message says why.
export function IssuePeek({ issue }: { issue: TIssue }) {
  const [isOpen, setIsOpen] = useState(false);
  const [peeked, setPeeked] = useState<TIssue | undefined>(undefined);
  const open = () => {
    setIsOpen(true);
    setPeeked(issue);
  };
  return <button onClick={open}>{isOpen && peeked !== undefined ? "open" : "closed"}</button>;
}

// Seven tabs, at most one open: 8 cases and 8 reached rows, more than a hint or the notes show.
export function Tabs() {
  const [a, setA] = useState(false);
  const [b, setB] = useState(false);
  const [c, setC] = useState(false);
  const [d, setD] = useState(false);
  const [e, setE] = useState(false);
  const [f, setF] = useState(false);
  const [g, setG] = useState(false);
  const openA = () => { setA(true); setB(false); setC(false); setD(false); setE(false); setF(false); setG(false); };
  const openB = () => { setA(false); setB(true); setC(false); setD(false); setE(false); setF(false); setG(false); };
  const openC = () => { setA(false); setB(false); setC(true); setD(false); setE(false); setF(false); setG(false); };
  const openD = () => { setA(false); setB(false); setC(false); setD(true); setE(false); setF(false); setG(false); };
  const openE = () => { setA(false); setB(false); setC(false); setD(false); setE(true); setF(false); setG(false); };
  const openF = () => { setA(false); setB(false); setC(false); setD(false); setE(false); setF(true); setG(false); };
  const openG = () => { setA(false); setB(false); setC(false); setD(false); setE(false); setF(false); setG(true); };
  const closeAll = () => { setA(false); setB(false); setC(false); setD(false); setE(false); setF(false); setG(false); };
  return (
    <div onBlur={closeAll}>
      {[a, b, c, d, e, f, g].map((open, index) => (
        <span key={index}>{open ? "open" : ""}</span>
      ))}
      <button onClick={openA}>A</button>
      <button onClick={openB}>B</button>
      <button onClick={openC}>C</button>
      <button onClick={openD}>D</button>
      <button onClick={openE}>E</button>
      <button onClick={openF}>F</button>
      <button onClick={openG}>G</button>
    </div>
  );
}

// A state of string literals beside a result: the literal state tells the cases apart.
export function Upload({ send }: { send: () => string }) {
  const [step, setStep] = useState<"idle" | "saving">("idle");
  const [result, setResult] = useState<string | null>(null);
  const start = () => {
    setStep("saving");
    setResult(null);
  };
  const finish = () => {
    setStep("idle");
    setResult(send());
  };
  return (
    <div>
      <button onClick={start}>Save</button>
      <button onClick={finish}>Done</button>
      <p>{step === "saving" ? "Saving" : result}</p>
    </div>
  );
}

// Thirteen flags set in one function: more combinations than the rule reads.
export function Toolbar() {
  const [s1, set1] = useState(false);
  const [s2, set2] = useState(false);
  const [s3, set3] = useState(false);
  const [s4, set4] = useState(false);
  const [s5, set5] = useState(false);
  const [s6, set6] = useState(false);
  const [s7, set7] = useState(false);
  const [s8, set8] = useState(false);
  const [s9, set9] = useState(false);
  const [s10, set10] = useState(false);
  const [s11, set11] = useState(false);
  const [s12, set12] = useState(false);
  const [s13, set13] = useState(false);
  const all = () => {
    set1(true);
    set2(true);
    set3(true);
    set4(true);
    set5(true);
    set6(true);
    set7(true);
    set8(true);
    set9(true);
    set10(true);
    set11(true);
    set12(true);
    set13(true);
  };
  return (
    <button onClick={all}>
      {[s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13].filter(Boolean).length}
    </button>
  );
}

// A drop that keeps the edge while every other leave clears it: the union keeps 3 of the 4 rows.
export function DropZone() {
  const [isDraggedOver, setIsDraggedOver] = useState(false);
  const [closestEdge, setClosestEdge] = useState<string | null>(null);
  const enter = (edge: string | null) => {
    setIsDraggedOver(true);
    setClosestEdge(edge);
  };
  const leave = () => {
    setIsDraggedOver(false);
    setClosestEdge(null);
  };
  const drop = () => {
    setIsDraggedOver(false);
  };
  return (
    <div onDragEnter={() => enter("top")} onDragLeave={leave} onDrop={drop}>
      {isDraggedOver && closestEdge}
    </div>
  );
}

function usageOf(requests: number) {
  return { requests, models: [] as string[] };
}
type Usage = ReturnType<typeof usageOf>;

// The hint writes `Usage` as the code does, not the object type it stands for.
export function Review() {
  const [reviewedAt, setReviewedAt] = useState<Date | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const load = (at: Date, next: Usage | null) => {
    setReviewedAt(at);
    setUsage(next);
  };
  return (
    <button onClick={() => load(new Date(), usageOf(1))}>
      {reviewedAt?.toISOString()}
      {usage?.requests}
    </button>
  );
}

// Two flags: the case where both are true is named by the one only it holds.
export function Pull() {
  const [pulling, setPulling] = useState(false);
  const [pulledOnce, setPulledOnce] = useState(false);
  const pull = () => {
    setPulling(true);
    setPulledOnce(true);
    setTimeout(() => setPulling(false), 500);
  };
  return <div className={pulling ? "down" : pulledOnce ? "still" : "swing"} onClick={pull} />;
}
