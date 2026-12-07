// A test support file (not a test): reads the messages of a Mailpit server through its API
// (`/api/v1/messages` and `/api/v1/message/<id>`).

export interface MailpitAddress {
  Name: string;
  Address: string;
}

export interface MailpitMessage {
  ID: string;
  From: MailpitAddress;
  To: MailpitAddress[];
  Subject: string;
  Text: string;
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (response.status !== 200) throw new Error(`Mailpit answered ${String(response.status)}`);
  return response.json();
}

// All messages of the server, each with its full text.
export async function mailpitMessages(apiUrl: string): Promise<MailpitMessage[]> {
  const list = (await getJson(`${apiUrl}/api/v1/messages`)) as { messages: { ID: string }[] };
  return Promise.all(
    list.messages.map(
      async (summary) =>
        (await getJson(`${apiUrl}/api/v1/message/${summary.ID}`)) as MailpitMessage,
    ),
  );
}
