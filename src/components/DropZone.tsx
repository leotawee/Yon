import type { ReactNode } from "react";
import { plural } from "../files";

interface Props {
  /** Files and folders are over the window. */
  dragging: { files: number; folders: number } | null;
  /** Name of the device under the pointer, if any. */
  target: string | null;
  children: ReactNode;
}

/** The device area turns into a drop target while files are dragged over
 *  the window: tinted, dashed accent edge, a slight lift, and a label with
 *  the count. The device under the pointer is highlighted by DeviceOrbit. */
export default function DropZone({ dragging, target, children }: Props) {
  const on = dragging !== null;
  const what = dragging
    ? [
        dragging.folders > 0 && plural(dragging.folders, "folder"),
        dragging.files > 0 && plural(dragging.files, "file"),
      ]
        .filter(Boolean)
        .join(" and ")
    : "";
  // WHY: over a device, say exactly where the files will go.
  const label =
    dragging === null
      ? ""
      : target
        ? `Drop to send to ${target}`
        : `Drop ${what || "here"} on a device`;

  return (
    <div className={on ? "drop-zone on" : "drop-zone"}>
      <div role="status" aria-live="polite" className={on ? "drop-zone-chip on" : "drop-zone-chip"}>
        <svg viewBox="0 0 24 24" aria-hidden className="drop-zone-chip-icon">
          <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
        </svg>
        {label}
      </div>
      {children}
    </div>
  );
}
