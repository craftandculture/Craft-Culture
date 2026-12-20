import { createTRPCRouter } from '@/lib/trpc/trpc';

import createAgentKey from './controllers/createAgentKey';
import getAgentKeys from './controllers/getAgentKeys';
import getAgentTeamReports from './controllers/getAgentTeamReports';
import revokeAgentKey from './controllers/revokeAgentKey';

const agentTeamRouter = createTRPCRouter({
  getReports: getAgentTeamReports,
  getKeys: getAgentKeys,
  createKey: createAgentKey,
  revokeKey: revokeAgentKey,
});

export default agentTeamRouter;
