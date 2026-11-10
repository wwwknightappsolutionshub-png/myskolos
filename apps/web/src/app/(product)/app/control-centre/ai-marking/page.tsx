import { loadControlCentre } from '../control-data';
import { DeferredAiClient } from '../deferred-ai-client';

export const dynamic = 'force-dynamic';

export default async function AiMarkingPage() {
  const loaded = await loadControlCentre();
  if (!loaded.ok) return loaded.node;
  return (
    <DeferredAiClient
      title="AI marking drafts"
      detail="Teachers cannot ask AI for a first draft of marks or feedback until the platform enables AI for this school. Existing mark entry is unchanged."
      data={loaded.data}
    />
  );
}
