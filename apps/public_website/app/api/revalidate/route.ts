import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { timingSafeEqual } from 'node:crypto';

/** Header-only secret, compared in constant time. No secret configured means the route is off. */
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    const expectedSecret = process.env.REVALIDATE_SECRET;
    if (!expectedSecret) {
      return NextResponse.json({ message: 'Revalidation is not configured' }, { status: 503 });
    }
    if (!secretMatches(request.headers.get('x-revalidate-secret'), expectedSecret)) {
      return NextResponse.json({ message: 'Invalid revalidation secret' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));

    if (body.path) {
      revalidatePath(body.path);
    }
    if (body.tag) {
      // Next 16 needs a profile; { expire: 0 } keeps the Next 14 behaviour (expire now, next request refetches).
      revalidateTag(body.tag, { expire: 0 });
    }
    if (!body.path && !body.tag) {
      revalidatePath('/', 'layout');
    }

    return NextResponse.json({ revalidated: true, now: Date.now() });
  } catch {
    return NextResponse.json({ message: 'Error revalidating' }, { status: 500 });
  }
}
