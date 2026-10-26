import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Donor Mate",
    short_name: "Donor Mate",
    description: "Connect with willing blood donors and care communities across India.",
    start_url: "/",
    display: "standalone",
    background_color: "#fffefa",
    theme_color: "#b93c43",
    lang: "en-IN",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
