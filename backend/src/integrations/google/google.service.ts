import axios from 'axios';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

export function buildGoogleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_CALLBACK_URL,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export interface GoogleUserProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export async function exchangeGoogleCodeForProfile(code: string): Promise<GoogleUserProfile> {
  const tokenRes = await axios.post(
    GOOGLE_TOKEN_URL,
    new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_CALLBACK_URL,
      grant_type: 'authorization_code',
    }).toString(),
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }
  );

  const accessToken = tokenRes.data.access_token as string;
  if (!accessToken) {
    throw new Error('Google OAuth did not return an access token');
  }

  const profileRes = await axios.get<GoogleUserProfile>(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!profileRes.data?.id || !profileRes.data?.email) {
    throw new Error('Failed to fetch Google user profile');
  }

  return profileRes.data;
}

export async function upsertGoogleUser(profile: GoogleUserProfile) {
  const normalizedEmail = profile.email.toLowerCase();
  const displayName = profile.name || normalizedEmail.split('@')[0];

  return prisma.user.upsert({
    where: { email: normalizedEmail },
    create: {
      googleId: profile.id,
      email: normalizedEmail,
      name: displayName,
      avatarUrl: profile.picture || null,
    },
    update: {
      googleId: profile.id,
      name: displayName,
      avatarUrl: profile.picture || null,
    },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
      role: true,
      createdAt: true,
    },
  });
}
