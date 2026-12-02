import type { Metadata } from "next";
import { normalizeTaskConfig } from "@usertest/core";
import { Runner } from "@/components/Runner";
import { env } from "@/lib/env";
import { inviteForRunner } from "@/lib/repo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Usability test", robots: { index: false } };

export default async function RunnerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await inviteForRunner(token);
  if (!invite || invite.region !== env.region) {
    return (
      <main className="narrow card">
        <h1>This test isn't available</h1>
        <p>The link may have expired or the study may be closed. Please check with the person who sent it.</p>
      </main>
    );
  }
  const config = normalizeTaskConfig(invite.config);
  return (
    <Runner
      invite={token}
      orgName={invite.org_name}
      studyName={invite.study_name}
      startUrl={config.startUrl}
      captureMode={config.captureMode}
      recordAudio={config.recordAudio}
      tasks={invite.tasks}
    />
  );
}
