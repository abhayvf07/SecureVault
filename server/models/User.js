const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

/**
 * User Model
 * Handles user registration data and password security.
 * Passwords are automatically hashed before saving using bcrypt.
 */
const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: [50, "Name cannot exceed 50 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Please enter a valid email"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [8, "Password must be at least 8 characters"],
      select: false, // Don't include password in queries by default
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    status: {
      type: String,
      enum: ["active", "suspended", "disabled"],
      default: "active",
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    storageUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    storageVersion: {
      type: Number,
      default: 0,
    },
    storageInitialized: {
      type: Boolean,
      default: false,
    },
    storageReservations: {
      type: [
        {
          _id: false,
          id: { type: String, required: true },
          bytes: { type: Number, required: true, min: 0 },
          expiresAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    committedOps: {
      type: [
        {
          _id: false,
          id: { type: String, required: true },
          committedAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    pendingStorageReleases: {
      type: [
        {
          _id: false,
          fileId: { type: String, required: true },
          bytes: { type: Number, required: true, min: 0 },
          createdAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true, // Adds createdAt and updatedAt automatically
  },
);

userSchema.index({ createdAt: -1 });
userSchema.index({ role: 1, status: 1 });

/**
 * Pre-save hook: Hash password before saving to database.
 * Only runs if password field has been modified (avoids re-hashing on updates).
 */
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

/**
 * Instance method: Compare entered password with stored hash.
 * @param {string} enteredPassword - Plain text password to verify
 * @returns {boolean} True if passwords match
 */
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model("User", userSchema);
