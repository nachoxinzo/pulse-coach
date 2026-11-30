import { NextResponse } from 'next/server';
import { getCurrentUser, PRIVATE_NO_STORE_HEADERS } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }
  return NextResponse.json({ authenticated: true, user }, { headers: PRIVATE_NO_STORE_HEADERS });
}
