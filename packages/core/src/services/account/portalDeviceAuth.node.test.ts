import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AVATAR_CLIENT_ID,
  PORTAL_ORIGIN,
  signInWithPortalDeviceCode,
} from "./portalDeviceAuth";

afterEach(() => vi.unstubAllGlobals());

describe("Portal device sign-in", () => {
  it("uses the registered Avatar client and exchanges its token for the OIDC profile", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/device/code")) {
          return new Response(
            JSON.stringify({
              device_code: "private-device-code",
              user_code: "ABCD1234",
              verification_uri: `${PORTAL_ORIGIN}/device`,
              verification_uri_complete: `${PORTAL_ORIGIN}/device?user_code=ABCD1234`,
              expires_in: 60,
              interval: 1,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.endsWith("/device/token")) {
          return new Response(
            JSON.stringify({
              access_token: "short-lived-access-token",
              expires_in: 900,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            sub: "portal-subject",
            name: "Avatar User",
            email: "avatar@example.com",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const progress: unknown[] = [];
    const signIn = signInWithPortalDeviceCode(
      new AbortController().signal,
      (item) => progress.push(item),
    );
    const session = await signIn;

    expect(AVATAR_CLIENT_ID).toBe("companion-unity-avatar");
    expect(JSON.parse(String(requests[0].init?.body))).toMatchObject({
      client_id: AVATAR_CLIENT_ID,
      scope: "openid profile email",
    });
    expect(JSON.parse(String(requests[1].init?.body))).toMatchObject({
      client_id: AVATAR_CLIENT_ID,
      device_code: "private-device-code",
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    expect(requests[2].init?.headers).toMatchObject({
      Authorization: "Bearer short-lived-access-token",
    });
    expect(session.profile).toMatchObject({
      subject: "portal-subject",
      name: "Avatar User",
      email: "avatar@example.com",
    });
    expect(session.accessToken).toBe("short-lived-access-token");
    expect(progress).toHaveLength(1);
  });
});

describe("a connection that drops while the person approves", () => {
  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const pending = () => json({ error: "authorization_pending" }, 400);
  const token = () => json({ access_token: "access", expires_in: 900 });
  const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
  const badGateway = () =>
    new Response("<html>502 Bad Gateway</html>", { status: 502 });
  type Answer = () => Response | Promise<Response>;

  /** A Portal that gives these answers in turn: to the polls, and to the request for the profile. */
  function portal(polls: Answer[], profiles: Answer[] = []) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/device/code"))
        return json({
          device_code: "private-device-code",
          user_code: "ABCD1234",
          verification_uri: `${PORTAL_ORIGIN}/device`,
          verification_uri_complete: `${PORTAL_ORIGIN}/device?user_code=ABCD1234`,
          expires_in: 300,
          interval: 5,
        });
      const poll = url.endsWith("/device/token");
      asked.push(poll ? "poll" : "profile");
      const answer = (poll ? polls : profiles).shift();
      return answer ? answer() : json({ sub: "portal-subject" });
    });
    return asked;
  }
  const signIn = (signal = new AbortController().signal) => {
    const lines: string[] = [];
    const session = signInWithPortalDeviceCode(signal, ({ status }) =>
      lines.push(status),
    );
    // Looked at later. Until then a refusal has no handler.
    session.catch(() => {});
    return { session, lines };
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks again after no answer and after an error page, and takes the approval", async () => {
    const asked = portal([pending, noAnswer, badGateway, pending, token]);
    const { session, lines } = signIn();
    await vi.advanceTimersByTimeAsync(120_000);
    await expect(session).resolves.toMatchObject({ accessToken: "access" });
    expect(asked).toEqual(["poll", "poll", "poll", "poll", "poll", "profile"]);
    // It says so while there is no answer, and no longer than that.
    expect(lines).toEqual([
      "Waiting for approval in the Portal.",
      "No answer from the Portal. Trying again.",
      "Waiting for approval in the Portal.",
    ]);
  });

  it("waits longer each time there is no answer", async () => {
    const asked = portal([noAnswer, noAnswer, noAnswer, noAnswer, token]);
    signIn();
    // At 5 s, then 5, 10 and 20 s after that.
    await vi.advanceTimersByTimeAsync(39_000);
    expect(asked).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(asked).toHaveLength(4);
  });

  it("asks at once when the person comes back to the app", async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    vi.stubGlobal("document", page);
    portal([noAnswer, noAnswer, noAnswer, token]);
    const { session } = signIn();
    // The third request went out at 20 s, and the next would at 40 s.
    await vi.advanceTimersByTimeAsync(21_000);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    await expect(session).resolves.toMatchObject({ accessToken: "access" });
  });

  it("asks again soon when the connection is not back as fast as the person", async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    vi.stubGlobal("document", page);
    const asked = portal([noAnswer, noAnswer, noAnswer, noAnswer, token]);
    const { session } = signIn();
    await vi.advanceTimersByTimeAsync(21_000);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(asked).toHaveLength(6);
    await expect(session).resolves.toMatchObject({ accessToken: "access" });
  });

  it("takes an approval that comes just before the code expires", async () => {
    // Without an answer it asks at 5, 10, 20, 40 and 70 s, every 30 s after that, and at 300 s, when the code expires.
    const asked = portal([...Array.from({ length: 12 }, () => noAnswer), token]);
    const { session } = signIn();
    await vi.advanceTimersByTimeAsync(299_000);
    expect(asked).toHaveLength(12);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(session).resolves.toMatchObject({ accessToken: "access" });
  });

  it("asks for the profile again, because the code works only once", async () => {
    const asked = portal([token], [noAnswer, badGateway]);
    const { session } = signIn();
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(session).resolves.toMatchObject({
      profile: { subject: "portal-subject" },
    });
    expect(asked).toEqual(["poll", "profile", "profile", "profile"]);
  });

  it("gives up when the code has expired, and at once when the sign-in is refused or cancelled", async () => {
    portal(Array.from({ length: 100 }, () => noAnswer));
    const lost = signIn();
    await vi.advanceTimersByTimeAsync(400_000);
    await expect(lost.session).rejects.toThrow("The Portal did not answer");

    const asked = portal([() => json({ error: "access_denied" }, 400)]);
    const denied = signIn();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(denied.session).rejects.toThrow("Sign-in was denied");
    expect(asked).toHaveLength(1);

    portal([noAnswer]);
    const cancel = new AbortController();
    const stopped = signIn(cancel.signal);
    await vi.advanceTimersByTimeAsync(6_000);
    cancel.abort();
    await expect(stopped.session).rejects.toThrow("Sign-in cancelled.");
  });
});
