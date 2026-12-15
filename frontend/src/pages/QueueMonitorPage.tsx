import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ExternalLink, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { API_BASE_URL, queuesApi } from '../services/api';
import { QueueCounts } from '../types';

export const QueueMonitorPage: React.FC = () => {
  const [counts, setCounts] = useState<QueueCounts | null>(null);
  const [queueName, setQueueName] = useState('email-sending-queue');
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await queuesApi.getSummary();
      setQueueName(data.queue);
      setCounts(data.counts);
    } catch {
      toast.error('Failed to load queue summary');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const bullBoardUrl = `${API_BASE_URL || 'http://localhost:5000'}/admin/queues`;

  const metrics = [
    { label: 'Waiting', value: counts?.waiting ?? 0, color: 'text-slate-700 bg-slate-100' },
    { label: 'Delayed', value: counts?.delayed ?? 0, color: 'text-blue-700 bg-blue-50' },
    { label: 'Active', value: counts?.active ?? 0, color: 'text-amber-700 bg-amber-50' },
    { label: 'Completed', value: counts?.completed ?? 0, color: 'text-emerald-700 bg-emerald-50' },
    { label: 'Failed', value: counts?.failed ?? 0, color: 'text-rose-700 bg-rose-50' },
  ];

  return (
    <DashboardLayout onRefresh={loadSummary}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Queue Monitor</h1>
            <p className="text-sm text-slate-500">
              Live BullMQ metrics for <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">{queueName}</code>
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadSummary}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <a
              href={bullBoardUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium shadow-sm"
            >
              <Activity className="w-4 h-4" />
              Open Bull Board
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {metrics.map((m) => (
            <div
              key={m.label}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm text-center"
            >
              <span
                className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${m.color}`}
              >
                {m.label}
              </span>
              <p className="text-3xl font-bold text-slate-900 mt-2">
                {loading ? '—' : m.value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
            Embedded Bull Board UI (/admin/queues)
          </div>
          <iframe
            title="Bull Board Queue Monitor"
            src="/admin/queues"
            className="w-full h-[600px] border-0"
          />
        </div>
      </div>
    </DashboardLayout>
  );
};
