import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pg', 'web-push'],
  poweredByHeader: false,
};

export default nextConfig;
