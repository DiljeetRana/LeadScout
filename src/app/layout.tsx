import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "LeadScout | Accounts & workspaces", description: "Business discovery, evidence-based audits, and relevant outreach." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
 return <html lang="en"><body>{children}</body></html>;
}
