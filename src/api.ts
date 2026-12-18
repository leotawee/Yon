// Typed wrappers around the Rust commands and events (see src-tauri/src/app.rs).
// The UI never handles file-system paths — only ids, names and sizes.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface Device {
  id: string;
  name: string;
  os: string;
  app: string;
  compatible: boolean;
  /** Keeps folders it receives (Yon 0.2.3+). Otherwise files arrive loose. */
  folders: boolean;
  short_fingerprint: string;
  /** Phones only: its Yon page is open right now. */
  online?: boolean;
}

export interface Settings {
  device_name: string;
  save_dir: string;
  port: number;
  close_to_tray: boolean;
  show_in_dock: boolean;
  launch_at_login: boolean;
  check_updates: boolean;
  trusted: { id: string; name: string }[];
  phones: Phone[];
  computers: Computer[];
  /** True while a pairing code for another desktop is showing. */
  pairing_computer: boolean;
  /** Set when phones can't connect (Yon Link port busy). */
  link_error: string | null;
  /** Reach from anywhere (ADR-003). */
  remote: boolean;
  relay_url: string;
  /** Built-in relay of this build, if any (normalized URL). */
  default_relay: string | null;
  /** Relay in use when Reach from anywhere is on: override, else built-in. */
  effective_relay: string | null;
  remote_status: RemoteStatus | null;
  /** The relay in use runs tunnels (ADR-006): paired computers may join
   *  the send list. Unknown or unsupported relay → false. */
  tunnel_supported: boolean;
}

/** home_only: remote is on but this phone's link isn't through the current relay. */
export type PhoneNote = "home_only" | "needs_remote";

export interface Phone {
  id: string;
  name: string;
  created: number;
  note: PhoneNote | null;
  /** A "Pair again" not confirmed yet; not shown, not a send target. */
  pending: boolean;
}

export interface CancelResult {
  outcome: "cancelled" | "completed" | "not_found";
  settings: Settings;
}

/** A desktop paired for cross-network tunnels (ADR-006). */
export interface Computer {
  id: string;
  name: string;
  /** Human-comparable fingerprint, e.g. `A1B2-C3D4-…`. */
  short: string;
}

export interface ComputerPairing {
  /** Paste or scan on the other computer. Treat it like a password. */
  code: string;
  qr: Qr;
  /** Seconds until the code stops working. */
  expires_in: number;
  settings: Settings;
}

export interface ComputerAccepted {
  /** Paste on the other computer to finish the pairing. */
  confirm_code: string;
  settings: Settings;
}

export type RemoteStatus =
  | { state: "connecting" }
  | { state: "connected" }
  | { state: "error"; message: string };

export interface Update {
  version: string;
  notes: string | null;
}

export interface Qr {
  url: string;
  size: number;
  path: string;
}

export interface Pairing {
  phone_id: string;
  qr: Qr;
  fallback: Qr | null;
  /** qr works on any network (relay); fallback is the home Wi-Fi link. */
  anywhere: boolean;
  settings: Settings;
}

export interface AppState {
  me: {
    name: string;
    short_fingerprint: string;
    port: number;
    port_fallback: boolean;
    version: string;
  };
  settings: Settings;
  devices: Device[];
  discovery_error: string | null;
  online_phones: string[];
}

export interface FileInfo {
  name: string;
  size: number;
  /** Folder inside what was picked ("Photos/2024"); null for a loose file. */
  dir: string | null;
}

export interface Selection {
  id: number;
  files: FileInfo[];
  total: number;
}

export interface Incoming {
  id: number;
  sender_name: string;
  sender_os: string;
  short_fingerprint: string;
  files: { name: string; size: number; renamed: boolean; dir: string[] }[];
  total: number;
  /** The offer arrived through the relay tunnel (ADR-006), not the LAN. */
  tunnel: boolean;
}

export interface Progress {
  id: number;
  done: number;
  total: number;
}

export type RecvOutcome =
  | "completed"
  | "declined"
  | "timed_out"
  | "cancelled_by_sender"
  | "cancelled"
  | "failed";

export interface RecvFinished {
  id: number;
  outcome: RecvOutcome;
  reason: string | null;
  saved: string[];
}

export type SendStatus =
  | { state: "connecting" }
  | { state: "waiting" }
  | { state: "transferring"; done: number; total: number };

export type SendOutcome =
  | { outcome: "completed" }
  | { outcome: "declined" }
  | { outcome: "busy" }
  | { outcome: "timed_out" }
  | { outcome: "incompatible" }
  | { outcome: "insufficient_space" }
  | { outcome: "cancelled"; by_receiver: boolean }
  | { outcome: "failed"; reason: string };

