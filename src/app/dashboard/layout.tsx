// The site's main design has no Tailwind; the dashboard pages keep their utility class names, and dash.css gives those
// names their meaning, scoped to .qd so nothing outside /dashboard changes.
import "./dash.css";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <div className="qd">{children}</div>;
}
