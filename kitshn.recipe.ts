import { cfApp, defineApps } from "kitshn";

// Two apps of this repo:
// - app: the built Obsidian site on www.<zone>, public through its Room on the map. The build job of
//   deploy-cloudflare.yml builds it on ubuntu-22.04 (Python 3.8, zola); kitshn deploys that artifact, so the recipe
//   names no build.
// - cv: the CV PDF on cv.<zone>, public through its Room on the map. Its folder needs no build; _redirects sends /
//   to the PDF.
export default defineApps({
  app: cfApp({ assets: "public", hostname: "www", previews: true }),
  cv: cfApp({ assets: ".cloudflare/cv/public", hostname: "cv", previews: true }),
});
