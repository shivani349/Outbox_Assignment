import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, MailCheck, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { authApi, AuthProviders } from '../services/api';
import { useAuth } from '../context/AuthContext';

type AuthMode = 'login' | 'register';

export const LoginPage: React.FC = () => {
  const { user, loading, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [providers, setProviders] = useState<AuthProviders>({
    google: false,
    local: true,
    demo: true,
  });

  const errorParam = searchParams.get('error');

  useEffect(() => {
    if (!loading && user) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    authApi
      .getProviders()
      .then(setProviders)
      .catch(() => {
        // Keep defaults if providers endpoint is unreachable
      });
  }, []);

  const handleLocalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await authApi.register({ name, email, password });
      } else {
        await authApi.login({ email, password });
      }
      await refreshUser();
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Authentication failed. Please check your details.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      await authApi.demoLogin();
      await refreshUser();
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Demo login failed.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = () => {
    if (!providers.google) {
      setFormError(
        'Google OAuth is not configured in backend/.env. Use email/password or Demo User below.'
      );
      return;
    }
    setRedirecting(true);
    window.location.href = authApi.getGoogleLoginUrl();
  };

  const displayError = formError || (errorParam ? errorParam.replace(/_/g, ' ') : null);

  return (
    <div className="min-h-screen bg-[#F9FAFB] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E7EB] p-8 space-y-6 shadow-sm">
        {/* Branding */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-brand-600 flex items-center justify-center text-white font-bold text-lg">
            R
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#111827] tracking-tight">
              {mode === 'login' ? 'Sign in to ReachInbox' : 'Create your account'}
            </h1>
            <p className="text-sm text-[#6B7280] mt-1">
              Email outreach scheduler powered by BullMQ, Redis &amp; Ethereal SMTP.
            </p>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setFormError(null);
            }}
            className={`py-2 rounded-lg transition ${
              mode === 'login' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setFormError(null);
            }}
            className={`py-2 rounded-lg transition ${
              mode === 'register'
                ? 'bg-white text-[#111827] shadow-sm'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Error Alert */}
        {displayError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleLocalSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || loading}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm transition disabled:opacity-60"
          >
            <span>
              {submitting
                ? mode === 'register'
                  ? 'Creating account...'
                  : 'Signing in...'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Sign In'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Quick Demo + Google OAuth */}
        <div className="space-y-2.5">
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-400">
              or
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {providers.demo && (
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={submitting || loading}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium text-sm transition disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>Continue as Demo User</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={redirecting || loading || submitting}
            className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-xl bg-[#E8F6EC] hover:bg-[#D1F0DB] text-[#111827] font-medium text-sm transition disabled:opacity-60"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>
              {redirecting
                ? 'Redirecting to Google...'
                : providers.google
                  ? 'Continue with Google'
                  : 'Google Sign-In (Not Configured)'}
            </span>
          </button>
        </div>

        {/* Feature highlights */}
        <div className="pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-[11px] text-slate-500">
          <div className="flex flex-col items-center gap-1">
            <Zap className="w-4 h-4 text-brand-600" />
            <span>BullMQ Delayed</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Redis Rate Limit</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <MailCheck className="w-4 h-4 text-purple-600" />
            <span>Slack Alerts</span>
          </div>
        </div>
      </div>
    </div>
  );
};
