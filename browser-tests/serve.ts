/* ==================================================
 * Builds the app and serves it for the browser tests
 *
 * The production build, because that is what ships: the
 * worker, the lazy chunks and the content security policy
 * only exist there. Built into a folder of its own, so a
 * test run never replaces a dist/ about to be deployed.
 * ================================================== */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { build, preview } from "vite";

declare module "vitest" {
  export interface ProvidedContext {
    appUrl: string;
  }
}

/** The policy the CDK stack and the live distribution both send */
function contentSecurityPolicy(): string {
  const stack = readFileSync("infra/lib/static-site-stack.ts", "utf-8");
  const list = /CONTENT_SECURITY_POLICY = \[([^\]]+)\]/.exec(stack)?.[1] ?? "";
  const directives = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (directives.length === 0) throw new Error("no policy found in the stack");
  return directives.join("; ");
}

export default async function setup(project: TestProject) {
  const outDir = mkdtempSync(join(tmpdir(), "fi-browser-tests-"));
  await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
  const server = await preview({
    logLevel: "error",
    build: { outDir },
    preview: {
      host: "localhost",
      port: 0,
      headers: { "Content-Security-Policy": contentSecurityPolicy() },
    },
  });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("the preview server has no address");
  project.provide("appUrl", url);
  return async () => {
    await server.close();
    rmSync(outDir, { recursive: true, force: true });
  };
}
