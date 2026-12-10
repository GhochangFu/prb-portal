// The target of the 403 rewrite of proxy.ts (a page outside the functions of the role). Next.js
// 16.4 does not keep the status of a rewrite, so the page calls forbidden(): status 403 and
// app/forbidden.tsx. A browser cannot open this path: proxy.ts sends /view/* to the 404 page.
import { forbidden } from 'next/navigation';

export default function NoAccessPage(): never {
  forbidden();
}
