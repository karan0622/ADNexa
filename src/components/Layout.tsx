import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  House,
  FolderKanban,
  Users,
  FileText,
  Receipt,
  BarChart3,
  Settings,
  Search,
  Plus,
  Sun,
  Moon,
  LogOut,
  Ellipsis,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { BrandMark } from '@/components/BrandMark';
import { PageLoader } from '@/components/ui/EmptyState';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { formatCurrency } from '@/lib/format';
import type { NotificationItem } from '@/types';

const NAV = [
  { to: '/', label: 'Home', icon: House, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/invoices', label: 'Invoices', icon: FileText, also: '/payments' },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];
const PHONE_TABS = 4;

const CREATE = [
  { label: 'Invoice', to: '/invoices/new' },
  { label: 'Payment received', to: '/payments?action=new' },
  { label: 'Project', to: '/projects?action=new' },
  { label: 'Client', to: '/clients?action=new' },
  { label: 'Expense', to: '/expenses?action=new' },
];

export function Layout() {
  const { settings, theme, toggleTheme, logout, toasts, dismissToast } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [moreOpen, setMoreOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMoreOpen(false);
    setQuickOpen(false);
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
  const isCurrent = (item: (typeof NAV)[number], active: boolean) =>
    active || Boolean(item.also && location.pathname.startsWith(item.also));

  const brand = (
    <Link to="/" className="flex items-center gap-2.5 min-w-0">
      {settings?.logo_url ? (
        <img src={settings.logo_url} alt="" className="w-8 h-8 rounded-md object-contain shrink-0" />
      ) : (
        <BrandMark />
      )}
      <span className="font-semibold truncate">{brandName}</span>
    </Link>
  );

  const sideLink = (item: (typeof NAV)[number]) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm ${
          isCurrent(item, isActive)
            ? 'bg-[var(--active-nav)] text-accent-text font-semibold'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover'
        }`
      }
    >
      <item.icon className="w-[18px] h-[18px] shrink-0" />
      {item.label}
      {item.to === '/' && notifications.length > 0 && (
        <span
          className="ml-auto text-xs font-semibold font-mono-num"
          title={`${notifications.length} need attention`}
        >
          {notifications.length}
        </span>
      )}
    </NavLink>
  );

  const accountLinks = (
    <>
      <button
        type="button"
        onClick={toggleTheme}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
      </button>
      <button
        type="button"
        onClick={() => logout()}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] row-hover cursor-pointer"
      >
        <LogOut className="w-[18px] h-[18px]" />
        Sign out
      </button>
    </>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <aside className="no-print hidden lg:flex flex-col fixed inset-y-0 w-[220px] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] z-30">
        <div className="h-16 flex items-center px-5">{brand}</div>
        <nav aria-label="Main" className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
          {NAV.map(sideLink)}
        </nav>
        <div className="p-3 border-t border-[var(--border-subtle)]">{accountLinks}</div>
      </aside>

      <div className="lg:pl-[220px] flex flex-col min-h-screen">
        <header className="no-print sticky top-0 z-20 h-16 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-3">
          <div className="lg:hidden min-w-0">{brand}</div>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden lg:flex items-center gap-2.5 w-72 px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-sm text-[var(--text-muted)] cursor-pointer"
          >
            <Search className="w-4 h-4" />
            Search everything
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="icon-btn lg:hidden"
            >
              <Search className="w-5 h-5" />
            </button>
            <div className="relative">
              <button
                type="button"
                aria-expanded={quickOpen}
                onClick={() => setQuickOpen((v) => !v)}
                className="btn-secondary"
              >
                <Plus className="w-4 h-4" />
                New
              </button>
              {quickOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setQuickOpen(false)} />
                  <div className="absolute right-0 mt-2 w-52 surface-card p-1.5 z-20 shadow-lg">
                    {CREATE.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setQuickOpen(false);
                          navigate(item.to);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-md text-sm row-hover cursor-pointer"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="app-main flex-1 px-4 sm:px-6 lg:px-10 pt-7 pb-28 lg:pb-12 max-w-[1160px] w-full mx-auto">
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Phone navigation */}
      {moreOpen && (
        <div className="no-print lg:hidden">
          <div className="fixed inset-0 z-30 bg-black/45" onClick={() => setMoreOpen(false)} />
          <div className="fixed inset-x-0 bottom-0 z-40 rounded-t-2xl bg-[var(--bg-surface)] p-3 pb-[calc(5rem+env(safe-area-inset-bottom))]">
            {NAV.slice(PHONE_TABS).map(sideLink)}
            <div className="mt-2 pt-2 border-t border-[var(--border-subtle)]">{accountLinks}</div>
          </div>
        </div>
      )}
      <nav
        aria-label="Main"
        className="no-print lg:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)]"
      >
        {NAV.slice(0, PHONE_TABS).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 py-2.5 text-[12px] ${
                isCurrent(item, isActive) ? 'text-accent-text font-semibold' : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <item.icon className="w-5 h-5" />
            {item.label}
          </NavLink>
        ))}
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex flex-col items-center gap-1 py-2.5 text-[12px] cursor-pointer ${
            NAV.slice(PHONE_TABS).some((i) => location.pathname.startsWith(i.to)) ? 'text-accent-text font-semibold' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Ellipsis className="w-5 h-5" />
          More
        </button>
      </nav>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => setSearchOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg surface-card overflow-hidden shadow-lg">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-subtle)]">
              <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search everything"
                placeholder="Search everything"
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
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm row-hover cursor-pointer"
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
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm row-hover cursor-pointer"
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
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm row-hover cursor-pointer"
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
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm row-hover cursor-pointer"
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
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-sm row-hover cursor-pointer"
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

      {/* Toasts */}
      <div role="status" className="no-print fixed bottom-20 lg:bottom-5 right-4 lg:right-5 z-50 flex flex-col gap-2 max-w-xs">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm shadow-lg cursor-pointer"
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
