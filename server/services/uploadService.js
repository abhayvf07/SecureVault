const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/errorHandler');
const { getConfig } = require('../config/env');

const getUploadsDir = () => {
  return path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', 'uploads'));
};

const isCloudinaryConfigured = () => {
  return !!(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
};

let cloudinary = null;
const getCloudinary = () => {
  if (!cloudinary) {
    try {
      const cloudinaryModule = require('cloudinary').v2;
      cloudinaryModule.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
      });
      cloudinary = cloudinaryModule;
    } catch {
      logger.error('Cloudinary package not installed');
      throw new AppError('Cloud storage dependency is unavailable', 500, 'CLOUDINARY_UNAVAILABLE');
    }
  }
  return cloudinary;
};

const inferCloudinaryMetadataFromUrl = (filePath) => {
  if (!filePath) {
    return { publicId: null, resourceType: 'image', deliveryType: 'upload' };
  }

  try {
    const parsedUrl = new URL(filePath);
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    const deliveryTypes = ['upload', 'private', 'authenticated'];
    const deliveryIdx = segments.findIndex((seg) => deliveryTypes.includes(seg));

    if (deliveryIdx === -1) {
      const fileName = segments.pop();
      return {
        publicId: fileName ? fileName.replace(path.extname(fileName), '') : null,
        resourceType: 'image',
        deliveryType: 'upload',
      };
    }

    const resourceTypeCandidate = segments[deliveryIdx - 1];
    const resourceType = ['image', 'raw', 'video'].includes(resourceTypeCandidate)
      ? resourceTypeCandidate
      : 'image';
    const deliveryType = segments[deliveryIdx];

    const versionCandidate = segments[deliveryIdx + 1];
    const publicPath = segments.slice(
      versionCandidate && /^v\d+$/.test(versionCandidate) ? deliveryIdx + 2 : deliveryIdx + 1
    );

    const joined = publicPath.join('/');
    const publicId =
      resourceType === 'raw'
        ? joined
        : joined.replace(path.extname(joined), '');

    return {
      publicId: publicId || null,
      resourceType,
      deliveryType,
    };
  } catch {
    return { publicId: null, resourceType: 'image', deliveryType: 'upload' };
  }
};

const getRelativePath = (absolutePath) => {
  return path.join('uploads', path.basename(absolutePath));
};

const resolveLocalFilePath = (relativeOrStoredPath) => {
  if (!relativeOrStoredPath || typeof relativeOrStoredPath !== 'string') {
    throw new AppError('Invalid file path', 403, 'INVALID_FILE_PATH');
  }
  const uploadsDir = getUploadsDir();
  const normalized = relativeOrStoredPath.replace(/^uploads[/\\]/, '');
  const resolvedPath = path.resolve(uploadsDir, normalized);
  if (!resolvedPath.startsWith(uploadsDir + path.sep)) {
    throw new AppError('Invalid file path', 403, 'INVALID_FILE_PATH');
  }
  return resolvedPath;
};

const removeTempFile = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      logger.warn(`Failed to remove temporary file ${path.basename(filePath)}: ${err.message}`);
    }
  }
};

/**
 * Generate a short-lived signed download URL for private/authenticated Cloudinary files,
 * or return the legacy URL for older public records. Never expose this URL to clients.
 */
const getCloudinaryDownloadUrl = (file, expiresInSeconds = 60) => {
  const cloud = getCloudinary();
  const inferred = inferCloudinaryMetadataFromUrl(file.filePath);
  const publicId = file.publicId || inferred.publicId;
  const resourceType = file.cloudinaryResourceType || inferred.resourceType;
  const deliveryType = file.cloudinaryDeliveryType || inferred.deliveryType;

  if (!publicId || deliveryType === 'upload') {
    return file.filePath;
  }

  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const format = resourceType === 'raw' ? '' : file.cloudinaryFormat || '';

  return cloud.utils.private_download_url(publicId, format, {
    resource_type: resourceType,
    type: deliveryType,
    expires_at: expiresAt,
  });
};

/**
 * Delete a file from local disk or Cloudinary.
 * Throws on real storage failures so database records are not orphaned.
 * Idempotent when the target object is already missing.
 */
