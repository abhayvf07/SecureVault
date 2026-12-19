const { z } = require('zod');
const mongoose = require('mongoose');

const isValidObjectId = (val) => mongoose.Types.ObjectId.isValid(val) && String(new mongoose.Types.ObjectId(val)) === val;

const utf8ByteLength = (str) => Buffer.byteLength(str, 'utf8');

/**
 * Zod Validation Middleware Factory
 * Assigns parsed/sanitized data back to req.body to strip unexpected fields
 * and enforce trimmed values (prevents mass assignment).
 */
const validate = (schema) => (req, res, next) => {
  try {
    req.body = schema.parse(req.body ?? {});
    next();
  } catch (error) {
    if (error instanceof z.ZodError) {
      const errors = error.errors.map((err) => ({
        field: err.path.join('.'),
        message: err.message,
      }));

      return res.status(400).json({
        success: false,
        message: errors[0]?.message || 'Validation failed',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }
    next(error);
  }
};

/**
 * Validate route ObjectId parameters (e.g., :id, :fileId, :linkId).
 */
const validateObjectIdParam = (...paramNames) => (req, res, next) => {
  for (const paramName of paramNames) {
    const value = req.params[paramName];
    if (!value || !isValidObjectId(value)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ${paramName} identifier`,
        code: 'INVALID_ID',
      });
    }
  }
  next();
};

const strongPasswordSchema = z
  .string({ required_error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password cannot exceed 72 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/, 'Password must contain at least one special character')
  .refine((val) => utf8ByteLength(val) <= 72, 'Password cannot exceed 72 bytes (bcrypt limit)');

const registerSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(50, 'Name cannot exceed 50 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .max(254, 'Email cannot exceed 254 characters')
    .email('Please enter a valid email address'),
  password: strongPasswordSchema,
});

const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .max(254, 'Email cannot exceed 254 characters')
    .email('Please enter a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required')
    .max(128, 'Password is too long'),
});

const folderSchema = z.object({
  name: z
    .string({ required_error: 'Folder name is required' })
    .trim()
    .min(1, 'Folder name cannot be empty')
    .max(100, 'Folder name cannot exceed 100 characters')
    .refine((val) => !/[/\\\x00]/.test(val), 'Folder name contains invalid characters'),
});

const renameSchema = z.object({
  newName: z
    .string({ required_error: 'New name is required' })
    .trim()
    .min(1, 'Name cannot be empty')
    .max(255, 'Name cannot exceed 255 characters')
    .refine((val) => !/[/\\\x00-\x1f\x7f]/.test(val), 'File name contains invalid characters'),
});

const shareSchema = z.object({
  expiryHours: z
    .number({ invalid_type_error: 'Expiry must be a number' })
    .positive('Expiry must be positive')
    .max(8760, 'Expiry cannot exceed 8760 hours (1 year)')
    .optional(),
  password: z
    .string({ invalid_type_error: 'Share password must be a string' })
    .min(4, 'Share password must be at least 4 characters')
    .max(72, 'Share password cannot exceed 72 characters')
    .refine((val) => utf8ByteLength(val) <= 72, 'Share password cannot exceed 72 bytes')
    .optional(),
  downloadLimit: z
    .number({ invalid_type_error: 'Download limit must be a number' })
    .int('Download limit must be a whole number')
    .positive('Download limit must be positive')
    .max(10000, 'Download limit cannot exceed 10000')
    .optional(),
});

const shareAccessSchema = z.object({
  password: z
    .string({ invalid_type_error: 'Password must be a string' })
    .max(128, 'Password is too long')
    .nullable()
    .optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['active', 'suspended', 'disabled']),
});

const updateRoleSchema = z.object({
  role: z.enum(['user', 'admin']),
});

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Current password is required' })
    .min(1, 'Current password is required')
    .max(128, 'Current password is too long'),
  newPassword: strongPasswordSchema,
});

const nullableObjectIdSchema = z
  .string()
  .refine(isValidObjectId, 'Invalid folder identifier')
  .nullable()
  .optional();

const moveSchema = z.object({
  folderId: nullableObjectIdSchema,
});

const copySchema = z.object({
  folderId: nullableObjectIdSchema,
});

module.exports = {
  validate,
  validateObjectIdParam,
  isValidObjectId,
  registerSchema,
  loginSchema,
  folderSchema,
  renameSchema,
  shareSchema,
  shareAccessSchema,
  updateStatusSchema,
  updateRoleSchema,
  changePasswordSchema,
  moveSchema,
  copySchema,
};
