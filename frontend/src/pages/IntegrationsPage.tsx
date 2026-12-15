import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Link2, RefreshCw, Unlink, Hash, Sparkles, KeyRound } from 'lucide-react';
import toast from 'react-hot-toast';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { useAuth } from '../context/AuthContext';
import { slackApi } from '../services/api';
import { SlackStatus } from '../types';

export const IntegrationsPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [slackStatus, setSlackStatus] = useState<SlackStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showTokenForm, setShowTokenForm] = useState(false);
  const [botToken, setBotToken] = useState('');

  const loadSlack = useCallback(async () => {
    setLoading(true);
    try {
      const status = await slackApi.getStatus();
      setSlackStatus(status);
    } catch {
      toast.error('Failed to load Slack status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSlack();
  }, [loadSlack]);

  useEffect(() => {
    if (searchParams.get('slack') === 'connected') {
      toast.success('Slack workspace connected!');
    } else if (searchParams.get('slack_error')) {
      toast.error(`Slack OAuth error: ${searchParams.get('slack_error')}`);
    }
  }, [searchParams]);

  const handleConnectSlack = async () => {
    setBusy(true);
    try {
      const url = await slackApi.getConnectUrl();
      window.location.href = url;
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to start Slack OAuth';
      toast.error(msg);
      setBusy(false);
    }
  };

  const handleConnectDemoSlack = async () => {
    setBusy(true);
    try {
      await slackApi.connectDemo();
      toast.success('Connected to ReachInbox Demo Slack Workspace!');
      await loadSlack();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to connect Demo Slack';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!botToken.trim()) return;
    setBusy(true);
    try {
      const res = await slackApi.connectToken(botToken.trim());
      toast.success(res.message || 'Slack connected!');
      setBotToken('');
      setShowTokenForm(false);
      await loadSlack();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Invalid Slack Bot Token';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectSlack = async () => {
    setBusy(true);
    try {
      await slackApi.disconnect();
      toast.success('Slack disconnected');
      await loadSlack();
    } catch {
      toast.error('Failed to disconnect Slack');
    } finally {
      setBusy(false);
    }
  };

  const handleChannelChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const channelId = e.target.value;
    const channel = slackStatus?.channels.find((c) => c.id === channelId);
    if (!channel) return;
    try {
      await slackApi.updateChannel(channel.id, channel.name);
      toast.success(`Notification channel set to #${channel.name}`);
      await loadSlack();
    } catch {
      toast.error('Failed to update notification channel');
    }
  };

  return (
    <DashboardLayout onRefresh={loadSlack}>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Integrations</h1>
          <p className="text-sm text-slate-500">
            Manage connected OAuth accounts and real-time rate-limit alerts
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Account Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Account</h2>
                <p className="text-xs text-slate-500">Authenticated workspace session</p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Connected
              </span>
            </div>

            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className="w-10 h-10 rounded-full object-cover"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold">
                  {user?.name?.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">{user?.name}</p>
                <p className="text-xs text-slate-500 truncate">{user?.email}</p>
              </div>
            </div>
          </div>

          {/* Slack Integration Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Slack Alerts</h2>
                <p className="text-xs text-slate-500">
                  Receive instant notifications when a sender hits its hourly limit
                </p>
              </div>
              {loading ? (
                <span className="text-xs text-slate-400">Checking...</span>
              ) : slackStatus?.connected ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                  Disconnected
                </span>
              )}
            </div>

            {slackStatus?.connected && slackStatus.connection ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Workspace:</span>
                    <span className="font-semibold text-slate-900">
                      {slackStatus.connection.teamName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Channel:</span>
                    <span className="font-medium text-slate-800">
                      {slackStatus.connection.channelName
                        ? `#${slackStatus.connection.channelName}`
                        : 'Not selected'}
                    </span>
                  </div>
                </div>

                {slackStatus.channels.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Hash className="w-3.5 h-3.5" /> Notification Channel
                      </span>
                    </label>
                    <select
                      value={slackStatus.connection.channelId || ''}
                      onChange={handleChannelChange}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="" disabled>
                        Select a channel...
                      </option>
                      {slackStatus.channels.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  {slackStatus.oauthConfigured && (
                    <button
                      type="button"
                      onClick={handleConnectSlack}
                      disabled={busy}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reconnect
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDisconnectSlack}
                    disabled={busy}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-700"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {slackStatus?.oauthConfigured ? (
                  <button
                    type="button"
                    onClick={handleConnectSlack}
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition disabled:opacity-60"
                  >
                    <Link2 className="w-4 h-4" />
                    Connect Slack Workspace
                  </button>
                ) : (
                  slackStatus?.demoAvailable && (
                    <button
                      type="button"
                      onClick={handleConnectDemoSlack}
                      disabled={busy}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition disabled:opacity-60"
                    >
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      Connect Demo Slack Workspace
                    </button>
                  )
                )}

                {!showTokenForm ? (
                  <button
                    type="button"
                    onClick={() => setShowTokenForm(true)}
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Connect with Slack Bot Token (xoxb-...)
                  </button>
                ) : (
                  <form onSubmit={handleConnectToken} className="space-y-2 pt-1">
                    <input
                      type="password"
                      required
                      value={botToken}
                      onChange={(e) => setBotToken(e.target.value)}
                      placeholder="xoxb-..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowTokenForm(false);
                          setBotToken('');
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium disabled:opacity-50"
                      >
                        Verify &amp; Connect
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};
