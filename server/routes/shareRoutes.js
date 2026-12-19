const express = require('express');
const router = express.Router();
const {
  createShareLink,
  getFileShareLinks,
  revokeShareLink,
  getSharedFileInfo,
  accessSharedFile,
} = require('../controllers/shareController');
const { protect } = require('../middleware/auth');
const {
  validate,
  validateObjectIdParam,
  shareSchema,
  shareAccessSchema,
} = require('../middleware/validate');

router.get('/file/:fileId', protect, validateObjectIdParam('fileId'), getFileShareLinks);
router.post('/:fileId', protect, validateObjectIdParam('fileId'), validate(shareSchema), createShareLink);
router.patch('/:linkId/revoke', protect, validateObjectIdParam('linkId'), revokeShareLink);
router.delete('/:linkId', protect, validateObjectIdParam('linkId'), revokeShareLink);
router.get('/:token/info', getSharedFileInfo);
router.post('/:token/download', validate(shareAccessSchema), accessSharedFile);

module.exports = router;
