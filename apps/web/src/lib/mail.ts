import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createTransport } from "nodemailer";

/**
 * Sends email through any SMTP provider (Postmark, SES, SendGrid, Mailgun, your own server).
 *
 *   MAIL_DRIVER=smtp  SMTP_URL=smtps://user:pass@smtp.example.com:465  MAIL_FROM="Usertest <no-reply@example.com>"
 *   MAIL_DRIVER=file  writes each message as JSON to MAIL_DIR (default ./data/mail), for development and tests
 *   MAIL_DRIVER=log   (default) prints messages to the server log
 */

export type Mail = { to: string; subject: string; text: string };

let transport: ReturnType<typeof createTransport> | undefined;

function driver() {
  return process.env.MAIL_DRIVER ?? "log";
}

export function mailEnabled() {
  return driver() === "smtp" || driver() === "file";
}

export async function sendMail(mail: Mail): Promise<void> {
  const from = process.env.MAIL_FROM ?? "Usertest <no-reply@localhost>";
  // Keep header injection out: one address, no line breaks in headers.
  if (/[\r\n]/.test(mail.to + mail.subject)) throw new Error("Invalid mail header");

  switch (driver()) {
    case "smtp": {
      const url = process.env.SMTP_URL;
      if (!url) throw new Error("SMTP_URL is required when MAIL_DRIVER=smtp");
      transport ??= createTransport(url);
      await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text });
      return;
    }
    case "file": {
      const dir = path.resolve(/*turbopackIgnore: true*/ process.env.MAIL_DIR ?? "./data/mail");
      await mkdir(dir, { recursive: true });
      const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
      await writeFile(path.join(dir, name), JSON.stringify({ from, ...mail }, null, 2));
      return;
    }
    default:
      // Messages can hold sign-in links, so production logs only say that mail is not configured.
      if (process.env.NODE_ENV === "production") {
        console.warn(`[mail] not sent: set MAIL_DRIVER=smtp to deliver "${mail.subject}"`);
      } else {
        console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`);
      }
  }
}
