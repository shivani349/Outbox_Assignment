import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Plus, Sparkles, Trash2, Shield } from 'lucide-react';
import toast from 'react-hot-toast';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { sendersApi } from '../services/api';
import { Sender } from '../types';

export const SendersPage: React.FC = () => {
  const [senders, setSenders] = useState<Sender[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [creatingEthereal, setCreatingEthereal] = useState(false);

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [smtpHost, setSmtpHost] = useState('smtp.ethereal.email');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [hourlyLimit, setHourlyLimit] = useState(100);
  const [submitting, setSubmitting] = useState(false);

  const loadSenders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await sendersApi.list();
      setSenders(list);
    } catch {
      toast.error('Failed to load senders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSenders();
  }, [loadSenders]);

  const handleAddSender = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await sendersApi.create({
        email,
        name: name || undefined,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
        hourlyLimit,
      });
      toast.success('Sender added securely');
      setEmail('');
      setName('');
      setSmtpUser('');
      setSmtpPass('');
      setShowAddForm(false);
      loadSenders();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to add sender';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateEthereal = async () => {
    setCreatingEthereal(true);
    try {
      const sender = await sendersApi.createEthereal({
        name: 'Ethereal Sandbox',
        hourlyLimit: 100,
      });
      toast.success(`Created Ethereal sender: ${sender.email}`);
      loadSenders();
    } catch {
      toast.error('Failed to create Ethereal test account');
    } finally {
      setCreatingEthereal(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await sendersApi.remove(id);
      toast.success('Sender removed');
      setSenders((prev) => prev.filter((s) => s.id !== id));
    } catch {
      toast.error('Failed to remove sender');
    }
  };

  return (
    <DashboardLayout onRefresh={loadSenders}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Senders</h1>
            <p className="text-sm text-slate-500">
              Manage Ethereal SMTP sender accounts and per-sender hourly rate limits
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleCreateEthereal}
              disabled={creatingEthereal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-brand-200 bg-brand-50 hover:bg-brand-100 text-brand-700 text-sm font-medium transition disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              {creatingEthereal ? 'Creating...' : 'Auto-Create Ethereal Sender'}
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition"
            >
              <Plus className="w-4 h-4" />
              Add Custom SMTP
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddSender}
            className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Add SMTP Sender</h2>
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                <Shield className="w-3.5 h-3.5" />
                Encrypted with AES-256-GCM at rest
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Sender Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sender@ethereal.email"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex from ReachInbox"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hourly Limit
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={hourlyLimit}
                  onChange={(e) => setHourlyLimit(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SMTP Host</label>
                <input
                  type="text"
                  required
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SMTP Port</label>
                <input
                  type="number"
                  required
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SMTP User</label>
                <input
                  type="text"
                  required
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  SMTP Password
                </label>
                <input
                  type="password"
                  required
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-medium hover:bg-brand-700 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Sender'}
              </button>
            </div>
          </form>
        )}

        {/* Senders Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-40 bg-white rounded-2xl border border-slate-200 animate-pulse" />
            ))}
          </div>
        ) : senders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
            <Mail className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">No senders connected</p>
            <p className="text-xs text-slate-500">
              Click <strong>Auto-Create Ethereal Sender</strong> to spin up a real Ethereal SMTP
              account in one click.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {senders.map((sender) => {
              const pct = Math.min(
                100,
                Math.round((sender.sentInCurrentWindow / sender.hourlyLimit) * 100)
              );
              return (
                <div
                  key={sender.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {sender.name || sender.email}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">{sender.email}</p>
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {sender.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Current Hour Usage</span>
                      <span className="font-medium text-slate-800">
                        {sender.sentInCurrentWindow} / {sender.hourlyLimit}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand-600 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {sender.smtpHost}:{sender.smtpPort}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDelete(sender.id)}
                      className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
