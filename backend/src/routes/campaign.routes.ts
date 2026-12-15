import { Router } from 'express';
import { listCampaigns } from '../controllers/email.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);
router.get('/', listCampaigns);

export default router;
