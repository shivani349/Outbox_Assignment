import { Router } from 'express';
import {
  getEmailById,
  getEmailStats,
  getScheduledEmails,
  getSentEmails,
  scheduleEmails,
  searchEmails,
} from '../controllers/email.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);

router.post('/schedule', scheduleEmails);
router.get('/scheduled', getScheduledEmails);
router.get('/sent', getSentEmails);
router.get('/search', searchEmails);
router.get('/stats', getEmailStats);
router.get('/:id', getEmailById);

export default router;
