import { withBotId } from "botid/next/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/api/projects/\\[projectId\\]/course-catalogue": [
      "./lib/course-catalogue/data/*",
    ],
    "/api/widget-chat*": ["./lib/course-catalogue/data/*"],
    "/api/matter-documents/\\[documentId\\]/processing": [
      "./lib/matter-documents/processing/worker-runtime/parser-worker.mjs",
      "./lib/matter-documents/processing/worker-runtime/**/*",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    ],
  },
  images: {
    remotePatterns: [
      {
        hostname: "avatar.vercel.sh",
      },
      {
        protocol: "https",
        //https://nextjs.org/docs/messages/next-image-unconfigured-host
        hostname: "*.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default withBotId(nextConfig);
