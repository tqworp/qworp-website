// The site's main design has no Tailwind; the dashboard pages keep their utility class names, and dash.css gives those
// names their meaning, scoped to .qd so nothing outside /dashboard changes.
// PR-156 item 7: the signed-in pages have their own header; the public menu is not shown here (dash.css hides the root
// layout's header and footer). Plain on purpose: the visual design comes later (item 8).
import "./dash.css";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="qd">
      <header className="qd-header">
        <nav className="mx-auto flex max-w-6xl items-baseline justify-between gap-4 px-4 py-4">
          <span className="font-semibold">QWORP · Founder</span>
          <span className="flex gap-4 text-sm">
            <a href="/dashboard">Accounts</a>
            <a href="/dashboard/panel">Control panel</a>
          </span>
        </nav>
      </header>
      {children}
    </div>
  );
}
