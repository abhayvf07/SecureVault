import { getFileTypeMeta } from '../utils/fileTypeMeta';

/**
 * FileIcon
 * Renders a theme-aware category icon (optionally wrapped in a tinted container).
 */
const FileIcon = ({ mimeType, size = 20, withContainer = false, containerClassName = '', className = '' }) => {
  const { Icon, iconClass, containerClass } = getFileTypeMeta(mimeType);

  if (withContainer) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl shrink-0 ${containerClass} ${iconClass} ${containerClassName} ${className}`}
        aria-hidden="true"
      >
        <Icon size={size} />
      </div>
    );
  }

  return (
    <div className={`${iconClass} ${className}`} aria-hidden="true">
      <Icon size={size} />
    </div>
  );
};

export default FileIcon;
