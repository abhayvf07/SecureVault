import {
  FileText,
  Image,
  FileSpreadsheet,
  File,
  FileArchive,
  FileCode,
  Presentation,
  Film,
  Music,
} from 'lucide-react';

export const getFileTypeMeta = (mimeType) => {
  if (!mimeType) {
    return {
      Icon: File,
      label: 'File',
      iconClass: 'text-ink-secondary',
      containerClass: 'bg-surface-secondary border border-border',
    };
  }

  if (mimeType.startsWith('image/')) {
    return {
      Icon: Image,
      label: 'Image',
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      containerClass: 'bg-emerald-500/12 border border-emerald-500/20',
    };
  }
  if (mimeType === 'application/pdf') {
    return {
      Icon: FileText,
      label: 'PDF',
      iconClass: 'text-red-600 dark:text-red-400',
      containerClass: 'bg-red-500/12 border border-red-500/20',
    };
  }
  if (mimeType.includes('word') || mimeType.includes('document')) {
    return {
      Icon: FileText,
      label: 'Document',
      iconClass: 'text-blue-600 dark:text-blue-400',
      containerClass: 'bg-blue-500/12 border border-blue-500/20',
    };
  }
  if (mimeType.includes('sheet') || mimeType.includes('excel') || mimeType === 'text/csv') {
    return {
      Icon: FileSpreadsheet,
      label: mimeType === 'text/csv' ? 'CSV' : 'Spreadsheet',
      iconClass: 'text-green-600 dark:text-green-400',
      containerClass: 'bg-green-500/12 border border-green-500/20',
    };
  }
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) {
    return {
      Icon: Presentation,
      label: 'Presentation',
      iconClass: 'text-orange-600 dark:text-orange-400',
      containerClass: 'bg-orange-500/12 border border-orange-500/20',
    };
  }
  if (mimeType.includes('zip') || mimeType.includes('rar') || mimeType.includes('archive')) {
    return {
      Icon: FileArchive,
      label: 'Archive',
      iconClass: 'text-amber-600 dark:text-amber-400',
      containerClass: 'bg-amber-500/12 border border-amber-500/20',
    };
  }
  if (mimeType === 'text/plain') {
    return {
      Icon: FileText,
      label: 'Text',
      iconClass: 'text-primary-600 dark:text-primary-400',
      containerClass: 'bg-accent-soft border border-accent-border',
    };
  }
  if (mimeType.includes('json') || mimeType.includes('javascript') || mimeType.includes('xml')) {
    return {
      Icon: FileCode,
      label: 'Code',
      iconClass: 'text-cyan-600 dark:text-cyan-400',
      containerClass: 'bg-cyan-500/12 border border-cyan-500/20',
    };
  }
  if (mimeType.startsWith('video/')) {
    return {
      Icon: Film,
      label: 'Video',
      iconClass: 'text-purple-600 dark:text-purple-400',
      containerClass: 'bg-purple-500/12 border border-purple-500/20',
    };
  }
  if (mimeType.startsWith('audio/')) {
    return {
      Icon: Music,
      label: 'Audio',
      iconClass: 'text-pink-600 dark:text-pink-400',
      containerClass: 'bg-pink-500/12 border border-pink-500/20',
    };
  }

  return {
    Icon: File,
    label: 'File',
    iconClass: 'text-ink-secondary',
    containerClass: 'bg-surface-secondary border border-border',
  };
};
