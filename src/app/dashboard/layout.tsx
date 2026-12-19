// PR-158 item 4: the signed-in page wears the dashboard design (dash.css, scoped to .qd so nothing outside /dashboard
// changes). Inter comes from the root layout; Space Grotesk (headings and figures) is loaded here only.
// The public header and footer are hidden on this page by dash.css (PR-156 item 7).
import { Space_Grotesk } from "next/font/google";
import "./dash.css";

const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-grotesk", display: "swap" });

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <div className={`qd ${grotesk.variable}`}>{children}</div>;
}
