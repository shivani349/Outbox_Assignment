import { Client } from '@elastic/elasticsearch';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

export const EMAIL_INDEX_NAME = 'reachinbox-emails';

export const esClient = new Client({
  node: env.ELASTICSEARCH_URL,
  requestTimeout: 5000,
});

export interface EmailSearchDocument {
  id: string;
  userId: string;
  senderId: string;
  senderEmail: string;
  campaignId: string;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
}

let indexInitialized = false;

export async function ensureEmailIndex(): Promise<void> {
  if (indexInitialized) return;
  try {
    const exists = await esClient.indices.exists({ index: EMAIL_INDEX_NAME });
    if (!exists) {
      await esClient.indices.create({
        index: EMAIL_INDEX_NAME,
        mappings: {
          properties: {
            id: { type: 'keyword' },
            userId: { type: 'keyword' },
            senderId: { type: 'keyword' },
            senderEmail: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            campaignId: { type: 'keyword' },
            recipient: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            subject: { type: 'text' },
            body: { type: 'text' },
            status: { type: 'keyword' },
            scheduledAt: { type: 'date' },
            sentAt: { type: 'date' },
            failedAt: { type: 'date' },
          },
        },
      });
      logger.info('Created Elasticsearch index', { index: EMAIL_INDEX_NAME });
    }
    indexInitialized = true;
  } catch (err) {
    logger.warn('Elasticsearch index initialization failed (ES may be offline)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function indexEmailDocument(doc: EmailSearchDocument): Promise<void> {
  await ensureEmailIndex();
  await esClient.index({
    index: EMAIL_INDEX_NAME,
    id: doc.id,
    document: doc,
    refresh: 'wait_for',
  });
}

export async function searchEmailsInEs(params: {
  userId: string;
  q?: string;
  status?: string;
  senderId?: string;
  page: number;
  limit: number;
}): Promise<{ ids: string[]; total: number }> {
  await ensureEmailIndex();

  const must: Record<string, unknown>[] = [];
  const filter: Record<string, unknown>[] = [{ term: { userId: params.userId } }];

  if (params.status) {
    filter.push({ term: { status: params.status } });
  }
  if (params.senderId) {
    filter.push({ term: { senderId: params.senderId } });
  }
  if (params.q && params.q.trim()) {
    must.push({
      multi_match: {
        query: params.q.trim(),
        fields: ['recipient^3', 'subject^2', 'body', 'senderEmail^2'],
        fuzziness: 'AUTO',
      },
    });
  }

  const from = (params.page - 1) * params.limit;
  const result = await esClient.search<EmailSearchDocument>({
    index: EMAIL_INDEX_NAME,
    from,
    size: params.limit,
    query: {
      bool: {
        must: must.length > 0 ? must : [{ match_all: {} }],
        filter,
      },
    },
    sort: [{ scheduledAt: { order: 'desc' } }],
  });

  const hits = result.hits.hits;
  const total =
    typeof result.hits.total === 'number'
      ? result.hits.total
      : result.hits.total?.value ?? hits.length;

  return {
    ids: hits.map((h) => h._id as string),
    total,
  };
}
