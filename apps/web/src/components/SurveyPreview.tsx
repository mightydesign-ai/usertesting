"use client";

import { useMemo } from "react";
import { Model } from "survey-core";
import { Survey } from "survey-react-ui";
import "survey-core/survey-core.min.css";
import { toSurveyJson, type Question } from "@usertest/core";

/** Live preview of the survey exactly as SurveyJS will render it for testers. */
export function SurveyPreview({ questions }: { questions: Question[] }) {
  const model = useMemo(() => {
    const valid = questions.filter((q) => q.title.trim());
    const m = new Model(toSurveyJson(valid.map((q) => ({ ...q, choices: q.choices?.filter((c) => c.trim()) }))));
    m.onCompleting.add((_sender, opts) => {
      opts.allow = false; // preview only, never submits
    });
    return m;
  }, [questions]);
  if (!questions.some((q) => q.title.trim())) return <p className="muted">Add a question to see a preview.</p>;
  return <Survey model={model} />;
}
