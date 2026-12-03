"use client";

import { useMemo, useRef, useState } from "react";
import { Model } from "survey-core";
import { Survey } from "survey-react-ui";
import "survey-core/survey-core.min.css";
import { toSurveyJson, type Question } from "@usertest/core";

/** Post-task questions, rendered with SurveyJS from our simple question format. */
export function TaskQuestions({ questions, onSubmit }: { questions: Question[]; onSubmit: (answers: Record<string, unknown>) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  // Keep the latest callback in a ref so parent re-renders don't rebuild the survey and lose answers.
  const submit = useRef(onSubmit);
  submit.current = onSubmit;
  const model = useMemo(() => {
    const m = new Model(toSurveyJson(questions, { completeText: "Continue" }));
    m.showCompletedPage = false;
    m.onCompleting.add(async (sender, opts) => {
      opts.allow = false;
      try {
        await submit.current(sender.data);
      } catch (err) {
        setError((err as Error).message);
      }
    });
    return m;
  }, [questions]);
  return (
    <>
      <Survey model={model} />
      {error && <p className="error">{error}</p>}
    </>
  );
}
