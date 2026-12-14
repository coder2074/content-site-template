// next.config.mjs

const isServerRendered = process.env.NEXT_PUBLIC_SERVER_RENDERED === 'true'

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(isServerRendered ? {} : { output: 'export' }),
  trailingSlash: true,
  transpilePackages: ['react-leaflet'],
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.amazonaws.com',
      },
      {
        protocol: 'https',
        hostname: 'm.media-amazon.com',
      },
    ],
  },
  // Static builds have no login: the sign-in form becomes an empty stub
  ...(!isServerRendered && {
    turbopack: {
      resolveAlias: {
        '@/components/SignInForm': './components/SignInFormStatic.tsx',
      },
    },
  }),
}

export default nextConfig
