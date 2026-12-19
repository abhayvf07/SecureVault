const express = require('express');
const router = express.Router();
const { register, login, refreshAccessToken, logout, getMe, changePassword } = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { verifyCookieOrigin } = require('../middleware/csrf');
const { validate, registerSchema, loginSchema, changePasswordSchema } = require('../middleware/validate');

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.post('/refresh', verifyCookieOrigin, refreshAccessToken);
router.post('/logout', verifyCookieOrigin, logout);
router.get('/me', protect, getMe);
router.put('/change-password', protect, validate(changePasswordSchema), changePassword);

module.exports = router;
