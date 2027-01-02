import { AgentSupportCard } from '@/components/supporter/agent-support-card';
import { useUserRoles } from '@/contexts/auth';

import { AgentConnectionsSection } from './agent-connections-section';
import { AthletesAiAccessSection } from './athletes-ai-access-section';
import { McpServerSection } from './mcp-server-section';

/** AI agents (MCP): where they connect, and which ones have access */
export function AgentsTab() {
  const isCoach = useUserRoles()?.includes('COACH');
  return (
    <div className="space-y-8">
      <McpServerSection />
      <AgentConnectionsSection />
      {isCoach ? <AthletesAiAccessSection /> : null}
      <AgentSupportCard />
    </div>
  );
}
