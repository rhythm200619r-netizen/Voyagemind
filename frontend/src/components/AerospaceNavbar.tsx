import { useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, Moon, Send, Sun, User, X } from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import type { ThemePreference } from "../lib/theme";

const PRIMARY_LINKS = [
  { to: "/flights", label: "Flights" },
  { to: "/stays", label: "Stays" },
  { to: "/holidays", label: "Holidays" },
  { to: "/plan", label: "Plan" },
  { to: "/my-trips", label: "My Trips" },
];

const SECONDARY_LINKS = [
  { to: "/offers", label: "Offers" },
  { to: "/support", label: "Support" },
  { to: "/about", label: "About" },
];

interface AerospaceNavbarProps {
  forceLight?: boolean;
  theme?: ThemePreference;
  onToggleTheme?: () => void;
  showMoreMenu?: boolean;
}

export function AerospaceNavbar({
  forceLight = false,
  theme = "light",
  onToggleTheme,
  showMoreMenu = false,
}: AerospaceNavbarProps) {
  const { user, signOut } = useAuth();
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const navContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (navContainerRef.current && !navContainerRef.current.contains(event.target as Node)) {
        setIsAccountOpen(false);
        setIsMoreOpen(false);
        setIsMobileMenuOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsAccountOpen(false);
        setIsMoreOpen(false);
        setIsMobileMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  async function handleSignOut() {
    try {
      await signOut();
      setIsAccountOpen(false);
      setIsMobileMenuOpen(false);
    } catch {
      // Keep navbar resilient even when signout fails due to transient auth issues.
    }
  }

  const pillSurfaceClass = forceLight
    ? "glass-pill text-slate-900"
    : "bg-white/85 border border-slate-200/90 text-slate-900 shadow-[0_12px_30px_-8px_rgba(15,23,42,0.09)] backdrop-blur-md dark:bg-[#111B33]/85 dark:border-slate-400/20 dark:text-slate-100 dark:shadow-[0_18px_40px_-10px_rgba(0,0,0,0.45)]";

  const dropdownSurfaceClass = forceLight
    ? "bg-white/95 border border-slate-200 text-slate-900 shadow-xl backdrop-blur-xl"
    : "bg-white/95 border border-slate-200 text-slate-900 shadow-xl backdrop-blur-xl dark:bg-[#111B33]/95 dark:border-slate-400/20 dark:text-slate-100";

  const secondaryTextClass = forceLight
    ? "text-slate-600 hover:text-blue-600"
    : "text-slate-600 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400";

  return (
    <header className="fixed top-4 left-0 right-0 z-40 flex justify-center px-3 sm:px-4 pointer-events-none">
      <div ref={navContainerRef} className="relative max-w-5xl w-full pointer-events-auto">
        <nav
          aria-label="Primary navigation"
          className={`${pillSurfaceClass} flex items-center justify-between gap-2 sm:gap-4 px-3.5 sm:px-5 py-2.5 rounded-full w-full transition-colors`}
        >
          <div className="flex items-center gap-2 shrink-0">
            {showMoreMenu ? (
              <button
                type="button"
                aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={isMobileMenuOpen}
                onClick={() => {
                  setIsMobileMenuOpen((prev) => !prev);
                  setIsAccountOpen(false);
                  setIsMoreOpen(false);
                }}
                className={`md:hidden inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                  forceLight
                    ? "border-slate-200 text-slate-700 hover:bg-slate-100"
                    : "border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-400/20 dark:text-slate-200 dark:hover:bg-white/10"
                }`}
              >
                {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            ) : null}

            <Link
              to="/"
              className={`flex items-center gap-2 sm:gap-2.5 font-semibold tracking-tight shrink-0 ${
                forceLight ? "text-slate-900" : "text-slate-900 dark:text-white"
              }`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm shadow-blue-600/30">
                <Send className="h-3.5 w-3.5 -translate-x-0.5 translate-y-0.5" />
              </span>
              <span className="text-sm sm:text-base font-bold tracking-tight">
                Voyage<span className={forceLight ? "text-blue-600" : "text-blue-600 dark:text-blue-400"}>Mind</span>
              </span>
              <span
                className={`hidden lg:inline-block rounded-md px-2 py-0.5 font-mono text-[10px] font-medium ${
                  forceLight
                    ? "bg-slate-100 text-slate-500"
                    : "bg-slate-100 text-slate-500 dark:bg-slate-800/90 dark:text-slate-400"
                }`}
              >
                VM-01
              </span>
            </Link>
          </div>

          <div className="hidden md:flex items-center gap-1 lg:gap-2 text-xs font-medium">
            {PRIMARY_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-full px-3 py-1.5 transition-colors whitespace-nowrap ${
                    isActive
                      ? forceLight
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "bg-blue-50 text-blue-700 font-semibold dark:bg-blue-500/20 dark:text-blue-300"
                      : secondaryTextClass
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}

            {showMoreMenu ? (
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={isMoreOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setIsMoreOpen((prev) => !prev);
                    setIsAccountOpen(false);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 transition-colors whitespace-nowrap cursor-pointer ${secondaryTextClass}`}
                >
                  <span>Explore</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isMoreOpen ? "rotate-180" : ""}`} />
                </button>

                {isMoreOpen ? (
                  <div
                    role="menu"
                    className={`${dropdownSurfaceClass} absolute left-0 top-11 z-50 min-w-[10rem] rounded-2xl p-1.5`}
                  >
                    {SECONDARY_LINKS.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        role="menuitem"
                        onClick={() => setIsMoreOpen(false)}
                        className={({ isActive }) =>
                          `block rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                            isActive
                              ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                              : "text-slate-700 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-blue-300"
                          }`
                        }
                      >
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {onToggleTheme ? (
              <button
                type="button"
                role="switch"
                aria-checked={theme === "dark"}
                aria-label={theme === "dark" ? "Switch to Sky-Mist Light theme" : "Switch to Twilight Indigo Blue theme"}
                title={theme === "dark" ? "Sky-Mist Light" : "Twilight Indigo Blue"}
                onClick={onToggleTheme}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100/90 px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-600 dark:border-slate-400/20 dark:bg-[#0F192E] dark:text-slate-200 dark:hover:border-blue-400/40 dark:hover:text-blue-300 cursor-pointer"
              >
                {theme === "dark" ? (
                  <Moon className="h-3.5 w-3.5 text-blue-400" />
                ) : (
                  <Sun className="h-3.5 w-3.5 text-orange-500" />
                )}
                <span className="hidden lg:inline font-mono text-[10px]">
                  {theme === "dark" ? "INDIGO" : "MIST"}
                </span>
              </button>
            ) : null}

            {user ? (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Open account menu"
                  aria-expanded={isAccountOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setIsAccountOpen((prev) => !prev);
                    setIsMoreOpen(false);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    forceLight
                      ? "border-slate-200 bg-slate-100/80 text-slate-700 hover:border-blue-300 hover:text-blue-600"
                      : "border-slate-200 bg-slate-100/80 text-slate-700 hover:border-blue-300 hover:text-blue-600 dark:border-slate-400/20 dark:bg-[#0F192E] dark:text-slate-200 dark:hover:border-blue-400/40 dark:hover:text-blue-300"
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline max-w-[96px] truncate">
                    {user.email?.split("@")[0] ?? "Account"}
                  </span>
                </button>

                {isAccountOpen ? (
                  <div
                    role="menu"
                    className={`${dropdownSurfaceClass} absolute right-0 top-11 z-50 min-w-[12.5rem] rounded-2xl p-2`}
                  >
                    <div className="px-2.5 py-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {user.email}
                    </div>
                    <div className="my-1 border-t border-slate-200/80 dark:border-slate-400/15" />
                    <NavLink
                      to="/my-trips"
                      role="menuitem"
                      onClick={() => setIsAccountOpen(false)}
                      className="block rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-blue-300"
                    >
                      My Trips
                    </NavLink>
                    <NavLink
                      to="/personal-info"
                      role="menuitem"
                      onClick={() => setIsAccountOpen(false)}
                      className="block rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-blue-300"
                    >
                      Personal Info
                    </NavLink>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="w-full text-left rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-red-600 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-red-300 cursor-pointer"
                    >
                      Sign out
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link
                to="/login"
                className={`text-xs font-medium transition-colors px-1.5 py-1 whitespace-nowrap ${
                  forceLight
                    ? "text-slate-700 hover:text-blue-600"
                    : "text-slate-700 hover:text-blue-600 dark:text-slate-200 dark:hover:text-blue-400"
                }`}
              >
                Log in
              </Link>
            )}

            <Link
              to="/plan"
              className={`rounded-full px-3.5 sm:px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors whitespace-nowrap ${
                forceLight
                  ? "bg-slate-900 hover:bg-blue-600"
                  : "bg-blue-600 hover:bg-blue-700 shadow-blue-600/25"
              }`}
            >
              Plan My Trip
            </Link>
          </div>
        </nav>

        {showMoreMenu && isMobileMenuOpen ? (
          <div className={`${dropdownSurfaceClass} md:hidden mt-2 rounded-2xl p-3 grid gap-1`}>
            {[...PRIMARY_LINKS, ...SECONDARY_LINKS].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setIsMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        ) : null}
      </div>
    </header>
  );
}
