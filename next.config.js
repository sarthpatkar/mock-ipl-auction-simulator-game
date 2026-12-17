/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{
      source: '/catalog/:file*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]
    }]
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co'
      }
    ]
  }
}

module.exports = nextConfig
