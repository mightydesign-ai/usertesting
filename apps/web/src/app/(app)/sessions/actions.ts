"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSession } from "@/lib/repo";
import { deleteSessions } from "@/lib/retention";

/** Deletes one session's recording, task results and answers, for example on a tester's request. */
export async function deleteSessionAction(sessionId: string) {
  const user = await requireUser();
  const session = await getSession(user.orgId, sessionId);
  if (!session) redirect("/sessions");
  const n = await deleteSessions(user.orgId, [session.id]);
  if (n === 0) throw new Error("Could not delete the recording files. Try again later.");
  revalidatePath("/sessions");
  if (session.study_id) revalidatePath(`/studies/${session.study_id}`);
  redirect(session.study_id ? `/studies/${session.study_id}?deleted=session` : "/sessions?deleted=1");
}
