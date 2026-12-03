"use client";

import { QUESTION_TYPES, type Question, type QuestionType } from "@usertest/core";

type Props = { value: Question[]; onChange: (next: Question[]) => void; idPrefix: string };

let counter = 0;
const newId = () => `q${Date.now().toString(36)}${(counter++).toString(36)}`;

/** The simple survey editor: a list of typed questions, saved as our own format and rendered with SurveyJS. */
export function QuestionsEditor({ value, onChange, idPrefix }: Props) {
  const update = (i: number, patch: Partial<Question>) => onChange(value.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div>
      {value.length === 0 && <p className="muted">No questions yet.</p>}
      {value.map((q, i) => {
        const fid = `${idPrefix}-${i}`;
        return (
          <div className="question" key={q.id}>
            <div className="row">
              <select
                aria-label={`Question ${i + 1} type`}
                value={q.type}
                onChange={(e) => {
                  const type = e.target.value as QuestionType;
                  update(i, { type, choices: type === "single" || type === "multi" ? q.choices ?? ["Option 1", "Option 2"] : undefined });
                }}
                style={{ width: "auto" }}
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t.type} value={t.type}>{t.label}</option>
                ))}
              </select>
              <label className="inline">
                <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} /> Required
              </label>
              <span style={{ flex: 1 }} />
              <button type="button" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className="danger" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove</button>
            </div>
            <label htmlFor={`${fid}-title`}>Question</label>
            <input id={`${fid}-title`} type="text" value={q.title} onChange={(e) => update(i, { title: e.target.value })} />
            {(q.type === "single" || q.type === "multi") && (
              <>
                <label htmlFor={`${fid}-choices`}>Choices (one per line)</label>
                <textarea
                  id={`${fid}-choices`}
                  value={(q.choices ?? []).join("\n")}
                  onChange={(e) => update(i, { choices: e.target.value.split("\n") })}
                />
              </>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...value, { id: newId(), type: "rating", title: "", required: false }])}>
        + Add question
      </button>
    </div>
  );
}
