"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { setRetentionDays } from "@/lib/repo";
import { RETENTION_CHOICES } from "@/lib/retention";

export async function saveRetentionAction(form: FormData) {
  const user = await requireOwner();
  const days = Number(form.get("retentionDays"));
  if (!(RETENTION_CHOICES as readonly number[]).includes(days)) redirect("/settings?error=1");
  await setRetentionDays(user.orgId, days);
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}
