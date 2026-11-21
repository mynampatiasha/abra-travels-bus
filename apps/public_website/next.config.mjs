/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // No remote images: the site does not use next/image, and allowing every https host turned the
  // image optimizer (/_next/image) into an open proxy for any address on the internet.
};

export default nextConfig;
