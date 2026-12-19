const express = require('express');
const router = express.Router();
const { protect, requireAdmin } = require('../middleware/auth');
const { validate, validateObjectIdParam, updateStatusSchema, updateRoleSchema } = require('../middleware/validate');
const {
  getAllUsers,
  updateUserStatus,
  updateUserRole,
  getAdminStats,
} = require('../controllers/adminController');

router.use(protect, requireAdmin);

router.get('/stats', getAdminStats);
router.get('/users', getAllUsers);
router.patch('/users/:id/status', validateObjectIdParam('id'), validate(updateStatusSchema), updateUserStatus);
router.patch('/users/:id/role', validateObjectIdParam('id'), validate(updateRoleSchema), updateUserRole);

module.exports = router;
