// Flat progress strip along the bottom edge of a device avatar. `progress`
// null = indeterminate (connecting / waiting for the other side).
// WHY a bar and not a ring: the 0.2.9 flat system squares every silhouette,
// and the bar is the only progress indicator in the product.
export default function Bar({ progress }: { progress: number | null }) {
  const done = progress === null ? null : Math.min(1, Math.max(0, progress));
  return (
    <span className={`busy-bar${done === null ? " busy" : ""}`} aria-hidden>
      <span
        className="busy-bar-fill"
        style={done === null ? undefined : { width: `${Math.round(done * 100)}%` }}
      />
    </span>
  );
}
