import axios from 'axios';
import {
  DashboardStats,
  EmailRecord,
  PaginationMeta,
  QueueCounts,
  Sender,
  SlackStatus,
  User,
} from '../types';

export const API_BASE_URL = import.meta.env.VITE_API_URL || '';

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export interface AuthProviders {
  google: boolean;
  local: boolean;
  demo: boolean;
}

export const authApi = {
  getProviders: async (): Promise<AuthProviders> => {
    const { data } = await api.get<{ success: boolean; providers: AuthProviders }>(
      '/api/auth/providers'
    );
    return data.providers;
  },
  getMe: async (): Promise<User> => {
    const { data } = await api.get<{ success: boolean; user: User }>('/api/auth/me');
    return data.user;
  },
  login: async (payload: { email: string; password: string }): Promise<User> => {
    const { data } = await api.post<{ success: boolean; user: User }>('/api/auth/login', payload);
    return data.user;
  },
  register: async (payload: { name: string; email: string; password: string }): Promise<User> => {
    const { data } = await api.post<{ success: boolean; user: User }>(
      '/api/auth/register',
      payload
    );
    return data.user;
  },
  demoLogin: async (): Promise<User> => {
    const { data } = await api.post<{ success: boolean; user: User }>('/api/auth/demo');
    return data.user;
  },
  logout: async (): Promise<void> => {
    await api.post('/api/auth/logout');
  },
  getGoogleLoginUrl: (): string => `${API_BASE_URL}/api/auth/google`,
};

export const sendersApi = {
  list: async (): Promise<Sender[]> => {
    const { data } = await api.get<{ success: boolean; senders: Sender[] }>('/api/senders');
    return data.senders;
  },
  create: async (payload: {
    email: string;
    name?: string;
    smtpHost: string;
    smtpPort: number;
    smtpUser: string;
    smtpPass: string;
    hourlyLimit: number;
  }): Promise<Sender> => {
    const { data } = await api.post<{ success: boolean; sender: Sender }>('/api/senders', payload);
    return data.sender;
  },
  createEthereal: async (payload?: { name?: string; hourlyLimit?: number }): Promise<Sender> => {
    const { data } = await api.post<{ success: boolean; sender: Sender }>(
      '/api/senders/ethereal',
      payload || {}
    );
    return data.sender;
  },
  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/senders/${id}`);
  },
};

export const emailsApi = {
  schedule: async (payload: {
    senderId: string;
    subject: string;
    body: string;
    recipients: string[];
    startTime: string;
    delayBetweenEmails: number;
    hourlyLimit: number;
  }): Promise<{ campaignId: string; scheduledCount: number; duplicateCount: number }> => {
    const { data } = await api.post('/api/emails/schedule', payload);
    return data;
  },
  getStats: async (): Promise<{ stats: DashboardStats; recentEmails: EmailRecord[] }> => {
    const { data } = await api.get('/api/emails/stats');
    return data;
  },
  getScheduled: async (params: {
    page?: number;
    limit?: number;
    status?: string;
    q?: string;
  }): Promise<{ emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const { data } = await api.get('/api/emails/scheduled', { params });
    return data;
  },
  getSent: async (params: {
    page?: number;
    limit?: number;
    status?: string;
    q?: string;
  }): Promise<{ emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const { data } = await api.get('/api/emails/sent', { params });
    return data;
  },
  search: async (params: {
    q: string;
    status?: string;
    page?: number;
    limit?: number;
  }): Promise<{ emails: EmailRecord[]; pagination: PaginationMeta; engine: string }> => {
    const { data } = await api.get('/api/emails/search', { params });
    return data;
  },
  getById: async (id: string): Promise<EmailRecord> => {
    const { data } = await api.get(`/api/emails/${id}`);
    return data.email;
  },
};

export const slackApi = {
  getStatus: async (): Promise<SlackStatus> => {
    const { data } = await api.get<SlackStatus & { success: boolean }>('/api/slack/status');
    return data;
  },
  getConnectUrl: async (): Promise<string> => {
    const { data } = await api.get<{ success: boolean; url: string }>('/api/slack/connect?mode=json');
    return data.url;
  },
  connectDemo: async (): Promise<void> => {
    await api.post('/api/slack/connect-demo');
  },
  connectToken: async (botToken: string): Promise<{ message: string }> => {
    const { data } = await api.post<{ success: boolean; message: string }>(
      '/api/slack/connect-token',
      { botToken }
    );
    return data;
  },
  updateChannel: async (channelId: string, channelName: string): Promise<void> => {
    await api.post('/api/slack/channel', { channelId, channelName });
  },
  disconnect: async (): Promise<void> => {
    await api.post('/api/slack/disconnect');
  },
};

export const queuesApi = {
  getSummary: async (): Promise<{ queue: string; counts: QueueCounts }> => {
    const { data } = await api.get('/api/queues/summary');
    return data;
  },
};
