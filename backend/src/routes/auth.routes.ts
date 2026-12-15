import { Router } from 'express';
import {
  getAuthProviders,
  getCurrentUser,
  handleGoogleCallback,
  initiateGoogleAuth,
  loginDemoUser,
  loginUser,
  logout,
  registerUser,
} from '../controllers/auth.controller';
import { requireAuth } from '../middleware/auth.middleware';
import { authRateLimiter } from '../middleware/rateLimit.middleware';

const router = Router();

router.get('/providers', getAuthProviders);
router.post('/register', authRateLimiter, registerUser);
router.post('/login', authRateLimiter, loginUser);
router.post('/demo', authRateLimiter, loginDemoUser);
router.get('/google', authRateLimiter, initiateGoogleAuth);
router.get('/google/callback', authRateLimiter, handleGoogleCallback);
router.get('/me', requireAuth, getCurrentUser);
router.post('/logout', logout);

export default router;
