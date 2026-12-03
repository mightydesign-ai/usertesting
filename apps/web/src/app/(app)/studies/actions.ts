"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  normalizeConfig,
  sanitizeQuestions,
  sanitizeTasks,
  type Question,
  type StudyStatus,
  type StudyType,
  type Task,
} from "@usertest/core";
import { requireOwner, requireUser } from "@/lib/auth";
import { createInvite, createStudy, getStudy, updateStudy } from "@/lib/repo";
import { deleteStudyData } from "@/lib/retention";

const TYPES: StudyType[] = ["recording", "survey", "task"];
const STATUSES: StudyStatus[] = ["draft", "active", "closed"];

const STARTER_QUESTIONS: Record<StudyType, Question[]> = {
  recording: [],
  survey: [{ id: "nps", type: "nps", title: "How likely are you to recommend us to a friend?", required: true }],
  task: [],
};

const STARTER_TASKS: Task[] = [
  {
    title: "Find the pricing page",
    instructions: "Starting from the home page, find out how much the product costs.",
    successUrlContains: "",
    questions: [{ id: "ease", type: "rating", title: "How easy was that?", required: true }],
  },
];

export async function createStudyAction(form: FormData) {
  const user = await requireUser();
  const type = String(form.get("type")) as StudyType;
  const name = String(form.get("name") ?? "").trim().slice(0, 200);
  if (!TYPES.includes(type) || !name) redirect("/studies/new?error=1");
  const study = await createStudy(user.orgId, {
    type,
    name,
    config: normalizeConfig(type, {}),
    questions: STARTER_QUESTIONS[type],
    tasks: type === "task" ? STARTER_TASKS : [],
  });
  redirect(`/studies/${study!.id}`);
}

export type SaveResult = { ok: boolean; error?: string };

export async function saveStudyAction(
  studyId: string,
  input: { name: string; status: string; config: unknown; questions: unknown; tasks: unknown }
): Promise<SaveResult> {
  const user = await requireUser();
  const study = await getStudy(user.orgId, studyId);
  if (!study) return { ok: false, error: "Study not found." };
  try {
    const name = String(input.name ?? "").trim().slice(0, 200);
    if (!name) return { ok: false, error: "Give the study a name." };
    const status = STATUSES.includes(input.status as StudyStatus) ? (input.status as StudyStatus) : "draft";
    const questions = study.type === "survey" ? sanitizeQuestions(input.questions) : [];
    const tasks = study.type === "task" ? sanitizeTasks(input.tasks) : [];
    const config = normalizeConfig(study.type, input.config);
    if (status === "active" && study.type === "survey" && questions.length === 0) return { ok: false, error: "Add a question before going live." };
    if (status === "active" && study.type === "task") {
      if (tasks.length === 0) return { ok: false, error: "Add a task before going live." };
      if (!(config as { startUrl: string }).startUrl) return { ok: false, error: "Add a start URL before going live." };
    }
    await updateStudy(user.orgId, studyId, { name, status, config, questions, tasks });
  } catch (err) {
    if (err instanceof Error && err.name === "ValidationError") return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(`/studies/${studyId}`);
  return { ok: true };
}

export async function createInviteAction(studyId: string, form: FormData) {
  const user = await requireUser();
  const study = await getStudy(user.orgId, studyId);
  if (!study || study.type !== "task") return;
  const label = String(form.get("label") ?? "").trim().slice(0, 120) || null;
  await createInvite(user.orgId, studyId, label);
  revalidatePath(`/studies/${studyId}`);
}

/** Deletes a study with all its sessions, recordings, task results, answers and invite links. */
export async function deleteStudyAction(studyId: string) {
  const user = await requireOwner();
  const study = await getStudy(user.orgId, studyId);
  if (study) await deleteStudyData(user.orgId, study.id);
  revalidatePath("/");
  redirect("/?deleted=1");
}
