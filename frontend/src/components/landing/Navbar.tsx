import { Send } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";

const NAV_LINKS = [
  { to: "/flights", label: "Flights" },
  { to: "/stays", label: "Stays" },
  { to: "/holidays", label: "Holidays" },
  { to: "/plan", label: "Plan" },
  { to: "/my-trips", label: "My Trips" },
];

export function Navbar() {
  const { user, signOut } = useAuth();

  return (
    <header className="fixed top-4 left-0 right-0 z-40 flex justify-center px-3 sm:px-4 pointer-events-none">
      <nav
        aria-label="Primary navigation"
        className="glass-pill pointer-events-auto flex items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-6 py-2.5 rounded-full max-w-4xl w-full"
      >
        <Link
          to="/"
          className="flex items-center gap-2 sm:gap-2.5 font-semibold tracking-tight text-slate-900 shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm shadow-blue-600/30">
            <Send className="h-3.5 w-3.5 -translate-x-0.5 translate-y-0.5" />
          </span>
          <span className="text-sm sm:text-base font-bold tracking-tight">
            Voyage<span className="text-blue-600">Mind</span>
          </span>
          <span className="hidden lg:inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500">
            VM-01
          </span>
        </Link>

        <div className="hidden md:flex items-center gap-5 text-xs font-medium text-slate-600">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="hover:text-blue-600 transition-colors whitespace-nowrap"
            >
              {item.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {user ? (
            <>
              <Link
                to="/my-trips"
                title={user.email ?? "Account"}
                className="hidden sm:inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 transition-colors max-w-[120px] truncate"
              >
                {user.email?.split("@")[0] ?? "Account"}
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors px-1.5 py-1 cursor-pointer"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="text-xs font-medium text-slate-700 hover:text-blue-600 transition-colors px-1.5 py-1 whitespace-nowrap"
            >
              Log in
            </Link>
          )}

          <Link
            to="/plan"
            className="rounded-full bg-slate-900 px-3.5 sm:px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-600 transition-colors whitespace-nowrap"
          >
            Plan My Trip
          </Link>
        </div>
      </nav>
    </header>
  );
}
