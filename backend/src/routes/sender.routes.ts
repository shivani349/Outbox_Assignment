import { Router } from 'express';
import {
  createEtherealSender,
  createSender,
  deleteSender,
  listSenders,
} from '../controllers/sender.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.use(requireAuth);

router.get('/', listSenders);
router.post('/', createSender);
router.post('/ethereal', createEtherealSender);
router.delete('/:id', deleteSender);

export default router;
