import React, { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import toast from 'react-hot-toast';
import {
  X,
  Upload,
  Clock,
  Users,
  AlertCircle,
  Send,
  Trash2,
  FileText,
} from 'lucide-react';
import { emailsApi, sendersApi } from '../../services/api';
import { Sender } from '../../types';

interface ComposeEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScheduled?: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDuration(totalMs: number): string {
  if (totalMs <= 0) return 'Instant';
  const totalSeconds = Math.ceil(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0 && hours === 0) parts.push(`${seconds}s`);
  return parts.join(' ') || '< 1s';
}

function getDefaultStartTimeLocal(): string {
  const d = new Date(Date.now() + 2 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const ComposeEmailModal: React.FC<ComposeEmailModalProps> = ({
  isOpen,
  onClose,
  onScheduled,
}) => {
  const [senders, setSenders] = useState<Sender[]>([]);
  const [senderId, setSenderId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [startTime, setStartTime] = useState(getDefaultStartTimeLocal());
  const [delayBetweenEmails, setDelayBetweenEmails] = useState(2000);
  const [hourlyLimit, setHourlyLimit] = useState(100);

  const [recipients, setRecipients] = useState<string[]>([]);
  const [invalidCount, setInvalidCount] = useState(0);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [manualEmailInput, setManualEmailInput] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    sendersApi
      .list()
      .then((list) => {
        setSenders(list);
        if (list.length > 0 && !senderId) {
          setSenderId(list[0].id);
          setHourlyLimit(list[0].hourlyLimit);
        }
      })
      .catch(() => {
        toast.error('Failed to load senders');
      });
  }, [isOpen, senderId]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadedFileName(file.name);

    const processTokens = (tokens: string[]) => {
      const validSet = new Set(recipients);
      let invalid = 0;
      let dupes = 0;

      for (const raw of tokens) {
        const trimmed = raw.trim().toLowerCase();
        if (!trimmed) continue;
        if (EMAIL_REGEX.test(trimmed)) {
          if (validSet.has(trimmed)) {
            dupes++;
          } else {
            validSet.add(trimmed);
          }
        } else if (trimmed.includes('@') || !trimmed.toLowerCase().includes('email')) {
          // Ignore header row "email"
          invalid++;
        }
      }

      setRecipients(Array.from(validSet));
      setInvalidCount((prev) => prev + invalid);
      setDuplicateCount((prev) => prev + dupes);
      toast.success(`Parsed ${file.name}`);
    };

    if (file.name.toLowerCase().endsWith('.txt')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const text = String(ev.target?.result || '');
        const tokens = text.split(/[\r\n,;]+/);
        processTokens(tokens);
      };
      reader.readAsText(file);
    } else {
      Papa.parse<string[]>(file, {
        skipEmptyLines: true,
        complete: (results) => {
          const tokens: string[] = [];
          for (const row of results.data) {
            if (Array.isArray(row)) {
              for (const cell of row) {
                if (typeof cell === 'string') tokens.push(cell);
              }
            }
          }
          processTokens(tokens);
        },
        error: () => {
          toast.error('Failed to parse CSV file');
        },
      });
    }
    e.target.value = '';
  };

  const handleAddManualRecipients = () => {
    if (!manualEmailInput.trim()) return;
    const tokens = manualEmailInput.split(/[\s,;]+/);
    const validSet = new Set(recipients);
    let invalid = 0;
    let dupes = 0;

    for (const token of tokens) {
      const clean = token.trim().toLowerCase();
      if (!clean) continue;
      if (EMAIL_REGEX.test(clean)) {
        if (validSet.has(clean)) dupes++;
        else validSet.add(clean);
      } else {
        invalid++;
      }
    }

    setRecipients(Array.from(validSet));
    setInvalidCount((prev) => prev + invalid);
    setDuplicateCount((prev) => prev + dupes);
    setManualEmailInput('');
  };

  const removeRecipient = (emailToRemove: string) => {
    setRecipients((prev) => prev.filter((r) => r !== emailToRemove));
  };

  const estimatedDurationMs = useMemo(() => {
    const count = recipients.length;
    if (count <= 1) return 0;
    const delayBasedMs = (count - 1) * Math.max(0, delayBetweenEmails);
    const hoursNeeded = hourlyLimit > 0 ? Math.floor((count - 1) / hourlyLimit) : 0;
    const rateLimitMs = hoursNeeded * 3600 * 1000;
    return Math.max(delayBasedMs, rateLimitMs);
  }, [recipients.length, delayBetweenEmails, hourlyLimit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!senderId) {
      toast.error('Please select or create a sender first');
      return;
    }
    if (recipients.length === 0) {
      toast.error('Please add at least one valid recipient');
      return;
    }
    if (!subject.trim() || !body.trim()) {
      toast.error('Subject and body are required');
      return;
    }

    const parsedDate = new Date(startTime);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() < Date.now() - 5000) {
      toast.error('Start time must be in the future');
      return;
    }

    setSubmitting(true);
    try {
      const res = await emailsApi.schedule({
        senderId,
        subject: subject.trim(),
        body: body.trim(),
        recipients,
        startTime: parsedDate.toISOString(),
        delayBetweenEmails,
        hourlyLimit,
      });

      toast.success(`Scheduled ${res.scheduledCount} email(s) successfully!`);
      setSubject('');
      setBody('');
      setRecipients([]);
      setInvalidCount(0);
      setDuplicateCount(0);
      setUploadedFileName(null);
      onScheduled?.();
      onClose();
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to schedule emails';
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Compose New Email Campaign</h2>
            <p className="text-xs text-slate-500">
              Schedule emails via BullMQ delayed jobs with sender-level rate limiting
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-5">
          {/* Sender */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              From Sender
            </label>
            {senders.length === 0 ? (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                No senders configured yet. Go to <strong>Senders</strong> to add an Ethereal SMTP
                sender first.
              </div>
            ) : (
              <select
                value={senderId}
                onChange={(e) => {
                  setSenderId(e.target.value);
                  const found = senders.find((s) => s.id === e.target.value);
                  if (found) setHourlyLimit(found.hourlyLimit);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                {senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name ? `${s.name} (${s.email})` : s.email} — Limit: {s.hourlyLimit}/hr
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Recipients CSV/TXT + Manual */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium text-slate-700">
                Recipients (CSV / TXT or Manual)
              </label>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" />
                Upload CSV / TXT
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualEmailInput}
                onChange={(e) => setManualEmailInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddManualRecipients();
                  }
                }}
                placeholder="Enter email addresses separated by comma or space..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
              <button
                type="button"
                onClick={handleAddManualRecipients}
                className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-medium hover:bg-slate-900 transition"
              >
                Add
              </button>
            </div>

            {/* Stats & Preview */}
            {(recipients.length > 0 || invalidCount > 0 || uploadedFileName) && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  {uploadedFileName && (
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <FileText className="w-3.5 h-3.5" />
                      {uploadedFileName}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                    <Users className="w-3.5 h-3.5" />
                    {recipients.length} valid
                  </span>
                  {invalidCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-medium text-rose-600">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {invalidCount} invalid skipped
                    </span>
                  )}
                  {duplicateCount > 0 && (
                    <span className="text-slate-500">{duplicateCount} duplicates removed</span>
                  )}
                </div>

                {recipients.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {recipients.slice(0, 50).map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs text-slate-700"
                      >
                        {email}
                        <button
                          type="button"
                          onClick={() => removeRecipient(email)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    {recipients.length > 50 && (
                      <span className="text-xs text-slate-500 self-center px-2">
                        +{recipients.length - 50} more
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Subject */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Subject</label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Quick question about your outreach workflow"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          {/* Body */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Email Body</label>
            <textarea
              required
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Hi there,&#10;&#10;Write your email message here..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          {/* Scheduling Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Start Date & Time
              </label>
              <input
                type="datetime-local"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Min Delay (ms)
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={delayBetweenEmails}
                onChange={(e) => setDelayBetweenEmails(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Hourly Limit
              </label>
              <input
                type="number"
                min={1}
                value={hourlyLimit}
                onChange={(e) => setHourlyLimit(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>

          {/* Estimated Duration */}
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-brand-50 border border-brand-100 text-xs text-brand-700">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="w-4 h-4" />
              Estimated Sending Duration:
            </span>
            <span className="font-semibold">{formatDuration(estimatedDurationMs)}</span>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="submit"
              disabled={submitting || senders.length === 0 || recipients.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-medium transition shadow-sm"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Scheduling...' : `Schedule ${recipients.length || ''} Email(s)`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
