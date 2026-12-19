import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const isProduction = process.env.NODE_ENV === 'production'

/**
 * Next needs inline scripts and styles for hydration and for the Payload admin UI,
 * so `unsafe-inline` stays. Everything else is locked to the own origin; the video
 * embeds are the only third-party frames.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isProduction ? '' : ' ws:'}`,
  "media-src 'self' https:",
  "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com",
  "worker-src 'self' blob:",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  ...(isProduction
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
    : []),
]

const nextConfig: NextConfig = {
  output: 'standalone',
  experimental: {
    serverActions: {
      // /manage uploads go through server actions; the media policy allows 10 MiB
      // per file, so the action body limit has to leave room for the multipart
      // envelope and the remaining form fields.
      bodySizeLimit: '12mb',
    },
  },
  images: {
    unoptimized: true,
    localPatterns: [
      {
        pathname: '/api/media/file/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      // Native checkout starts locally, then a 303 navigates to the verified
      // provider. Browsers can apply form-action to that redirect as well.
      {
        source: '/kurse/:slug/anmeldung',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: contentSecurityPolicy.replace(
              "form-action 'self'",
              "form-action 'self' https://paypal.com https://www.paypal.com https://sandbox.paypal.com https://www.sandbox.paypal.com",
            ),
          },
        ],
      },
    ]
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
