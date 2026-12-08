// The home page of the console. The console shell (app/layout.tsx) gives the `main` element.
import { PageHeader } from '@prb/ui';

export default function HomePage() {
  return (
    <PageHeader
      title="WBPRB Admin Console"
      lead="Admin console of the West Bengal Police Recruitment Board."
    />
  );
}
