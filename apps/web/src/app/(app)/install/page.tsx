import { requireUser } from "@/lib/auth";
import { env } from "@/lib/env";

export default async function InstallPage() {
  const user = await requireUser();
  const snippet = `<script>
  window.usertest = window.usertest || function () { (window.usertest.q = window.usertest.q || []).push(arguments); };
  usertest("init", { key: "${user.publicKey}", host: "${env.publicUrl}" });
</script>
<script async src="${env.publicUrl}/snippet.js"></script>`;

  return (
    <main>
      <h1>Install the snippet</h1>
      <div className="card">
        <p>Paste this before the closing <code>&lt;/head&gt;</code> tag on every page of your site.</p>
        <pre data-testid="snippet-code">{snippet}</pre>
        <h2>Consent</h2>
        <p>
          Recording studies wait for consent by default. Once a visitor agrees in your cookie banner, call:
        </p>
        <pre>{`usertest("consent");`}</pre>
        <h2>Privacy controls in your markup</h2>
        <ul>
          <li>Add <code>class="ut-block"</code> to an element to never record it.</li>
          <li>Add <code>class="ut-mask"</code> to mask its text.</li>
          <li>Everything typed into forms is masked unless you turn that off in the study.</li>
        </ul>
        <p className="muted small">
          Data for your organization is stored in the {user.region.toUpperCase()} region. The snippet only sends data to {env.publicUrl}.
        </p>
      </div>
    </main>
  );
}
