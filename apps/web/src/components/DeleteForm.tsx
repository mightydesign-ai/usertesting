/**
 * A delete button that asks for confirmation without JavaScript or a browser dialog:
 * the first click opens the panel, the second click deletes.
 */
export function DeleteForm({ action, label, warning }: { action: () => Promise<void>; label: string; warning: string }) {
  return (
    <details className="delete">
      <summary>{label}</summary>
      <p className="small">{warning}</p>
      <form action={action}>
        <button type="submit" className="danger">{label} permanently</button>
      </form>
    </details>
  );
}
