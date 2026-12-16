import { signedFetch } from "./fetch-helper.js";

export interface HeadlessCoreStubOverrides {
  client_id?: string;
  iss?: string;
  sub?: string;
  aud?: string;
  iat?: number;
  exp?: number;
  nbf?: number;
  response_type?: string;
  redirect_uri?: string;
  state?: string;
  govuk_signin_journey_id?: string;
  shared_claims?: Record<string, unknown>;
  evidence_requested?: Record<string, unknown>;
  context?: string;
}

export interface HeadlessCoreStubStartResponse {
  client_id: string;
  request: string;
}

export async function startHeadlessCoreStub(
  baseUrl: string,
  overrides: HeadlessCoreStubOverrides = {},
): Promise<HeadlessCoreStubStartResponse> {
  const res = await signedFetch(new URL("start", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(overrides),
  });

  if (!res.ok) {
    throw new Error(`Headless core stub responded with ${res.status}: ${await res.text()}`);
  }

  return (await res.json()) as HeadlessCoreStubStartResponse;
}
