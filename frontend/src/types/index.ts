export type EmailStatus =
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'SENT'
  | 'FAILED'
  | 'RETRYING'
  | 'DELIVERY_UNKNOWN';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: 'USER' | 'ADMIN';
}

export interface Sender {
  id: string;
  email: string;
  name: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hourlyLimit: number;
  isActive: boolean;
  sentInCurrentWindow: number;
  createdAt: string;
}

export interface EmailRecord {
  id: string;
  userId: string;
  senderId: string;
  campaignId: string;
  recipient: string;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  providerMessageId: string | null;
  etherealPreviewUrl: string | null;
  errorMessage: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
  sender?: {
    id: string;
    email: string;
    name: string | null;
  };
}

export interface DashboardStats {
  totalScheduled: number;
  totalSent: number;
  failedCount: number;
  connectedSenders: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SlackStatus {
  connected: boolean;
  oauthConfigured?: boolean;
  demoAvailable?: boolean;
  connection: {
    teamId: string;
    teamName: string;
    channelId: string | null;
    channelName: string | null;
    isActive: boolean;
    updatedAt: string;
  } | null;
  channels: Array<{ id: string; name: string }>;
}

export interface QueueCounts {
  waiting: number;
  delayed: number;
  active: number;
  completed: number;
  failed: number;
}
