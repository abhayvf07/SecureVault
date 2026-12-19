require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

/**
 * Bootstrap Admin Script
 *
 * Promotes an existing active user to admin by email address:
 *   node scripts/createAdmin.js user@example.com
 */
const run = async () => {
  const emailArg = process.argv[2];
  if (!emailArg || !/^\S+@\S+\.\S+$/.test(emailArg.trim())) {
    console.error('Usage: node scripts/createAdmin.js <valid-email@example.com>');
    process.exit(1);
  }

  if (!process.env.MONGO_URI) {
    console.error('Error: MONGO_URI environment variable is not set.');
    process.exit(1);
  }

  let exitCode = 0;

  try {
    await mongoose.connect(process.env.MONGO_URI);

    const normalizedEmail = emailArg.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail }).select('_id email role status');

    if (!existing) {
      console.error(`No user found with email "${normalizedEmail}" — register normally first.`);
      exitCode = 1;
    } else if (existing.status !== 'active') {
      console.error(`User "${normalizedEmail}" has status "${existing.status}" and cannot be promoted while inactive.`);
      exitCode = 1;
    } else if (existing.role === 'admin') {
      console.log(`User ${existing.email} is already an admin.`);
    } else {
      existing.role = 'admin';
      await existing.save();
      console.log(`User ${existing.email} is now an admin (role: ${existing.role}).`);
    }
  } catch (err) {
    console.error('Error promoting admin:', err.message);
    exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    process.exit(exitCode);
  }
};

run();
