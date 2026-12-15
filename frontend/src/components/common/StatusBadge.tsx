import React from 'react';
import { EmailStatus } from '../../types';

const STATUS_STYLES: Record<EmailStatus, { bg: string; text: string; dot: string; label: string }> = {
  SCHEDULED: {
    bg: 'bg-[#FFF1E0] border-amber-200/80',
    text: 'text-[#D97706]',
    dot: 'bg-[#D97706]',
    label: 'Scheduled',
  },
  PROCESSING: {
    bg: 'bg-amber-50 border-amber-200',
    text: 'text-amber-700',
    dot: 'bg-amber-500 animate-pulse',
    label: 'Processing',
  },
  SENT: {
    bg: 'bg-[#F3F4F6] border-slate-200',
    text: 'text-slate-700',
    dot: 'bg-brand-600',
    label: 'Sent',
  },
  FAILED: {
    bg: 'bg-rose-50 border-rose-200',
    text: 'text-rose-700',
    dot: 'bg-rose-500',
    label: 'Failed',
  },
  RETRYING: {
    bg: 'bg-orange-50 border-orange-200',
    text: 'text-orange-700',
    dot: 'bg-orange-500 animate-pulse',
    label: 'Retrying',
  },
  DELIVERY_UNKNOWN: {
    bg: 'bg-purple-50 border-purple-200',
    text: 'text-purple-700',
    dot: 'bg-purple-500',
    label: 'Delivery Unknown',
  },
};

export const StatusBadge: React.FC<{ status: EmailStatus }> = ({ status }) => {
  const style = STATUS_STYLES[status] || STATUS_STYLES.SCHEDULED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${style.bg} ${style.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
};
