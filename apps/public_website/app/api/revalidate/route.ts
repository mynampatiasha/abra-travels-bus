import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';

export async function POST(request: NextRequest) {
  try {
    const secret =
      request.headers.get('x-revalidate-secret') ||
      request.nextUrl.searchParams.get('secret');

    const expectedSecret = process.env.REVALIDATE_SECRET || 'abra_dev_revalidate_secret';

    const body = await request.json().catch(() => ({}));
    const providedSecret = secret || body.secret;

    if (providedSecret !== expectedSecret) {
      return NextResponse.json({ message: 'Invalid revalidation secret' }, { status: 401 });
    }

    if (body.path) {
      revalidatePath(body.path);
    }
    if (body.tag) {
      revalidateTag(body.tag);
    }
    if (!body.path && !body.tag) {
      revalidatePath('/', 'layout');
    }

    return NextResponse.json({ revalidated: true, now: Date.now() });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ message: 'Error revalidating', error: msg }, { status: 500 });
  }
}
