import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import { unmarshall } from "@aws-sdk/util-dynamodb";
import { logger } from "@govuk-one-login/cri-logger";
import { signedFetch } from "./fetch-helper.js";

export interface AuditEventRecord {
  partitionKey: string;
  sortKey: string;
  expiryDate: number;
  event: Record<string, unknown>;
}

export type AuditEventPartition = { sessionId: string } | { componentId: string };

export interface AuditEventQuery<Event> {
  baseUrl: string;
  eventName: string;
  partition: AuditEventPartition;
  matches?: (event: Event) => boolean;
  timeoutMs?: number;
  pollIntervalMs?: number;
}

type RawDynamoDBItem = Record<string, AttributeValue>;

interface UnmarshalledAuditItem {
  partitionKey: string;
  sortKey: string;
  expiryDate: number | string;
  event: string | Record<string, unknown>;
}

export const wait = (seconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function requestTestHarnessEventsOnce(url: string) {
  logger.debug(`Calling ${url}`);

  const res = await signedFetch(url);

  if (!res.ok) {
    logger.warn(`APIGW response status: ${res.status}.`);
    return null;
  }

  const body = await res.json();

  if (!Array.isArray(body) || body.length === 0) {
    logger.debug(`Invalid / empty body: ${JSON.stringify(body)}.`);
    return null;
  }

  const rawItems = body as RawDynamoDBItem[];

  const unmarshalledItems: UnmarshalledAuditItem[] = rawItems.map((item) => unmarshall(item) as UnmarshalledAuditItem);

  const records: AuditEventRecord[] = unmarshalledItems.map((item): AuditEventRecord => {
    const expiryDateNumber = typeof item.expiryDate === "string" ? Number(item.expiryDate) : item.expiryDate;

    const eventObject: Record<string, unknown> =
      typeof item.event === "string" ? (JSON.parse(item.event) as Record<string, unknown>) : (item.event ?? {});

    return {
      partitionKey: item.partitionKey,
      sortKey: item.sortKey,
      expiryDate: expiryDateNumber,
      event: eventObject,
    };
  });

  return records;
}

/**
 * @deprecated Use {@link pollForAuditEvents}.
 */
export async function pollTestHarnessForEvents(
  baseUrl: string,
  eventName: string,
  sessionId: string,
  timeoutMs = 30000,
  pollIntervalSeconds = 0.25,
): Promise<AuditEventRecord[]> {
  const partitionKeyQuery = `SESSION#${sessionId}`;
  const sortKeyQuery = `TXMA#${eventName}`;

  const url =
    `${baseUrl}events?partitionKey=${encodeURIComponent(partitionKeyQuery)}` +
    `&sortKey=${encodeURIComponent(sortKeyQuery)}`;

  const res = await requestTestHarnessEventsOnce(url);
  if (res !== null) {
    return res;
  }

  const stopTime = Date.now() + timeoutMs;

  while (Date.now() < stopTime) {
    await wait(pollIntervalSeconds);

    const records = await requestTestHarnessEventsOnce(url);
    if (records !== null) {
      return records;
    }
  }

  throw new Error(`Timed out waiting for events for sessionId=${sessionId}, eventName=${eventName}`);
}

const toPartitionKey = (partition: AuditEventPartition): string =>
  "sessionId" in partition ? `SESSION#${partition.sessionId}` : `COMPONENT#${partition.componentId}`;

async function requestAuditEvents<Event>(url: URL): Promise<Event[]> {
  logger.debug(`Calling ${url.toString()}`);

  const res = await signedFetch(url);

  if (res.status >= 400 && res.status < 500) {
    throw new Error(`Test harness responded with ${res.status}: ${await res.text()}`);
  }
  if (!res.ok) {
    logger.warn(`APIGW response status: ${res.status}.`);
    return [];
  }

  const items = (await res.json()) as RawDynamoDBItem[];
  return items.map((item) => {
    const { event } = unmarshall(item) as UnmarshalledAuditItem;
    return (typeof event === "string" ? JSON.parse(event) : event) as Event;
  });
}

/**
 * polls the test harness until at least one event matches and then returns all matches
 *
 * events without session data use the same `COMPONENT#` partition over multiple test runs,
 * use `matches` to pick out the events (e.g. on an `extensions` field)
 */
export async function pollForAuditEvents<Event = Record<string, unknown>>({
  baseUrl,
  eventName,
  partition,
  matches = () => true,
  timeoutMs = 30000,
  pollIntervalMs = 250,
}: AuditEventQuery<Event>): Promise<Event[]> {
  const partitionKey = toPartitionKey(partition);
  const url = new URL("events", baseUrl);
  url.searchParams.set("partitionKey", partitionKey);
  url.searchParams.set("sortKey", `TXMA#${eventName}#`);

  const stopTime = Date.now() + timeoutMs;

  while (true) {
    const events = (await requestAuditEvents<Event>(url)).filter(matches);
    if (events.length > 0) {
      return events;
    }
    if (Date.now() >= stopTime) {
      throw new Error(`Timed out waiting for events for partitionKey=${partitionKey}, eventName=${eventName}`);
    }
    await wait(pollIntervalMs / 1000);
  }
}
