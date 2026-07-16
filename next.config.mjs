import { serverActionBodyLimitString } from "./lib/olx/import/uploadBodyLimit.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: {
      // Day 8 (D8-CX-001): raise the Server Action body limit above the OLX compressed
      // archive cap (+ bounded multipart overhead) so a valid archive up to
      // OLX_MAX_COMPRESSED_BYTES can actually reach the admin OLX import validator. The
      // default framework limit is 1 MB, far below the documented 100 MB cap. The
      // application still enforces OLX_MAX_COMPRESSED_BYTES in the validator, so an
      // over-cap upload is rejected safely — this only controls what crosses the wire.
      bodySizeLimit: serverActionBodyLimitString(),
    },
  },
};

export default nextConfig;
