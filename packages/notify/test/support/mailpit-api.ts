// A test support file (not a test): reads the messages of a Mailpit server through its API
// (`/api/v1/messages`, `/api/v1/message/<id>` and `/api/v1/message/<id>/raw`).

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

async function get(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (response.status !== 200) throw new Error(`Mailpit answered ${String(response.status)}`);
  return response;
}

async function getJson(url: string): Promise<unknown> {
  return (await get(url)).json();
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

// The raw source of 1 message: all headers and the body.
export async function mailpitRaw(apiUrl: string, id: string): Promise<string> {
  return (await get(`${apiUrl}/api/v1/message/${id}/raw`)).text();
}