export const api = {
  getState: () => invoke<AppState>("get_state"),
  /** The window has registered its listeners: replay what it missed. */
  uiReady: () => invoke<void>("ui_ready"),
  pickFiles: () => invoke<Selection | null>("pick_files"),
  pickFolders: () => invoke<Selection | null>("pick_folders"),
  addToSelection: (id: number, folders: boolean) =>
    invoke<Selection | null>("add_to_selection", { id, folders }),
  clearSelection: (id: number) => invoke<void>("clear_selection", { id }),
  send: (selectionId: number, deviceId: string) =>
    invoke<number>("send", { selectionId, deviceId }),
  cancelSend: (id: number) => invoke<void>("cancel_send", { id }),
  respond: (id: number, accept: boolean, trust = false) =>
    invoke<void>("respond", { id, accept, trust }),
  untrust: (id: string) => invoke<Settings>("untrust", { id }),
  cancelReceive: (id: number) => invoke<void>("cancel_receive", { id }),
  reveal: (id: number) => invoke<void>("reveal", { id }),
  forgetReceived: (id: number) => invoke<void>("forget_received", { id }),
  takeShared: () => invoke<Selection | null>("take_shared"),
  updateSettings: (deviceName: string, port: number) =>
    invoke<AppState>("update_settings", { deviceName, port }),
  pickSaveDir: () => invoke<Settings>("pick_save_dir"),
  setCloseToTray: (enabled: boolean) => invoke<Settings>("set_close_to_tray", { enabled }),
  setShowInDock: (enabled: boolean) => invoke<Settings>("set_show_in_dock", { enabled }),
  setLaunchAtLogin: (enabled: boolean) => invoke<Settings>("set_launch_at_login", { enabled }),
  pairPhone: (name: string, replaces?: string) =>
    invoke<Pairing>("pair_phone", { name, replaces: replaces ?? null }),
  cancelPairing: (id: string) => invoke<CancelResult>("cancel_pairing", { id }),
  pairComputerStart: () => invoke<ComputerPairing>("pair_computer_start"),
  pairComputerAccept: (code: string, name: string) =>
    invoke<ComputerAccepted>("pair_computer_accept", { code, name }),
  pairComputerConfirm: (code: string, name: string) =>
    invoke<Settings>("pair_computer_confirm", { code, name }),
  cancelPairComputer: () => invoke<Settings>("cancel_pair_computer"),
  forgetComputer: (id: string) => invoke<Settings>("forget_computer", { id }),
  unpairPhone: (id: string) => invoke<Settings>("unpair_phone", { id }),
  checkUpdate: () => invoke<Update | null>("check_update"),
  installUpdate: () => invoke<void>("install_update"),
  setCheckUpdates: (enabled: boolean) => invoke<Settings>("set_check_updates", { enabled }),
  setRemote: (enabled: boolean, relayUrl: string) =>
    invoke<Settings>("set_remote", { enabled, relayUrl }),
};

export interface Events {
  devices: Device[];
  "phones-online": string[];
  incoming: Incoming;
  shared: null;
  "recv-started": { id: number; sender_name: string; total: number };
  "recv-progress": Progress;
  "recv-finished": RecvFinished;
  "send-status": { id: number; status: SendStatus };
  "send-finished": { id: number; result: SendOutcome };
  "update-available": Update;
  "update-progress": { done: number; total: number | null };
  "remote-status": RemoteStatus;
  "settings-changed": Settings;
  /** Files dragged over the window (CSS px); null when the drag leaves. */
  "drop-hover": { x: number; y: number; files: number | null; folders: number | null } | null;
  /** Files dropped on the window; paths stay in Rust. */
  dropped: { selection: Selection; x: number; y: number };
  /** Dropped or shared files couldn't be used (empty folder, too many files…). */
  "selection-error": string;
}

export function on<K extends keyof Events>(
  event: K,
  handler: (payload: Events[K]) => void,
): Promise<UnlistenFn> {
  return listen<Events[K]>(event, (e) => handler(e.payload));
}

/** Computers found nearby plus paired phones, plus paired computers — the
 *  latter only when the relay in use actually runs tunnels (ADR-006): the
 *  UI must not show a send target that cannot receive. */
export function allDevices(state: AppState): Device[] {
  const phones: Device[] = state.settings.phones.filter((p) => !p.pending).map((p) => ({
    id: `phone:${p.id}`,
    name: p.name,
    os: "phone",
    app: "",
    compatible: true,
    folders: false,
    short_fingerprint: "",
    online: state.online_phones.includes(p.id),
  }));
  const computers: Device[] = state.settings.tunnel_supported
    ? state.settings.computers.map((c) => ({
        id: c.id,
        name: c.name,
        os: "computer",
        app: "",
        compatible: true,
        folders: true,
        short_fingerprint: c.short,
        online: false,
      }))
    : [];
  return [...state.devices, ...phones, ...computers];
}

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong";
}

export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 || v >= 100 ? 0 : 1)} ${units[i]}`;
}

export function sendOutcomeText(r: SendOutcome): string {
  switch (r.outcome) {
    case "completed":
      return "Sent";
    case "declined":
      return "Declined";
    case "busy":
      return "Busy with another transfer";
    case "timed_out":
      return "No answer";
    case "incompatible":
      return "Update Yon on both devices";
    case "insufficient_space":
      return "Not enough space on their device";
    case "cancelled":
      return r.by_receiver ? "They cancelled" : "Cancelled";
    case "failed":
      return `Couldn't send: ${r.reason}`;
  }
}

export function recvOutcomeText(r: RecvFinished): string {
  switch (r.outcome) {
    case "completed":
      return `Received ${r.saved.length} file${r.saved.length === 1 ? "" : "s"}`;
    case "declined":
      return "Declined";
    case "timed_out":
      return "Request expired";
    case "cancelled_by_sender":
      return "Cancelled by sender";
    case "cancelled":
      return "Cancelled";
    case "failed":
      return `Couldn't receive: ${r.reason ?? "unknown error"}`;
  }
}

export const isMac = navigator.userAgent.includes("Mac");
// Windows may hand this to Directory Opus, Files, etc. — don't promise Explorer.
export const fileManagerName = isMac ? "Finder" : "folder";