const deleteFile = async (
  fileOrPath,
  storageTypeArg = 'local',
  publicIdArg = null,
  resourceTypeArg = null,
  deliveryTypeArg = null
) => {
  const isObjectInput = fileOrPath && typeof fileOrPath === 'object';
  const filePath = isObjectInput ? fileOrPath.filePath : fileOrPath;
  const storageType = isObjectInput ? fileOrPath.storageType || 'local' : storageTypeArg;
  const publicId = isObjectInput ? fileOrPath.publicId : publicIdArg;
  const resourceType = isObjectInput ? fileOrPath.cloudinaryResourceType : resourceTypeArg;
  const deliveryType = isObjectInput ? fileOrPath.cloudinaryDeliveryType : deliveryTypeArg;

  if (storageType === 'cloudinary') {
    if (!isCloudinaryConfigured()) {
      throw new AppError(
        'Cannot delete cloud file because Cloudinary is not configured',
        503,
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }

    const cloud = getCloudinary();
    const inferred = inferCloudinaryMetadataFromUrl(filePath);
    const targetPublicId = publicId || inferred.publicId;
    if (!targetPublicId) {
      throw new AppError('Missing cloud storage identifier for file deletion', 500, 'MISSING_PUBLIC_ID');
    }

    const destroyOptions = {
      resource_type: resourceType || inferred.resourceType || 'image',
      type: deliveryType || inferred.deliveryType || 'upload',
      invalidate: true,
    };

    const result = await cloud.uploader.destroy(targetPublicId, destroyOptions);
    if (result?.result !== 'ok' && result?.result !== 'not found') {
      throw new AppError('Failed to delete file from cloud storage', 502, 'CLOUD_DELETE_FAILED');
    }

    logger.info(`Deleted from Cloudinary (${result.result}): ${targetPublicId}`);
    return;
  }

  const resolvedPath = resolveLocalFilePath(filePath);
  try {
    await fs.promises.unlink(resolvedPath);
    logger.info(`Deleted local file: ${path.basename(resolvedPath)}`);
  } catch (err) {
    if (err.code === 'ENOENT') {
      logger.warn(`Local file already missing during delete: ${path.basename(resolvedPath)}`);
      return;
    }
    throw new AppError('Failed to delete file from local storage', 500, 'LOCAL_DELETE_FAILED');
  }
};

/**
 * Upload a local temp file to Cloudinary using authenticated delivery
 * (blocks direct unauthenticated CDN access), or retain on local disk when
 * Cloudinary is not configured.
 */
const buildUnsignedAuthenticatedUrl = (cloud, result, fallbackResourceType = 'image', fallbackFormat = null) => {
  const resourceType = result.resource_type || fallbackResourceType;
  const deliveryType = result.type || 'authenticated';
  const format = resourceType === 'raw' ? undefined : (result.format || fallbackFormat || undefined);

  return cloud.url(result.public_id, {
    resource_type: resourceType,
    type: deliveryType,
    format,
    version: result.version,
    secure: true,
    sign_url: false,
  });
};

const uploadToCloud = async (localPath, folder = 'securevault') => {
  if (!isCloudinaryConfigured()) {
    return {
      url: getRelativePath(localPath),
      publicId: null,
      storageType: 'local',
      cloudinaryResourceType: null,
      cloudinaryDeliveryType: null,
      cloudinaryFormat: null,
    };
  }

  const config = getConfig();
  try {
    const cloud = getCloudinary();
    const result = await cloud.uploader.upload(localPath, {
      folder,
      resource_type: 'auto',
      type: 'authenticated',
    });

    await removeTempFile(localPath);
    logger.info(`Uploaded to Cloudinary (authenticated): ${result.public_id}`);

    return {
      url: buildUnsignedAuthenticatedUrl(cloud, result),
      publicId: result.public_id,
      storageType: 'cloudinary',
      cloudinaryResourceType: result.resource_type || 'image',
      cloudinaryDeliveryType: result.type || 'authenticated',
      cloudinaryFormat: result.format || null,
    };
  } catch (err) {
    if (config.allowLocalFallback) {
      logger.warn(`Cloudinary upload failed, explicit local fallback enabled: ${err.message}`);
      return {
        url: getRelativePath(localPath),
        publicId: null,
        storageType: 'local',
        cloudinaryResourceType: null,
        cloudinaryDeliveryType: null,
        cloudinaryFormat: null,
      };
    }

    await removeTempFile(localPath);
    logger.error(`Cloudinary upload failed: ${err.message}`);
    throw new AppError('Failed to upload file to cloud storage', 502, 'CLOUD_UPLOAD_FAILED');
  }
};

/**
 * Duplicate a stored file (local or Cloudinary) into a new independent asset.
 */
const copyStoredFile = async (sourceFile, newFileName, folder = 'securevault') => {
  if (sourceFile.storageType === 'cloudinary') {
    if (!isCloudinaryConfigured()) {
      throw new AppError(
        'Cannot copy cloud file because Cloudinary is not configured',
        503,
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }

    const cloud = getCloudinary();
    const sourceDownloadUrl = getCloudinaryDownloadUrl(sourceFile, 120);
    if (!sourceDownloadUrl) {
      throw new AppError('Source cloud file URL is unavailable', 404, 'SOURCE_FILE_MISSING');
    }

    try {
      const result = await cloud.uploader.upload(sourceDownloadUrl, {
        folder,
        resource_type: sourceFile.cloudinaryResourceType || 'auto',
        type: 'authenticated',
      });

      return {
        url: buildUnsignedAuthenticatedUrl(
          cloud,
          result,
          sourceFile.cloudinaryResourceType || 'image',
          sourceFile.cloudinaryFormat || null
        ),
        publicId: result.public_id,
        storageType: 'cloudinary',
        cloudinaryResourceType: result.resource_type || sourceFile.cloudinaryResourceType || 'image',
        cloudinaryDeliveryType: result.type || 'authenticated',
        cloudinaryFormat: result.format || sourceFile.cloudinaryFormat || null,
      };
    } catch (err) {
      logger.error(`Cloudinary copy failed: ${err.message}`);
      throw new AppError('Failed to copy file in cloud storage', 502, 'CLOUD_COPY_FAILED');
    }
  }

  const uploadsDir = getUploadsDir();
  const sourcePath = resolveLocalFilePath(sourceFile.filePath);
  const destPath = path.join(uploadsDir, newFileName);

  try {
    await fs.promises.access(sourcePath, fs.constants.R_OK);
  } catch {
    throw new AppError('Source file not found on disk', 404, 'SOURCE_FILE_MISSING');
  }

  await fs.promises.copyFile(sourcePath, destPath);
  return {
    url: path.join('uploads', newFileName),
    publicId: null,
    storageType: 'local',
    cloudinaryResourceType: null,
    cloudinaryDeliveryType: null,
    cloudinaryFormat: null,
  };
};

const getStorageType = () => {
  return isCloudinaryConfigured() ? 'cloudinary' : 'local';
};

module.exports = {
  getUploadsDir,
  deleteFile,
  uploadToCloud,
  copyStoredFile,
  getCloudinaryDownloadUrl,
  resolveLocalFilePath,
  removeTempFile,
  getStorageType,
  isCloudinaryConfigured,
};
