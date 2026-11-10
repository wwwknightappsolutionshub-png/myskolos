export const SCHOOL_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const SCHOOL_LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function schoolLogoSrc(
  documentId: string | null,
  localPreview: string | null,
): string | null {
  if (localPreview) return localPreview;
  if (documentId) return `/api/v1/documents/${documentId}/download`;
  return null;
}

export function validateSchoolLogoFile(file: File): string | null {
  if (!SCHOOL_LOGO_TYPES.has(file.type)) {
    return 'Choose a PNG, JPEG, or WebP image.';
  }
  if (file.size > SCHOOL_LOGO_MAX_BYTES) {
    return 'Logo must be 2 MB or smaller.';
  }
  return null;
}
