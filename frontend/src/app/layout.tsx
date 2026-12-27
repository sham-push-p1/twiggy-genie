import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Safe food-ordering assistant with REST API, MCP server, and Genie AI agent",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
