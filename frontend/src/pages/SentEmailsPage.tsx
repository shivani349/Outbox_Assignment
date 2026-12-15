import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { StatusBadge } from '../components/common/StatusBadge';
import { emailsApi } from '../services/api';
import { EmailRecord, PaginationMeta } from '../types';

export const SentEmailsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 0,
  });
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState(initialQuery);
  const [searchEngine, setSearchEngine] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchSent = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        if (search.trim()) {
          const res = await emailsApi.search({
            q: search.trim(),
            status: statusFilter || undefined,
            page,
            limit: 15,
          });
          setEmails(res.emails);
          setPagination(res.pagination);
          setSearchEngine(res.engine);
        } else {
          const res = await emailsApi.getSent({
            page,
            limit: 15,
            status: statusFilter || undefined,
          });
          setEmails(res.emails);
          setPagination(res.pagination);
          setSearchEngine(null);
        }
      } catch {
        toast.error('Failed to load sent emails');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, search]
  );

  useEffect(() => {
    fetchSent(1);
  }, [fetchSent]);

  return (
    <DashboardLayout onRefresh={() => fetchSent(pagination.page)}>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Sent Emails</h1>
            <p className="text-sm text-slate-500">
              Delivery history, Ethereal SMTP previews, and Elasticsearch full-text search
            </p>
          </div>
          <div className="flex items-center gap-2">
            {searchEngine && (
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                Engine: {searchEngine}
              </span>
            )}
            <button
              type="button"
              onClick={() => fetchSent(pagination.page)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Full-text search (recipient, subject, body, sender)..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option value="">All Delivery Statuses</option>
            <option value="SENT">Sent</option>
            <option value="FAILED">Failed</option>
            <option value="RETRYING">Retrying</option>
            <option value="DELIVERY_UNKNOWN">Delivery Unknown</option>
          </select>
        </div>

        {/* Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : emails.length === 0 ? (
            <div className="p-14 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">No sent emails found</p>
              <p className="text-xs text-slate-500">
                Completed and failed deliveries will appear here once processed by the worker.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3">Recipient</th>
                    <th className="px-6 py-3">Subject</th>
                    <th className="px-6 py-3">Sender</th>
                    <th className="px-6 py-3">Sent / Updated</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {emails.map((email) => (
                    <tr key={email.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {email.recipient}
                      </td>
                      <td className="px-6 py-3.5 text-slate-600 max-w-xs truncate">
                        {email.subject}
                      </td>
                      <td className="px-6 py-3.5 text-slate-500">{email.sender?.email || '—'}</td>
                      <td className="px-6 py-3.5 text-xs text-slate-600">
                        {new Date(email.sentAt || email.updatedAt).toLocaleString()}
                      </td>
                      <td className="px-6 py-3.5">
                        <StatusBadge status={email.status} />
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        {email.etherealPreviewUrl ? (
                          <a
                            href={email.etherealPreviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
                          >
                            Ethereal <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div className="px-6 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => fetchSent(pagination.page - 1)}
                  className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => fetchSent(pagination.page + 1)}
                  className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};
