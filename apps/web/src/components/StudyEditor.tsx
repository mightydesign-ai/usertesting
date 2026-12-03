"use client";

import dynamic from "next/dynamic";
import { useState, useTransition } from "react";
import type { MaskingConfig, Question, RecordingConfig, StudyStatus, StudyType, SurveyConfig, Task, TaskConfig } from "@usertest/core";
import { saveStudyAction } from "@/app/(app)/studies/actions";
import { QuestionsEditor } from "./QuestionsEditor";

const SurveyPreview = dynamic(() => import("./SurveyPreview").then((m) => m.SurveyPreview), { ssr: false });

type Props = {
  studyId: string;
  type: StudyType;
  initial: { name: string; status: StudyStatus; config: Record<string, unknown>; questions: Question[]; tasks: Task[] };
};

export function StudyEditor({ studyId, type, initial }: Props) {
  const [name, setName] = useState(initial.name);
  const [status, setStatus] = useState<StudyStatus>(initial.status);
  const [config, setConfig] = useState<Record<string, unknown>>(initial.config);
  const [questions, setQuestions] = useState<Question[]>(initial.questions);
  const [tasks, setTasks] = useState<Task[]>(initial.tasks);
  const [message, setMessage] = useState<{ kind: "error" | "notice"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const result = await saveStudyAction(studyId, { name, status, config, questions, tasks });
      setMessage(result.ok ? { kind: "notice", text: "Saved." } : { kind: "error", text: result.error ?? "Could not save." });
    });

  const setMasking = (patch: Partial<MaskingConfig>) =>
    setConfig({ ...config, masking: { ...(config.masking as MaskingConfig), ...patch } });

  return (
    <div className="card">
      <div className="grid2">
        <div>
          <label htmlFor="study-name">Name</label>
          <input id="study-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="study-status">Status</label>
          <select id="study-status" value={status} onChange={(e) => setStatus(e.target.value as StudyStatus)}>
            <option value="draft">Draft (not collecting)</option>
            <option value="active">Live (collecting)</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      </div>

      {type === "recording" && (
        <RecordingSettings config={config as RecordingConfig} onChange={(c) => setConfig(c)} setMasking={setMasking} />
      )}

      {type === "survey" && (
        <>
          <h2>Targeting</h2>
          <SurveyTargeting config={config as SurveyConfig} onChange={(c) => setConfig(c)} />
          <div className="grid2">
            <div>
              <h2>Questions</h2>
              <QuestionsEditor value={questions} onChange={setQuestions} idPrefix="sq" />
            </div>
            <div>
              <h2>Preview</h2>
              <SurveyPreview questions={questions} />
            </div>
          </div>
        </>
      )}

      {type === "task" && (
        <>
          <TaskSettings config={config as TaskConfig & { masking: MaskingConfig }} onChange={(c) => setConfig(c)} setMasking={setMasking} />
          <h2>Tasks</h2>
          {tasks.map((t, i) => (
            <div className="question" key={i}>
              <div className="row spread">
                <h3>Task {i + 1}</h3>
                <button type="button" className="danger" onClick={() => setTasks(tasks.filter((_, j) => j !== i))}>Remove task</button>
              </div>
              <label htmlFor={`t${i}-title`}>Title</label>
              <input id={`t${i}-title`} type="text" value={t.title} onChange={(e) => setTasks(tasks.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              <label htmlFor={`t${i}-instr`}>Instructions for the tester</label>
              <textarea id={`t${i}-instr`} value={t.instructions} onChange={(e) => setTasks(tasks.map((x, j) => (j === i ? { ...x, instructions: e.target.value } : x)))} />
              <label htmlFor={`t${i}-succ`}>Success when the URL contains (optional, snippet mode)</label>
              <input id={`t${i}-succ`} type="text" value={t.successUrlContains} onChange={(e) => setTasks(tasks.map((x, j) => (j === i ? { ...x, successUrlContains: e.target.value } : x)))} />
              <h3>Questions after this task</h3>
              <QuestionsEditor
                value={t.questions}
                onChange={(qs) => setTasks(tasks.map((x, j) => (j === i ? { ...x, questions: qs } : x)))}
                idPrefix={`t${i}q`}
              />
            </div>
          ))}
          <button type="button" onClick={() => setTasks([...tasks, { title: "", instructions: "", successUrlContains: "", questions: [] }])}>
            + Add task
          </button>
        </>
      )}

      <div className="row" style={{ marginTop: 20 }}>
        <button className="primary" type="button" onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {message && <span className={message.kind} role="status">{message.text}</span>}
      </div>
    </div>
  );
}

function MaskingFields({ masking, setMasking }: { masking: MaskingConfig; setMasking: (p: Partial<MaskingConfig>) => void }) {
  return (
    <>
      <h2>Privacy</h2>
      <label className="inline">
        <input type="checkbox" checked={masking.maskAllInputs} onChange={(e) => setMasking({ maskAllInputs: e.target.checked })} />
        Mask everything typed into forms (recommended)
      </label>
      <label className="inline">
        <input type="checkbox" checked={masking.maskAllText} onChange={(e) => setMasking({ maskAllText: e.target.checked })} />
        Mask all text on the page
      </label>
      <label htmlFor="mask-sel">Also mask text in these CSS selectors</label>
      <input id="mask-sel" type="text" placeholder=".account-number, [data-private]" value={masking.maskTextSelector} onChange={(e) => setMasking({ maskTextSelector: e.target.value })} />
      <label htmlFor="block-sel">Don't record these elements at all</label>
      <input id="block-sel" type="text" placeholder=".payment-form" value={masking.blockSelector} onChange={(e) => setMasking({ blockSelector: e.target.value })} />
      <p className="muted small">Password fields are always masked. Elements with the class <code>ut-block</code> are never recorded and <code>ut-mask</code> text is always masked.</p>
    </>
  );
}

function RecordingSettings({ config, onChange, setMasking }: { config: RecordingConfig; onChange: (c: RecordingConfig) => void; setMasking: (p: Partial<MaskingConfig>) => void }) {
  return (
    <>
      <h2>Who gets recorded</h2>
      <div className="grid2">
        <div>
          <label htmlFor="sample">Share of visitors recorded (%)</label>
          <input id="sample" type="number" min={0} max={100} value={config.sampleRate} onChange={(e) => onChange({ ...config, sampleRate: Number(e.target.value) })} />
        </div>
        <div>
          <label htmlFor="consent">Consent</label>
          <select id="consent" value={config.consentMode} onChange={(e) => onChange({ ...config, consentMode: e.target.value as RecordingConfig["consentMode"] })}>
            <option value="required">Wait until the site calls usertest("consent") (recommended)</option>
            <option value="implied">Record right away</option>
          </select>
        </div>
      </div>
      <MaskingFields masking={config.masking} setMasking={setMasking} />
    </>
  );
}

function SurveyTargeting({ config, onChange }: { config: SurveyConfig; onChange: (c: SurveyConfig) => void }) {
  const t = config.targeting;
  const set = (patch: Partial<SurveyConfig["targeting"]>) => onChange({ ...config, targeting: { ...t, ...patch } });
  return (
    <div className="grid2">
      <div>
        <label htmlFor="url">Show on pages whose URL contains</label>
        <input id="url" type="text" placeholder="/pricing (empty means every page)" value={t.urlContains} onChange={(e) => set({ urlContains: e.target.value })} />
      </div>
      <div>
        <label htmlFor="delay">Delay before showing (seconds)</label>
        <input id="delay" type="number" min={0} max={600} value={t.delaySeconds} onChange={(e) => set({ delaySeconds: Number(e.target.value) })} />
      </div>
      <div>
        <label htmlFor="pct">Share of visitors who see it (%)</label>
        <input id="pct" type="number" min={0} max={100} value={t.percent} onChange={(e) => set({ percent: Number(e.target.value) })} />
      </div>
    </div>
  );
}

function TaskSettings({ config, onChange, setMasking }: { config: TaskConfig & { masking: MaskingConfig }; onChange: (c: TaskConfig & { masking: MaskingConfig }) => void; setMasking: (p: Partial<MaskingConfig>) => void }) {
  return (
    <>
      <h2>Setup</h2>
      <label htmlFor="start">Start URL</label>
      <input id="start" type="url" placeholder="https://example.com" value={config.startUrl} onChange={(e) => onChange({ ...config, startUrl: e.target.value })} />
      <label>How to record</label>
      <label className="inline">
        <input type="radio" name="mode" checked={config.captureMode === "snippet"} onChange={() => onChange({ ...config, captureMode: "snippet" })} />
        Snippet: the site has our snippet installed (works on phones, masks private data)
      </label>
      <label className="inline">
        <input type="radio" name="mode" checked={config.captureMode === "screen"} onChange={() => onChange({ ...config, captureMode: "screen" })} />
        Screen share: any site or prototype (desktop browsers only, records exactly what is on screen)
      </label>
      {config.captureMode === "screen" && (
        <label className="inline">
          <input type="checkbox" checked={config.recordAudio} onChange={(e) => onChange({ ...config, recordAudio: e.target.checked })} />
          Also record the tester's microphone (think-aloud)
        </label>
      )}
      {config.captureMode === "snippet" && <MaskingFields masking={config.masking} setMasking={setMasking} />}
    </>
  );
}
