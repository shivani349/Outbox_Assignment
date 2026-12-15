import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Clock,
  CheckCircle2,
  Mail,
  Plug,
  Activity,
  Plus,
  LogOut,
  Search,
  ChevronDown,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ComposeEmailModal } from '../modals/ComposeEmailModal';

interface DashboardLayoutProps {
  children: React.ReactNode;
  onRefresh?: () => void;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/scheduled', label: 'Scheduled Emails', icon: Clock },
  { to: '/sent', label: 'Sent Emails', icon: CheckCircle2 },
  { to: '/senders', label: 'Senders', icon: Mail },
  { to: '/integrations', label: 'Integrations', icon: Plug },
  { to: '/queues', label: 'Queue Monitor', icon: Activity },
];

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children, onRefresh }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/sent?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-white">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-[#E5E7EB] flex flex-col shrink-0">
        <div className="h-16 px-6 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-600 flex items-center justify-center text-white font-bold text-sm">
            R
          </div>
          <div>
            <span className="font-bold text-[#111827] tracking-tight">ReachInbox</span>
          </div>
        </div>

        {/* User Profile Card in Sidebar */}
        <div className="px-4 pb-3">
          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F4F5F7]">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="w-8 h-8 rounded-full object-cover"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 flex items-center justify-center font-semibold text-xs">
                {user?.name?.charAt(0).toUpperCase() || 'U'}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#111827] truncate">{user?.name}</div>
              <div className="text-[11px] text-[#6B7280] truncate">{user?.email}</div>
            </div>
          </div>
        </div>

        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={() => setIsComposeOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-full border-2 border-brand-500 text-brand-600 hover:bg-brand-50 text-sm font-semibold transition"
          >
            <Plus className="w-4 h-4" />
            Compose
          </button>
        </div>

        <div className="px-5 pb-1.5 text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-wider">
          CORE
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#E8F6EC] text-[#111827] font-semibold'
                    : 'text-[#6B7280] hover:bg-[#F4F5F7] hover:text-[#111827]'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-[#E5E7EB] text-xs text-[#9CA3AF]">
          BullMQ + Redis + PostgreSQL
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4">
          <form onSubmit={handleGlobalSearch} className="relative max-w-md w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search emails via Elasticsearch..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </form>

          {/* User Profile Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="flex items-center gap-3 px-2.5 py-1.5 rounded-xl hover:bg-slate-100 transition"
            >
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className="w-8 h-8 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-semibold text-sm">
                  {user?.name?.charAt(0).toUpperCase() || 'U'}
                </div>
              )}
              <div className="text-left hidden sm:block">
                <div className="text-sm font-medium text-slate-900 leading-tight">
                  {user?.name}
                </div>
                <div className="text-xs text-slate-500 leading-tight">{user?.email}</div>
              </div>
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-52 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-40">
                <div className="px-4 py-2 border-b border-slate-100 sm:hidden">
                  <div className="text-sm font-medium text-slate-900">{user?.name}</div>
                  <div className="text-xs text-slate-500 truncate">{user?.email}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 transition"
                >
                  <LogOut className="w-4 h-4" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">{children}</main>
      </div>

      <ComposeEmailModal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        onScheduled={onRefresh}
      />
    </div>
  );
};
