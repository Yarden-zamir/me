import { defineApps } from "kitshn";

// kitshn (https://kit.yarden-zamir.com), two apps of this repo:
// - app: the built Obsidian site on www.yarden-zamir.com, public through its Room on the map. The build job of
//   deploy-cloudflare.yml builds it on ubuntu-22.04 (Python 3.8, zola); kitshn deploys that artifact, so the recipe
//   names no build.
// - cv: the CV PDF on cv.yarden-zamir.com, public through its Room on the map. Its folder needs no build; _redirects
//   sends / to the PDF.
export default defineApps({
  app: {
    "cf-app": { assets: { folder: "public" }, hostname: "www.yarden-zamir.com" },
    previews: { hostname: "me-pr-{pr}.yarden-zamir.com" },
  },
  cv: {
    "cf-app": { assets: { folder: ".cloudflare/cv/public" }, hostname: "cv.yarden-zamir.com" },
    previews: { hostname: "me-cv-pr-{pr}.yarden-zamir.com" },
  },
});
