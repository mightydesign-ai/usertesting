import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Usertest",
  description: "Lightweight user testing: recordings, surveys and task tests.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
