import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

const bundle = await build({
  entryPoints: ["apps/colabb/src/route-error.tsx"],
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  packages: "external",
  jsx: "automatic",
  loader: { ".css": "empty" },
});
const exported = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url),
  exported,
  exported.exports,
);
const { routeErrorCopy, RouteErrorBoundary } = exported.exports;

test("failed release chunks get recovery copy across browsers without exposing asset URLs", () => {
  for (const message of [
    "Failed to fetch dynamically imported module: https://example.test/assets/job-inbox-oldhash.js",
    "error loading dynamically imported module",
    "Importing a module script failed.",
    "Loading chunk 123 failed. (https://example.test/assets/123.js)",
    "Unable to preload CSS for /assets/oldhash.css",
  ]) {
    const copy = routeErrorCopy(new Error(message));
    assert.equal(copy.title, "This page needs a refresh.");
    assert.match(copy.description, /may have been updated/);
    assert.doesNotMatch(JSON.stringify(copy), /oldhash|example\.test|123\.js/);
  }
});

test("unrelated route errors stay neutral and do not reveal internal details", () => {
  for (const error of [
    new Error("Internal token=private-stack-data"),
    { status: 500, data: "private-stack-data" },
    undefined,
  ]) {
    const copy = routeErrorCopy(error);
    assert.equal(copy.title, "This page couldn’t open.");
    assert.doesNotMatch(JSON.stringify(copy), /private|stack|updated/);
  }
});

test("the real router renders a branded recovery page with deliberate Refresh and Back actions", async () => {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        loader() {
          throw new Error(
            "Failed to fetch dynamically imported module: /assets/private-old.js",
          );
        },
        element: React.createElement("p", null, "Unexpected successful page"),
        errorElement: React.createElement(RouteErrorBoundary),
      },
    ],
    { initialEntries: ["/inbox"] },
  );
  try {
    if (!router.state.initialized)
      await new Promise((resolve) => {
        const unsubscribe = router.subscribe((state) => {
          if (state.initialized) {
            unsubscribe();
            resolve();
          }
        });
      });
    const html = renderToStaticMarkup(
      React.createElement(RouterProvider, { router }),
    );
    assert.match(html, /This page needs a refresh\./);
    assert.match(html, /aria-label="Colabb"/);
    assert.match(html, />Refresh page<|Refresh page<\/button>/);
    assert.match(html, />Back<|Back<\/button>/);
    assert.match(html, /Refreshing may discard changes you haven’t saved\./);
    assert.doesNotMatch(
      html,
      /Unexpected Application Error|private-old|Developer|stack/,
    );
    // Rendering the fallback must not navigate or retry a failed route by itself.
    assert.equal(router.state.location.pathname, "/inbox");
  } finally {
    router.dispose();
  }
});
