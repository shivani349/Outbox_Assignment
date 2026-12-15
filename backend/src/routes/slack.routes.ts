import { Router } from 'express';
import {
  connectDemoSlack,
  connectSlack,
  connectSlackWithToken,
  disconnectSlack,
  getSlackStatus,
  handleSlackCallback,
  updateSlackChannel,
} from '../controllers/slack.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.get('/connect', requireAuth, connectSlack);
router.post('/connect-demo', requireAuth, connectDemoSlack);
router.post('/connect-token', requireAuth, connectSlackWithToken);
router.get('/callback', handleSlackCallback);
router.get('/status', requireAuth, getSlackStatus);
router.post('/channel', requireAuth, updateSlackChannel);
router.post('/disconnect', requireAuth, disconnectSlack);

export default router;
