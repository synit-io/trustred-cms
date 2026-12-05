import { NextResponse, type NextRequest } from 'next/server'

/**
 * The GraphQL playground renders a full IDE against the GraphQL endpoint. It is a
 * development tool and must not be reachable on a production deployment.
 */
export function proxy(request: NextRequest) {
  if (
    process.env.NODE_ENV === 'production' &&
    request.nextUrl.pathname.startsWith('/api/graphql-playground')
  ) {
    return new NextResponse('Not Found', { status: 404 })
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/api/graphql-playground', '/api/graphql-playground/:path*'],
}
