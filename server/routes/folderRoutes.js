const express = require('express');
const router = express.Router();
const { createFolder, getFolders, deleteFolder } = require('../controllers/folderController');
const { protect } = require('../middleware/auth');
const { validate, validateObjectIdParam, folderSchema } = require('../middleware/validate');

router.post('/', protect, validate(folderSchema), createFolder);
router.get('/', protect, getFolders);
router.delete('/:id', protect, validateObjectIdParam('id'), deleteFolder);

module.exports = router;
