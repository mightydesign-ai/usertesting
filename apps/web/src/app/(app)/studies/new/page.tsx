import { createStudyAction } from "../actions";

const OPTIONS = [
  { type: "recording", title: "Session recording", text: "Record real visitors on a site that has your snippet." },
  { type: "survey", title: "Survey / in-app widget", text: "Show a short survey on your site, targeted by page and audience." },
  { type: "task", title: "Task test (unmoderated)", text: "Send testers a link with tasks to complete, recorded on any site." },
];

export default async function NewStudyPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main>
      <h1>New study</h1>
      <form action={createStudyAction} className="card">
        <label htmlFor="name">Name</label>
        <input id="name" name="name" type="text" required placeholder="e.g. Checkout usability, March" />
        <label>Type</label>
        <div className="grid2">
          {OPTIONS.map((o, i) => (
            <label key={o.type} className="card" style={{ cursor: "pointer", margin: 0, fontWeight: 400 }}>
              <input type="radio" name="type" value={o.type} defaultChecked={i === 0} /> <strong>{o.title}</strong>
              <div className="muted small">{o.text}</div>
            </label>
          ))}
        </div>
        {error && <p className="error">Give the study a name and pick a type.</p>}
        <p><button className="primary" type="submit">Create study</button></p>
      </form>
    </main>
  );
}
