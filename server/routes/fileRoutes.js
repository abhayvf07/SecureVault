const express = require('express');
const router = express.Router();
const {
  uploadFile,
  getFiles,
  deleteFile,
  renameFile,
  downloadFile,
  moveFile,
  copyFile,
} = require('../controllers/fileController');
const { protect } = require('../middleware/auth');
const uploadMiddleware = require('../middleware/upload');
const {
  validate,
  validateObjectIdParam,
  renameSchema,
  moveSchema,
  copySchema,
} = require('../middleware/validate');

router.post('/upload', protect, uploadMiddleware, uploadFile);
router.get('/', protect, getFiles);
router.delete('/:id', protect, validateObjectIdParam('id'), deleteFile);
router.put('/:id/rename', protect, validateObjectIdParam('id'), validate(renameSchema), renameFile);
router.get('/download/:id', protect, validateObjectIdParam('id'), downloadFile);
router.put('/:id/move', protect, validateObjectIdParam('id'), validate(moveSchema), moveFile);
router.post('/:id/copy', protect, validateObjectIdParam('id'), validate(copySchema), copyFile);

module.exports = router;
