// Browser-preview stub for the Tauri bridge — DEV ONLY.
// Lets `bun run dev` render the real UI in a plain browser (no Rust backend)
// for design review: `if (import.meta.env.DEV)` is statically false in
// production builds, so this file contributes nothing to the shipped bundle.
// Data mirrors src/api.ts shapes; events never fire (static preview).

import type { AppState } from "./api";

const stubState: AppState = {
  me: {
    name: "Sample MacBook",
    short_fingerprint: "543CDF8F",
    port: 53420,
    port_fallback: false,
    version: "dev",
  },
  settings: {
    device_name: "Sample MacBook",
    save_dir: "/Users/dev/Downloads/Yon",
    port: 53420,
    close_to_tray: true,
    show_in_dock: false,
    launch_at_login: true,
    check_updates: true,
    trusted: [{ id: "c9f76e7eefe6e729a", name: "Sample PC" }],
    computers: [],
    pairing_computer: false,
    phones: [
      { id: "16583c39078cdf7e", name: "Sample Phone", created: 1796027520, note: null, pending: false },
    ],
    link_error: null,
    remote: true,
    relay_url: "wss://relay.example.com",
    default_relay: "wss://relay.example.com",
    effective_relay: "wss://relay.example.com",
    remote_status: { state: "connected" },
    // Dev shows the unsupported state: paired computers stay out of the
    // send list, so the stub exercises the hint paths.
    tunnel_supported: false,
  },
  devices: [
    {
      id: "c9f76e7eefe6e729ad97a2158a1f621a8b9267c40c8ef4b4fc6b068065357d7e4",
      name: "Sample PC",
      os: "windows",
      app: "0.2.8",
      compatible: true,
      folders: true,
      short_fingerprint: "C9F76E7E",
    },
    {
      id: "1111111111111111111111111111111111111111111111111111111111111111",
      name: "Sample Mini",
      os: "macos",
      app: "0.2.7",
      compatible: true,
      folders: true,
      short_fingerprint: "A1B2C3D4",
    },
  ],
  discovery_error: null,
  online_phones: ["16583c39078cdf7e"],
};

export function installTauriStub(): void {
  if (window.__TAURI_INTERNALS__) return;
  let cbId = 0;
  const g = window as unknown as Record<string, unknown>;
  window.__TAURI_INTERNALS__ = {
    transformCallback(cb: unknown): number {
      const id = ++cbId;
      g[`_yon_cb_${id}`] = cb;
      return id;
    },
    invoke(cmd: string): Promise<unknown> {
      if (cmd === "plugin:event|listen") return Promise.resolve(++cbId);
      if (cmd === "get_state") return Promise.resolve(stubState);
      if (cmd === "ui_ready") return Promise.resolve();
      // Everything else (pickers, sends) is a no-op in preview.
      return Promise.resolve(null);
    },
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}
