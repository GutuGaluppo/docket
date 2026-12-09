import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The CV workspace is closed in production, and this is the layer that closes
 * it before anything renders. The flag is read when the module loads, so each
 * case loads the middleware afresh under the environment it is testing.
 */
async function load(nodeEnv: string) {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  return (await import("./middleware")).middleware;
}

const request = (path: string, cookie?: string) =>
  new NextRequest(`https://docket.test${path}`, {
    headers: cookie ? { cookie } : {},
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the CV workspace in production", () => {
  it("answers 404 for every /cv path, signed in or not", async () => {
    const middleware = await load("production");
    const signedIn = "__Secure-authjs.session-token=abc";

    for (const path of ["/cv", "/cv/analyze", "/cv/import", "/cv/anything/else"]) {
      expect((await middleware(request(path, signedIn))).status).toBe(404);
      expect((await middleware(request(path))).status).toBe(404);
    }
  });

  it("does not leak a redirect to sign-in for a hidden path", async () => {
    const middleware = await load("production");
    const response = await middleware(request("/cv"));
    expect(response.headers.get("location")).toBeNull();
  });

  it("still guards the rest of the app", async () => {
    const middleware = await load("production");
    const response = await middleware(request("/docket"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/sign-in");
  });

  it("lets a signed-in visitor through to the rest of the app", async () => {
    const middleware = await load("production");
    const response = await middleware(request("/docket", "authjs.session-token=abc"));
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("the CV workspace while developing", () => {
  it("is reachable, behind the same sign-in as everything else", async () => {
    const middleware = await load("development");
    const signedOut = await middleware(request("/cv"));
    expect(signedOut.status).toBe(307);
    expect(signedOut.headers.get("location")).toContain("/sign-in");

    const signedIn = await middleware(request("/cv", "authjs.session-token=abc"));
    expect(signedIn.status).toBe(200);
  });
});

describe("the flag itself", () => {
  it("is off in production and on elsewhere", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    expect((await import("@/lib/features")).CV_ANALYSIS_ENABLED).toBe(false);

    vi.resetModules();
    vi.stubEnv("NODE_ENV", "development");
    expect((await import("@/lib/features")).CV_ANALYSIS_ENABLED).toBe(true);
  });
});
