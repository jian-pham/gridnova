// gridnova/modules/ai: AI columns, smart paste, the query assistant and agent tools.
import type { GridModule } from '../core/modules';
import { AiColumnService } from '../services/AiColumnService';
import { SmartPasteService } from '../services/SmartPasteService';
import { AgentTools } from '../services/AgentTools';
import { QueryService } from '../services/QueryService';

/**
 * AI columns (`ColumnDef.ai`), smart paste, `ask`, `setQuery` / `getQuery` and agent tools.
 * Needed with `gridnova/lite` only.
 */
export const aiModule: GridModule<'ai'> = {
  name: 'ai',
  parts: {
    create: (core) => ({
      ai: new AiColumnService(core),
      smartPaste: new SmartPasteService(core),
      agentTools: new AgentTools(core),
      query: new QueryService(core),
    }),
  },
};

export { agentToolsAs } from '../services/AgentTools';
