import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';

/**
 * Enables Next draftMode for Payload Live Preview / draft preview.
 * Admin Preview + Live Preview iframe use this entry (local Phase 1:
 * previewSecret must match PAYLOAD_SECRET; Approach A will tighten).
 */
export async function GET(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const path = searchParams.get('path');
  const collection = searchParams.get('collection');
  const slug = searchParams.get('slug');
  const previewSecret = searchParams.get('previewSecret');

  if (!process.env.PAYLOAD_SECRET || previewSecret !== process.env.PAYLOAD_SECRET) {
    return new Response('Invalid preview secret', { status: 403 });
  }

  if (!path || !collection || !slug) {
    return new Response('Missing path, collection, or slug', { status: 400 });
  }

  if (!path.startsWith('/') || path.startsWith('//')) {
    return new Response('Invalid path', { status: 400 });
  }

  const draft = await draftMode();
  draft.enable();
  redirect(path);
}
