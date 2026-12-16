import { describe, expect, it, vi } from "vitest";
import { startHeadlessCoreStub } from "../src";
import * as fetchHelper from "../src/fetch-helper";

describe("startHeadlessCoreStub()", () => {
  const signedFetchMock = vi.spyOn(fetchHelper, "signedFetch");

  it("posts the overrides to /start and returns the request", async () => {
    signedFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ client_id: "ipv-core-stub-aws-headless", request: "encrypted.jwt" }),
    } as Response);

    const response = await startHeadlessCoreStub("https://test-harness.test/", {
      client_id: "ipv-core-stub-aws-headless",
      shared_claims: { name: [] },
    });

    expect(signedFetchMock).toHaveBeenCalledWith(new URL("https://test-harness.test/start"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: "ipv-core-stub-aws-headless", shared_claims: { name: [] } }),
    });
    expect(response).toEqual({ client_id: "ipv-core-stub-aws-headless", request: "encrypted.jwt" });
  });

  it("sends an empty body when there are no overrides", async () => {
    signedFetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ client_id: "ipv-core-stub-aws-headless", request: "encrypted.jwt" }),
    } as Response);

    await startHeadlessCoreStub("https://test-harness.test/");

    expect(signedFetchMock).toHaveBeenCalledWith(
      new URL("https://test-harness.test/start"),
      expect.objectContaining({ body: "{}" }),
    );
  });

  it("throws when the stub responds with an error", async () => {
    signedFetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => "Body is not valid JSON",
    } as Response);

    await expect(startHeadlessCoreStub("https://test-harness.test/")).rejects.toThrow(
      "Headless core stub responded with 400: Body is not valid JSON",
    );
  });
});
