import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@hazelnotch/sdk', '@hazelnotch/engine'],
  serverExternalPackages: [],
};

export default nextConfig;
