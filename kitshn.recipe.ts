import { defineApps, site } from "kitshn";

// Two apps of this repo:
// - app: the built Obsidian site on www.<zone>, public through its Room on the map. The build job of
//   deploy-cloudflare.yml builds it on ubuntu-22.04 (Python 3.8, zola); kitshn deploys that artifact, so the recipe
//   names no build.
// - cv: the CV PDF on cv.<zone>, public through its Room on the map. Its folder needs no build; index.html redirects /
//   to the PDF.
export default defineApps({
  app: site({ output: "public", hostname: "www", previews: true }),
  cv: site({ output: ".cloudflare/cv/public", hostname: "cv", previews: true }),
});
