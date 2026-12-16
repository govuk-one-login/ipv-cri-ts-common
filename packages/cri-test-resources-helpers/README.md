# `@govuk-one-login/cri-test-resources-helpers`

A resources package used to provide helper functions for the integration tests against the `test-resources` stack.

Further information, changelog and source code can be found in the
[GitHub repository](https://github.com/govuk-one-login/ipv-cri-ts-common/blob/main/packages/cri-test-resources-helpers).

## Usage

The following functions are exported:

| Function                     | Purpose                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pollForAuditEvents()`       | Polls the test harness `/events` endpoint for audit events matching your query.                                |
| `startHeadlessCoreStub()`    | Calls the headless core stub `/start` endpoint to get the `client_id` and `request` JAR for a `/session` call. |
| `signedFetch()`              | `fetch` signed with SigV4 for `execute-api`, for calling other test harness endpoints.                         |
| `pollTestHarnessForEvents()` | **Deprecated**, use `pollForAuditEvents()`. Only supports session events and doesn't filter results.           |

### Polling for audit events

Events are stored in one of two partitions, depending on whether they have a `user.session_id`:

```ts
// events with session data
const events = await pollForAuditEvents({
  baseUrl,
  eventName: `${prefix}_START`,
  partition: { sessionId },
});

// events without a session
const events = await pollForAuditEvents<MyCoolEvent>({
  baseUrl,
  eventName: `${prefix}_GOOD_TIMES`,
  partition: { componentId: "review-cri.dev.account.gov.uk" },
  matches: (event) => event.extensions.uniqueId === uniqueId,
});
```

## Module syntax

This module is currently built to both CJS and ESM standards, so should work universally. However, we expect be moving
to ESM-only in the near future.
