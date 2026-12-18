import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LLM Pulse — Open-Source AI Usage Monitor & Proxy",
  description:
    "Self-hosted AI gateway and usage monitoring dashboard with PostgreSQL, virtual keys, cost tracking, and prompt logs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        suppressHydrationWarning
        className="min-h-screen bg-background text-foreground antialiased"
      >
        {children}
      </body>
    </html>
  );
}
