import { useEffect, useRef, useState } from "react";
import { api, errorText, type ComputerAccepted, type ComputerPairing, type Settings } from "../api";

interface Props {
  /** Applies the settings each command returns. */
  onPaired: (s: Settings) => void;
  onClose: () => void;
  /** The relay in use runs tunnels (ADR-006); without it the new pairing
   *  stays out of the send list and the sheet says so. */
  tunnelSupported: boolean;
}

/** Show a pairing code ("this computer") or paste one from another desktop. */
type Mode = "pick" | "show" | "paste";

/**
 * Pair a computer for cross-network tunnels (ADR-006). Either direction:
 * show a code and confirm theirs, or accept theirs and show a confirm code
 * back. Both sides end up holding the same tunnel secret and each other's
 * fingerprint. The pairing code carries the tunnel secret — treat it like
 * a password; the confirm code carries only an HMAC tag, safe to show.
 */
/** Shown when the relay in use can't serve tunnels: the pairing works, but
 *  the send list stays computer-free until the operator enables them. */
function HintTunnelsOff() {
  return (
    <p className="hint bad">
      Tunnels need a relay with tunnels enabled (YON_TUNNEL=1) — self-host or ask the operator.
      This pairing stays out of the send list until then.
    </p>
  );
}

export default function PairComputerSheet({ onPaired, onClose, tunnelSupported }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>("pick");
  const [pairing, setPairing] = useState<ComputerPairing | null>(null);
  const [accepted, setAccepted] = useState<ComputerAccepted | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [confirmInput, setConfirmInput] = useState("");
  const [peerName, setPeerName] = useState("My other computer");
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => ref.current?.showModal(), []);

  /** Closing while a code is showing drops the pending pairing. */
  async function close() {
    if (mode === "show" && pairing && !confirmed) {
      try {
        onPaired(await api.cancelPairComputer());
      } catch {
        /* the pending code expires on its own */
      }
    }
    onClose();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Couldn't copy. Select the code and copy it by hand.");
    }
  }

  async function start() {
    setError(null);
    setBusy(true);
    try {
      setPairing(await api.pairComputerStart());
      setMode("show");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function accept() {
    setError(null);
    setBusy(true);
    try {
      const result = await api.pairComputerAccept(codeInput.trim(), peerName);
      setAccepted(result);
      onPaired(result.settings);
      setConfirmed(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setError(null);
    setBusy(true);
    try {
      const s = await api.pairComputerConfirm(confirmInput.trim(), peerName);
      onPaired(s);
      setConfirmed(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="pair-computer-title"
      onCancel={(e) => {
        e.preventDefault();
        // WHY: opened from Settings, this dialog sits inside Settings' <dialog>
        // and React passes `cancel` up to it too — Esc would close both.
        e.stopPropagation();
        void close();
      }}
    >
      {confirmed && accepted ? (
        <div className="pair paired" role="status">
          <span className="paired-check" aria-hidden>
            ✓
          </span>
          <h2 id="pair-computer-title">Paired</h2>
          {!tunnelSupported && <HintTunnelsOff />}
          <p className="hint">
            Paste the confirm code on {peerName === "" ? "the other computer" : peerName} to finish.
            Until then the pairing isn't complete.
          </p>
          <p className="code" style={{ wordBreak: "break-all" }}>
            {accepted.confirm_code}
          </p>
          <button type="button" className="link" onClick={() => void copy(accepted.confirm_code)}>
            {copied === accepted.confirm_code ? "Copied" : "Copy confirm code"}
          </button>
          {error && <p className="hint bad">{error}</p>}
          <div className="actions">
            <button type="button" className="primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : confirmed ? (
        <div className="pair paired" role="status">
          <span className="paired-check" aria-hidden>
            ✓
          </span>
          <h2 id="pair-computer-title">Paired</h2>
          {!tunnelSupported && <HintTunnelsOff />}
          <p className="hint">
            {peerName} can now reach this computer through the relay. It appears here and on the
            other computer.
          </p>
          <div className="actions">
            <button type="button" className="primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : mode === "pick" ? (
        <div className="pair">
          <h2 id="pair-computer-title">Pair a computer</h2>
          <p className="hint">
            Send files to another Mac or Windows PC over the internet — no cloud in between. Both
            computers need Yon open.
          </p>
          {error && <p className="hint bad">{error}</p>}
          <div className="actions">
            <button type="button" className="quiet" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setMode("paste");
              }}
            >
              Paste a code
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void start()}>
              Show a code
            </button>
          </div>
        </div>
      ) : mode === "paste" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void accept();
          }}
        >
          <h2 id="pair-computer-title">Paste the pairing code</h2>
          <p className="hint">
            On the other computer: Settings → Paired computers → Show a code. Paste that code here.
          </p>
          <label className="field">
            <span>Pairing code</span>
            <input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              spellCheck={false}
              autoFocus
            />
          </label>
          <label className="field">
            <span>Name for that computer</span>
            <input value={peerName} maxLength={63} onChange={(e) => setPeerName(e.target.value)} />
          </label>
          {error && <p className="hint bad">{error}</p>}
          <div className="actions">
            <button type="button" className="quiet" onClick={() => setMode("pick")}>
              Back
            </button>
            <button type="submit" className="primary" disabled={busy || codeInput.trim() === ""}>
              Pair
            </button>
          </div>
        </form>
      ) : pairing ? (
        <div className="pair">
          <h2 id="pair-computer-title">Show the code</h2>
          <p className="code" style={{ wordBreak: "break-all" }}>
            {pairing.code}
          </p>
          <button type="button" className="link" onClick={() => void copy(pairing.code)}>
            {copied === pairing.code ? "Copied" : "Copy code"}
          </button>
          <p className="hint">
            On the other computer: Settings → Paired computers → Paste a code. When it shows a
            confirm code, paste it here. The code stops working in{" "}
            {Math.floor(pairing.expires_in / 60)} minutes.
          </p>
          <p className="hint bad">
            Treat this code like a password: anyone who gets it can pair with this computer until
            you forget them.
          </p>
          <label className="field">
            <span>Confirm code from the other computer</span>
            <input
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>Name for that computer</span>
            <input value={peerName} maxLength={63} onChange={(e) => setPeerName(e.target.value)} />
          </label>
          {error && <p className="hint bad">{error}</p>}
          <div className="actions">
            <button type="button" className="quiet" onClick={() => void close()}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || confirmInput.trim() === ""}
              onClick={() => void confirm()}
            >
              Confirm
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
