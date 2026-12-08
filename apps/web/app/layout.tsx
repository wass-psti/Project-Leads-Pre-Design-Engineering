import type { Metadata } from "next";
import { HostedSessionGate } from "@/components/hosted-session-gate";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow-semi-condensed/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Project Leads | Pre-Design Engineering",
  description: "Project lead intake and pre-design engineering workspace."
};

export default function RootLayout({
  children
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" style={{ colorScheme: "light" }}>
      <body><HostedSessionGate>{children}</HostedSessionGate></body>
    </html>
  );
}
