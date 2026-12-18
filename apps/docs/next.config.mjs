import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The hosted image (apps/docs/Dockerfile) runs the standalone server
  ...(process.env.NEXT_OUTPUT === 'standalone' && { output: 'standalone' }),
};

export default withMDX(config);
