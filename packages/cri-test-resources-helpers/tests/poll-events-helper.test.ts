import { marshall } from "@aws-sdk/util-dynamodb";
import { describe, expect, it, vi } from "vitest";
import * as fetchHelper from "../src/fetch-helper";
import { pollForAuditEvents, pollTestHarnessForEvents, wait } from "../src/poll-events-helper";

describe("wait()", () => {
  it("waits for the correct period", async () => {
    const start = performance.now();
    await wait(0.1);
    const waitTime = performance.now() - start;

    expect(waitTime).toBeGreaterThan(95);
    expect(waitTime).toBeLessThan(125);
  });
});

describe("pollTestHarnessForEvents()", () => {
  const mockEvent = { partitionKey: "go", sortKey: "yes", expiryDate: 9, event: {} };

  const mockResponse = {
    ok: true,
    json: async () => [marshall(mockEvent)],
  } as Response;

  const nullResponse = {
    ok: true,
    json: async () => null,
  } as Response;

  const mockEmptyResponse = {
    ok: true,
    json: async () => [],
  } as Response;

  const mockStringResponse = {
    ok: true,
    json: async () => [marshall({ ...mockEvent, expiryDate: "10", event: `{"hello": true}` })],
  } as Response;

  const notOkResponse = {
    ok: false,
  } as Response;

  const signedFetchMock = vi.spyOn(fetchHelper, "signedFetch").mockResolvedValue(mockResponse);

  it("works correctly", async () => {
    signedFetchMock
      .mockResolvedValueOnce(mockEmptyResponse)
      .mockResolvedValueOnce(nullResponse)
      .mockResolvedValueOnce(notOkResponse);

    const events = await pollTestHarnessForEvents("https://test-harness.test/", "event_name", "session-id", 30000, 0);

    expect(signedFetchMock).toHaveBeenCalledWith(
      `https://test-harness.test/events?partitionKey=SESSION%23session-id&sortKey=TXMA%23event_name`,
    );
    expect(signedFetchMock).toHaveBeenCalledTimes(4);

    expect(events).toEqual([mockEvent]);
  });

  it("handles strings in events", async () => {
    signedFetchMock.mockResolvedValueOnce(mockStringResponse);

    const events = await pollTestHarnessForEvents("https://test-harness.test/", "event_name", "session-id", 30000, 0);

    expect(events).toEqual([{ ...mockEvent, expiryDate: 10, event: { hello: true } }]);
  });

  it("bubbles errors up to the caller", async () => {
    signedFetchMock.mockRejectedValueOnce("broken!");

    await expect(
      async () => await pollTestHarnessForEvents("https://test-harness.test/", "event_name", "session-id", 30000, 0),
    ).rejects.toThrow("broken!");
  });

  it("throws an error if it fails to retrieve events in the given time", async () => {
    signedFetchMock.mockResolvedValue(notOkResponse);

    await expect(
      async () => await pollTestHarnessForEvents("https://test-harness.test/", "event_name", "session-id", 10, 0.1),
    ).rejects.toThrow(
      expect.toSatisfy(
        ({ message }) =>
          message.includes("Timed out") && message.includes("event_name") && message.includes("session-id"),
      ),
    );
  });
});

describe("pollForAuditEvents()", () => {
  const ourEvent = { event_name: "OB_WEBHOOK_RECEIVED", extensions: { consentId: "our-consent" } };
  const otherEvent = { event_name: "OB_WEBHOOK_RECEIVED", extensions: { consentId: "another-consent" } };

  const itemsResponse = (...events: Record<string, unknown>[]) =>
    ({
      ok: true,
      status: 200,
      json: async () =>
        events.map((event) => marshall({ partitionKey: "pk", sortKey: "sk", event: JSON.stringify(event) })),
    }) as Response;

  const errorResponse = (status: number) =>
    ({
      ok: false,
      status,
      text: async () => "crumbs",
    }) as Response;

  const isOurEvent = (event: typeof ourEvent) => event.extensions.consentId === "our-consent";

  const signedFetchMock = vi.spyOn(fetchHelper, "signedFetch");

  it("queries the component partition", async () => {
    signedFetchMock.mockResolvedValueOnce(itemsResponse(ourEvent));

    await pollForAuditEvents({
      baseUrl: "https://test-harness.test/",
      eventName: "OB_WEBHOOK_RECEIVED",
      partition: { componentId: "review-ob.dev.account.gov.uk" },
      pollIntervalMs: 0,
    });

    expect(signedFetchMock).toHaveBeenLastCalledWith(
      new URL(
        "https://test-harness.test/events?partitionKey=COMPONENT%23review-ob.dev.account.gov.uk&sortKey=TXMA%23OB_WEBHOOK_RECEIVED%23",
      ),
    );
  });

  it("queries the session partition", async () => {
    signedFetchMock.mockResolvedValueOnce(
      itemsResponse({ event_name: "OB_VC_ISSUED", user: { session_id: "session-id" } }),
    );

    await pollForAuditEvents({
      baseUrl: "https://test-harness.test/",
      eventName: "OB_VC_ISSUED",
      partition: { sessionId: "session-id" },
      pollIntervalMs: 0,
    });

    expect(signedFetchMock).toHaveBeenLastCalledWith(
      new URL("https://test-harness.test/events?partitionKey=SESSION%23session-id&sortKey=TXMA%23OB_VC_ISSUED%23"),
    );
  });

  it("polls until a matching event arrives and returns only matching events", async () => {
    signedFetchMock
      .mockResolvedValueOnce(itemsResponse())
      .mockResolvedValueOnce(itemsResponse(otherEvent))
      .mockResolvedValueOnce(errorResponse(500))
      .mockResolvedValueOnce(itemsResponse(otherEvent, ourEvent));

    const events = await pollForAuditEvents({
      baseUrl: "https://test-harness.test/",
      eventName: "OB_WEBHOOK_RECEIVED",
      partition: { componentId: "review-ob.dev.account.gov.uk" },
      matches: isOurEvent,
      timeoutMs: 30000,
      pollIntervalMs: 0,
    });

    expect(events).toEqual([ourEvent]);
  });

  it("fails fast on a client error", async () => {
    signedFetchMock.mockResolvedValueOnce(errorResponse(403));

    await expect(
      pollForAuditEvents({
        baseUrl: "https://test-harness.test/",
        eventName: "OB_WEBHOOK_RECEIVED",
        partition: { componentId: "review-ob.dev.account.gov.uk" },
        timeoutMs: 30000,
        pollIntervalMs: 0,
      }),
    ).rejects.toThrow("Test harness responded with 403: crumbs");
  });

  it("throws an error if no matching event arrives in the given time", async () => {
    signedFetchMock.mockResolvedValue(itemsResponse(otherEvent));

    await expect(
      pollForAuditEvents({
        baseUrl: "https://test-harness.test/",
        eventName: "OB_WEBHOOK_RECEIVED",
        partition: { componentId: "review-ob.dev.account.gov.uk" },
        matches: isOurEvent,
        timeoutMs: 10,
        pollIntervalMs: 5,
      }),
    ).rejects.toThrow(
      "Timed out waiting for events for partitionKey=COMPONENT#review-ob.dev.account.gov.uk, eventName=OB_WEBHOOK_RECEIVED",
    );
  });
});
