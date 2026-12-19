require('dotenv').config();
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
const File = require('../models/File');
const uploadService = require('../services/uploadService');

/**
 * Legacy Cloudinary Asset Migration Script (Dry-Run by Default)
 *
 * Inspects File documents with storageType: 'cloudinary' that still use legacy
 * public delivery (cloudinaryDeliveryType null or 'upload'), and converts them
 * to Cloudinary's 'authenticated' delivery type.
 *
 * Usage:
 *   node scripts/migrateCloudinaryAuth.js           # Dry run (read-only)
 *   node scripts/migrateCloudinaryAuth.js --apply   # Perform migration
 */
const run = async () => {
  const apply = process.argv.includes('--apply');

  if (!process.env.MONGO_URI) {
    console.error('Error: MONGO_URI is not set.');
    process.exit(1);
  }

  if (!uploadService.isCloudinaryConfigured()) {
    console.error('Error: Cloudinary credentials are not configured.');
    process.exit(1);
  }

  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  let exitCode = 0;

  try {
    await mongoose.connect(process.env.MONGO_URI);

    const legacyFiles = await File.find({
      storageType: 'cloudinary',
      $or: [
        { cloudinaryDeliveryType: null },
        { cloudinaryDeliveryType: 'upload' },
      ],
    }).select('_id originalName filePath publicId cloudinaryResourceType cloudinaryDeliveryType cloudinaryFormat');

    console.log(`Found ${legacyFiles.length} legacy public Cloudinary file record(s).`);

    if (!apply || legacyFiles.length === 0) {
      if (legacyFiles.length > 0) {
        console.log('Dry-run complete. Re-run with --apply to migrate these assets to type: authenticated.');
      }
      return;
    }

    let migrated = 0;
    for (const file of legacyFiles) {
      try {
        const resourceType = file.cloudinaryResourceType
          || (file.filePath?.includes('/raw/') ? 'raw' : file.filePath?.includes('/video/') ? 'video' : 'image');
        const publicId = file.publicId;
        if (!publicId) {
          console.warn(`Skipping file ${file._id}: missing publicId`);
          continue;
        }

        // Convert delivery type in Cloudinary from 'upload' to 'authenticated'
        const res = await cloudinary.uploader.explicit(publicId, {
          type: 'upload',
          to_type: 'authenticated',
          resource_type: resourceType,
          invalidate: true,
        });

        const unsignedUrl = cloudinary.url(res.public_id || publicId, {
          resource_type: res.resource_type || resourceType,
          type: 'authenticated',
          format: resourceType === 'raw' ? undefined : (res.format || undefined),
          version: res.version,
          secure: true,
          sign_url: false,
        });

        await File.updateOne(
          { _id: file._id },
          {
            $set: {
              filePath: unsignedUrl,
              cloudinaryResourceType: res.resource_type || resourceType,
              cloudinaryDeliveryType: 'authenticated',
              cloudinaryFormat: res.format || null,
            },
          }
        );
        migrated += 1;
      } catch (err) {
        console.error(`Failed to migrate file ${file._id}: ${err.message}`);
        exitCode = 1;
      }
    }

    console.log(`Migration finished. Successfully migrated ${migrated}/${legacyFiles.length} file(s).`);
  } catch (err) {
    console.error(`Migration aborted: ${err.message}`);
    exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    process.exit(exitCode);
  }
};

run();
