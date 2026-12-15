import React, { useCallback, useEffect, useState } from 'react';
import { Clock, CheckCircle2, AlertTriangle, Mail, RefreshCw, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { emailsApi } from '../services/api';
import { DashboardStats, EmailRecord } from '../types';

export const OverviewPage: React.FC = () => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentEmails, setRecentEmails] = useState<EmailRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await emailsApi.getStats();
      setStats(data.stats);
      setRecentEmails(data.recentEmails);
    } catch {
      toast.error('Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) {
      loadOverview();
      return;
    }
    setSearching(true);
    try {
      const res = await emailsApi.search({ q: searchTerm.trim(), limit: 15 });
      setRecentEmails(res.emails);
    } catch {
      toast.error('Search failed');
    } finally {
      setSearching(false);
    }
  };

  const cards = [
    {
      label: 'Total Scheduled',
      value: stats?.totalScheduled ?? 0,
      icon: Clock,
      color: 'text-blue-600 bg-blue-50',
    },
    {
      label: 'Total Sent',
      value: stats?.totalSent ?? 0,
      icon: CheckCircle2,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Failed / Unknown',
      value: stats?.failedCount ?? 0,
      icon: AlertTriangle,
      color: 'text-rose-600 bg-rose-50',
    },
    {
      label: 'Connected Senders',
      value: stats?.connectedSenders ?? 0,
      icon: Mail,
      color: 'text-purple-600 bg-purple-50',
    },
  ];

  return (
    <DashboardLayout onRefresh={loadOverview}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Overview</h1>
            <p className="text-sm text-slate-500">
              Real-time snapshot of your scheduled and delivered email campaigns
            </p>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition self-start"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map(({ label, value, icon: Icon, color }) => (
            <div
              key={label}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                  {label}
                </p>
                <p className="text-3xl font-bold text-slate-900 mt-1.5">
                  {loading ? '—' : value.toLocaleString()}
                </p>
              </div>
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          ))}
        </div>

        {/* Recent Activity + Search */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Recent Email Activity</h2>
            <form onSubmit={handleSearch} className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter recent activity..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </form>
          </div>

          {loading || searching ? (
            <div className="p-6 space-y-3">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : recentEmails.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No email activity yet. Click <strong>Compose New Email</strong> to schedule your first
              campaign.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3">Recipient</th>
                    <th className="px-6 py-3">Subject</th>
                    <th className="px-6 py-3">Sender</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentEmails.map((email) => (
                    <tr key={email.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {email.recipient}
                      </td>
                      <td className="px-6 py-3.5 text-slate-600 max-w-xs truncate">
                        {email.subject}
                      </td>
                      <td className="px-6 py-3.5 text-slate-500">{email.sender?.email || '—'}</td>
                      <td className="px-6 py-3.5">
                        <StatusBadge status={email.status} />
                      </td>
                      <td className="px-6 py-3.5 text-xs text-slate-500">
                        {new Date(email.sentAt || email.scheduledAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};
