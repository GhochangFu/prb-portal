// Health of the app for the load balancer and the container platform (design §17).
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json({ status: 'ok', app: 'console' });
}
