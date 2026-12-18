import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, isMac, type AppState, type RemoteStatus, type Update } from "../api";
import PairComputerSheet from "./PairComputerSheet";
import PairPhoneSheet from "./PairPhoneSheet";

/** "wss://relay.example.com" → "relay.example.com" */
const hostOf = (url: string) => url.replace(/^wss?:\/\//, "");

interface Props {
  state: AppState;
  onChange: (s: AppState) => void;
  onUpdate: (u: Update) => void;
  onClose: () => void;
}

/** Every change saves on its own (fields when they lose focus), so there is
 *  one way out — Done — and nothing typed is ever lost by closing. */
export default function SettingsSheet({ state, onChange, onUpdate, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(state.settings.device_name);
  const [port, setPort] = useState(String(state.settings.port));
  const [basicsError, setBasicsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ replace?: { id: string; name: string } } | null>(null);
  const [pairingComputer, setPairingComputer] = useState(false);
  const [relayError, setRelayError] = useState<string | null>(null);
  const [checking, setChecking] = useState<"idle" | "busy" | "latest">("idle");
  const [relayUrl, setRelayUrl] = useState(state.settings.relay_url);
  useEffect(() => ref.current?.showModal(), []);

  /** Save name and port if they changed. Returns false when they're invalid. */
  async function saveBasics(): Promise<boolean> {
    const next = Number(port);
    if (name.trim() === state.settings.device_name && next === state.settings.port) {
      return true;
    }
    // WHY: the backend rejects a bad port with an unexplained error; say what
    // a valid one looks like before anything is sent.
    if (!Number.isInteger(next) || next < 1024 || next > 65535) {
      setBasicsError("Port must be a number from 1024 to 65535.");
      return false;
    }
    setBasicsError(null);
    try {
      onChange(await api.updateSettings(name, next));
      return true;
    } catch (err) {
      setBasicsError(errorText(err));
      return false;
    }
  }

  async function close() {
    if (await saveBasics()) onClose();
  }

  /** Run a setting that saves at once, and show its result or error. */
  async function run(action: () => Promise<AppState["settings"]>) {
    setError(null);
    try {
      const settings = await action();
      onChange({ ...state, settings });
    } catch (err) {
      setError(errorText(err));
    }
  }

  // Saved when the field loses focus; a bad address keeps the old one.
  async function saveRelay() {
    if (relayUrl.trim() === state.settings.relay_url) return;
    setRelayError(null);
    try {
      const settings = await api.setRemote(state.settings.remote, relayUrl);
      setRelayUrl(settings.relay_url);
      onChange({ ...state, settings });
    } catch (err) {
      setRelayError(errorText(err));
      setRelayUrl(state.settings.relay_url);
    }
  }

  async function checkNow() {
    setError(null);
    setChecking("busy");
    try {
      const found = await api.checkUpdate();
      if (found) {
        onUpdate(found);
        onClose();
      } else {
        setChecking("latest");
      }
    } catch (err) {
      setChecking("idle");
      setError(errorText(err));
    }
  }

  const phones = state.settings.phones.filter((p) => !p.pending);
  const relay = state.settings.effective_relay;

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
    >
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void saveBasics();
        }}
      >
        <h2 id="settings-title">Settings</h2>

        <section className="group" aria-labelledby="g-computer">
          <h3 id="g-computer">This computer</h3>
          <label className="field">
            <span>Name other devices see</span>
            <input
              value={name}
              maxLength={63}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void saveBasics()}
            />
          </label>
          {basicsError && <p className="hint bad">{basicsError}</p>}
          {isMac ? (
            <label className="toggle">
              <input
                type="checkbox"
                checked={state.settings.show_in_dock}
                onChange={(e) => run(() => api.setShowInDock(e.target.checked))}
              />
              <span>
                Show Yon in the Dock
                <span className="hint">When off, Yon lives in the menu bar only.</span>
              </span>
            </label>
          ) : (
            <label className="toggle">
              <input
                type="checkbox"
                checked={state.settings.close_to_tray}
                onChange={(e) => run(() => api.setCloseToTray(e.target.checked))}
              />
              <span>
                Keep running in the tray when closed
                <span className="hint">So nearby devices can still send you files.</span>
              </span>
            </label>
          )}
          <label className="toggle">
            <input
              type="checkbox"
              checked={state.settings.launch_at_login}
              onChange={(e) => run(() => api.setLaunchAtLogin(e.target.checked))}
            />
            <span>
              Open Yon when I log in
              <span className="hint">
                Starts hidden in the {isMac ? "menu bar" : "tray"}, so nearby devices can send you files
                after a restart.
              </span>
            </span>
          </label>
          <p className="hint">
            Device code <span className="code">{state.me.short_fingerprint}</span>. People sending to
            you can check it matches.
          </p>
        </section>

        <section className="group" aria-labelledby="g-receiving">
          <h3 id="g-receiving">Receiving</h3>
          <div className="field">
            <span>Save files to</span>
            <div className="folder">
              <span className="path" title={state.settings.save_dir}>
                {state.settings.save_dir}
              </span>
              <button type="button" className="quiet" onClick={() => run(api.pickSaveDir)}>
                Change
              </button>
            </div>
          </div>
          <div className="field">
            <span>Accept without asking</span>
            {state.settings.trusted.length === 0 ? (
              <p className="hint">
                No devices yet. Tick "Always accept from this device" when someone sends you files.
              </p>
            ) : (
              <ul className="trusted">
                {state.settings.trusted.map((t) => (
                  <li key={t.id}>
                    <span className="file-name">{t.name}</span>
                    <button type="button" className="link" onClick={() => run(() => api.untrust(t.id))}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="group" aria-labelledby="g-phones">
          <h3 id="g-phones">Phones</h3>
          {phones.length === 0 ? (
            <p className="hint">Send photos from your phone to this computer. No app needed.</p>
          ) : (
            <ul className="trusted">
              {phones.map((p) => (
                <li key={p.id}>
                  <span className="file-name">
                    {p.name}
                    {p.note === "home_only" && <span className="hint"> Home Wi-Fi only</span>}
                    {p.note === "needs_remote" && (
                      <span className="hint"> Needs Reach from anywhere</span>
                    )}
                  </span>
                  {p.note === "home_only" && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => setPairing({ replace: { id: p.id, name: p.name } })}
                    >
                      Pair again
                    </button>
                  )}
                  <button
                    type="button"
                    className="link"
                    onClick={() => run(() => api.unpairPhone(p.id))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          {state.settings.link_error && <p className="hint bad">{state.settings.link_error}</p>}
          <button type="button" className="quiet pair-button" onClick={() => setPairing({})}>
            Pair a phone
          </button>
        </section>

        <section className="group" aria-labelledby="g-computers">
          <h3 id="g-computers">Paired computers</h3>
          {state.settings.computers.length === 0 ? (
            <p className="hint">
              Send files to your other Macs and PCs over the internet, no cloud in between.
            </p>
          ) : (
            <>
              {!state.settings.tunnel_supported && (
                <p className="hint bad">
                  Tunnels need a relay with tunnels enabled (YON_TUNNEL=1) — self-host or ask the
                  operator. These computers stay out of the send list until then.
                </p>
              )}
            <ul className="trusted">
              {state.settings.computers.map((c) => (
                <li key={c.id}>
                  <span className="file-name">
                    {c.name} <span className="code">{c.short}</span>
                  </span>
                  <button
                    type="button"
                    className="link"
                    onClick={() => run(() => api.forgetComputer(c.id))}
                  >
                    Forget
                  </button>
                </li>
              ))}
            </ul>
            </>
          )}
          <button type="button" className="quiet pair-button" onClick={() => setPairingComputer(true)}>
            Pair a computer
          </button>
        </section>

        <section className="group" aria-labelledby="g-remote">
          <h3 id="g-remote">Reach from anywhere</h3>
          <label className="toggle">
            <input
              type="checkbox"
              checked={state.settings.remote}
              disabled={!state.settings.remote && !relay}
              onChange={(e) => run(() => api.setRemote(e.target.checked, state.settings.relay_url))}
            />
            <span>
              Connect on any network
              <span className="hint">
                {relay
                  ? `Phones connect through ${hostOf(relay)}. Files stay encrypted.`
                  : "Needs a relay address below."}
              </span>
            </span>
          </label>
          <label className="field">
            <span>Relay address</span>
            <input
              placeholder={
                state.settings.default_relay
                  ? hostOf(state.settings.default_relay)
                  : "wss://relay.example.com"
              }
              value={relayUrl}
              spellCheck={false}
              onChange={(e) => setRelayUrl(e.target.value)}
              onBlur={saveRelay}
            />
          </label>
          <p className={relayError ? "hint bad" : "hint"}>
            {relayError ??
              (state.settings.default_relay
                ? "Leave empty to use the built-in relay."
                : "Required to turn on Reach from anywhere.")}
          </p>
          {relay && (
            <details className="more">
              <summary>What the relay can see</summary>
              <p className="hint">
                Internet addresses, when devices connect, and how much they send. Never the files
                or their names.
              </p>
            </details>
          )}
          {state.settings.remote && <RemoteLine status={state.settings.remote_status} />}
        </section>

        <section className="group" aria-labelledby="g-updates">
          <h3 id="g-updates">Updates</h3>
          <label className="toggle">
            <input
              type="checkbox"
              checked={state.settings.check_updates}
              onChange={(e) => run(() => api.setCheckUpdates(e.target.checked))}
            />
            <span>
              Check for updates automatically
              <span className="hint">Asks GitHub for the latest version. Nothing else is sent.</span>
            </span>
          </label>
          <div className="folder">
            <span className="hint">
              {checking === "latest"
                ? `Yon ${state.me.version} is the latest version.`
                : `This is Yon ${state.me.version}.`}
            </span>
            <button type="button" className="quiet" onClick={checkNow} disabled={checking === "busy"}>
              {checking === "busy" ? "Checking…" : "Check now"}
            </button>
          </div>
        </section>

        <details className="group">
          <summary>Advanced</summary>
          <label className="field">
            <span>Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
              onBlur={() => void saveBasics()}
            />
          </label>
          <p className="hint">
            Now listening on port {state.me.port}
            {state.me.port_fallback ? ` (${state.settings.port} was in use)` : ""}.
          </p>
        </details>

        {error && <p className="hint bad">{error}</p>}
        <div className="actions">
          <button type="button" className="primary" onClick={() => void close()}>
            Done
          </button>
        </div>
      </form>
      {pairing && (
        <PairPhoneSheet
          online={state.online_phones}
          phones={state.settings.phones}
          replace={pairing.replace}
          settings={state.settings}
          onPaired={(settings) => onChange({ ...state, settings })}
          onClose={() => setPairing(null)}
        />
      )}
      {pairingComputer && (
        <PairComputerSheet
          tunnelSupported={state.settings.tunnel_supported}
          onPaired={(settings) => onChange({ ...state, settings })}
          onClose={() => setPairingComputer(false)}
        />
      )}
    </dialog>
  );
}

function RemoteLine({ status }: { status: RemoteStatus | null }) {
  if (!status) return <p className="hint">Starts when a phone is paired.</p>;
  if (status.state === "connected") return <p className="hint">Connected to the relay.</p>;
  if (status.state === "connecting") return <p className="hint">Connecting to the relay…</p>;
  return <p className="hint bad">Relay: {status.message}</p>;
}
