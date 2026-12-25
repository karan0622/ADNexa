import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  FileText,
  CreditCard,
  Receipt,
  BarChart3,
  Settings,
  Search,
  Plus,
  Bell,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { BrandMark } from '@/components/BrandMark';
import { PageLoader } from '@/components/ui/EmptyState';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { formatCurrency, humanizeDates } from '@/lib/format';
import type { NotificationItem } from '@/types';

interface NavGroup {
  key: 'workspace' | 'finance' | 'system';
  label: string;
  items: Array<{ to: string; label: string; icon: any; end?: boolean }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'workspace',
    label: 'Workspace',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/projects', label: 'Projects', icon: FolderKanban },
      { to: '/clients', label: 'Clients', icon: Users },
    ],
  },
  {
    key: 'finance',
    label: 'Finance',
    items: [
      { to: '/invoices', label: 'Invoices', icon: FileText },
      { to: '/payments', label: 'Payments', icon: CreditCard },
      { to: '/expenses', label: 'Expenses', icon: Receipt },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
    ],
  },
  {
    key: 'system',
    label: 'System',
    items: [{ to: '/settings', label: 'Settings', icon: Settings }],
  },
];

export function Layout() {
  const { user, settings, theme, toggleTheme, logout, toasts, dismissToast } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('adnexa_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    workspace: true,
    finance: true,
    system: true,
  });

  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('adnexa_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    setMobileOpen(false);
    setQuickOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    api
      .get<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => {
        if (active) setNotifications(res.notifications || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    } else {
      setSearchQuery('');
      setSearchResults(null);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<any>(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const brandName = settings?.business_name || 'ADNEXA®';

  const renderSidebar = (isMobile = false) => {
    const isMini = collapsed && !isMobile;
    return (
      <div className="flex flex-col h-full">
        {/* Brand Section */}
        <div
          className={`h-15 flex items-center border-b border-[var(--border-subtle)] ${
            isMini ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            {settings?.logo_url ? (
              <img
                src={settings.logo_url}
                alt={brandName}
                className="w-8 h-8 rounded-lg object-contain border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <BrandMark />
            )}
            {!isMini && (
              <div className="min-w-0 leading-tight">
                <div className="display !leading-tight text-[15px] truncate">
                  {brandName}
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">Studio OS</div>
              </div>
            )}
          </Link>

          {!isMobile && !isMini && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Collapse sidebar"
              className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] row-hover transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-3 py-5 space-y-6 overflow-y-auto">
          {NAV_GROUPS.map((group) => {
            const isOpen = openGroups[group.key] !== false;
            return (
              <div key={group.key}>
                {!isMini && (
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGroups((prev) => ({ ...prev, [group.key]: !isOpen }))
                    }
                    className="w-full flex items-center justify-between px-2.5 pb-2 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                  >
                    <span>{group.label}</span>
                    {isOpen ? (
                      <ChevronDown className="w-3 h-3 opacity-60" />
                    ) : (
                      <ChevronRight className="w-3 h-3 opacity-60" />
                    )}
                  </button>
                )}

                {(isMini || isOpen) && (
                  <div className="space-y-0.5">
                    {group.items.map(({ to, label, icon: Icon, end }) => (
                      <NavLink
                        key={to}
                        to={to}
                        end={end}
                        title={isMini ? label : undefined}
                        className={({ isActive }) =>
                          `flex items-center ${
                            isMini ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                          } py-2.5 rounded-lg text-sm transition-colors ${
                            isActive
                              ? 'bg-[var(--active-nav)] text-[var(--text-primary)] font-medium'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-accent-text' : 'text-[var(--text-muted)]'
                              }`}
                            />
                            {!isMini && <span className="truncate">{label}</span>}
                          </>
                        )}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Expand button when collapsed */}
        {!isMobile && isMini && (
          <div className="p-2.5 border-t border-[var(--border-subtle)] flex justify-center">
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar"
              className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] row-hover transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Fixed Collapsible Sidebar */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] z-30 transition-[width] duration-200 ${
          collapsed ? 'lg:w-[68px]' : 'lg:w-[232px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-60 max-w-[80vw] bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] h-full">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute top-4 right-3 p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebar(true)}
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          collapsed ? 'lg:pl-[68px]' : 'lg:pl-[232px]'
        }`}
      >
        {/* Calm Header Bar */}
        <header className="no-print sticky top-0 z-20 h-15 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/92 backdrop-blur-md px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="flex items-center justify-between gap-3 sm:w-full max-w-xs p-2 sm:px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-xs text-[var(--text-muted)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline truncate">Search clients, projects, invoices...</span>
              </span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[12px] rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Right Controls — Single Clear "+ New" Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setQuickOpen((v) => !v);
                  setNotifOpen(false);
                  setProfileOpen(false);
                }}
                className="btn-secondary !py-2 !px-3.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>

              {quickOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setQuickOpen(false)} />
                  <div className="absolute right-0 mt-2 w-48 surface-card p-1.5 z-20 shadow-xl">
                    {[
                      { label: 'New Project', to: '/projects?action=new', icon: FolderKanban },
                      { label: 'New Client', to: '/clients?action=new', icon: Users },
                      { label: 'New Invoice', to: '/invoices/new', icon: FileText },
                      { label: 'Record Payment', to: '/payments?action=new', icon: CreditCard },
                      { label: 'Add Expense', to: '/expenses?action=new', icon: Receipt },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setQuickOpen(false);
                          navigate(item.to);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover transition-colors cursor-pointer"
                      >
                        <item.icon className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        {item.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setQuickOpen(false);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                className="relative p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-accent" />
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 surface-card z-20 shadow-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
                      <span className="text-xs font-semibold">Reminders</span>
                      <span className="text-[12px] text-[var(--text-muted)]">
                        {notifications.length}
                      </span>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                      {notifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                          No pending reminders.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              navigate(n.link);
                            }}
                            className="w-full text-left px-4 py-3 row-hover transition-colors cursor-pointer"
                          >
                            <div className="text-[12px] font-medium text-[var(--text-muted)]">
                              {n.category}
                            </div>
                            <p className="text-xs font-medium mt-0.5">{humanizeDates(n.title)}</p>
                            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                              {humanizeDates(n.subtitle)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setQuickOpen(false);
                  setNotifOpen(false);
                }}
                aria-label="Account menu"
                className="flex items-center gap-2 p-1 rounded-lg row-hover transition-colors cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-strong)] text-xs font-semibold flex items-center justify-center text-[var(--text-primary)]">
                  {(user?.full_name || 'A').charAt(0).toUpperCase()}
                </div>
              </button>

              {profileOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setProfileOpen(false)} />
                  <div className="absolute right-0 mt-2 w-52 surface-card p-1.5 z-20 shadow-xl">
                    <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] mb-1">
                      <p className="text-xs font-medium truncate">{user?.full_name}</p>
                      <p className="text-[12px] text-[var(--text-muted)] truncate">{user?.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/settings');
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs text-negative hover:bg-rose-500/10 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Generously Spaced Readable Canvas */}
        <main className="app-main flex-1 px-4 sm:px-6 lg:px-10 py-8 max-w-[1240px] w-full mx-auto">
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setSearchOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg surface-card overflow-hidden shadow-2xl">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-subtle)]">
              <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search clients, projects, invoices, payments..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-[12px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)] cursor-pointer"
              >
                ESC
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2.5 space-y-3">
              {!searchQuery.trim() ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">
                  Start typing to find any client, project, or invoice.
                </p>
              ) : !searchResults ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">Searching...</p>
              ) : (
                <>
                  {searchResults.clients?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
                        Clients
                      </div>
                      {searchResults.clients.map((c: any) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/clients/${c.id}`);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs row-hover cursor-pointer"
                        >
                          <span className="font-medium">{c.company_name || c.full_name}</span>
                          <span className="text-[var(--text-muted)]">{c.client_code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.projects?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
                        Projects
                      </div>
                      {searchResults.projects.map((p: any) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/projects/${p.id}`);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs row-hover cursor-pointer"
                        >
                          <span className="font-medium">{p.name}</span>
                          <span className="text-[var(--text-muted)]">{p.status}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.invoices?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
                        Invoices
                      </div>
                      {searchResults.invoices.map((i: any) => (
                        <button
                          key={i.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/invoices/${i.id}`);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs row-hover cursor-pointer"
                        >
                          <span className="font-medium font-mono-num">{i.invoice_number}</span>
                          <span className="text-[var(--text-muted)]">
                            {formatCurrency(i.grand_total)} · {i.status}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.payments?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
                        Payments
                      </div>
                      {searchResults.payments.map((p: any) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('/payments');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs row-hover cursor-pointer"
                        >
                          <span className="font-medium font-mono-num">{p.payment_code}</span>
                          <span className="text-positive">{formatCurrency(p.amount)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.expenses?.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 text-[12px] font-medium text-[var(--text-muted)]">
                        Expenses
                      </div>
                      {searchResults.expenses.map((e: any) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('/expenses');
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-xs row-hover cursor-pointer"
                        >
                          <span className="font-medium">{e.title}</span>
                          <span className="text-[var(--text-muted)]">{formatCurrency(e.amount)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {!(
                    searchResults.clients?.length ||
                    searchResults.projects?.length ||
                    searchResults.invoices?.length ||
                    searchResults.payments?.length ||
                    searchResults.expenses?.length
                  ) && (
                    <p className="text-xs text-[var(--text-muted)] text-center py-6">
                      No matching records found.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sober Toast Notifications */}
      <div role="status" className="no-print fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-xs">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium shadow-xl cursor-pointer"
          >
            {t.type === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-negative" />
            ) : t.type === 'info' ? (
              <Info className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-positive" />
            )}
            <span className="text-[var(--text-primary)]">{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
