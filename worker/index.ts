import {directEndpoint} from "../integrations/hermes/direct-request-mcp/site";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { bridgeEndpoint } from "../lib/integration-endpoint";
import { bridgeHealthEndpoint } from "../lib/bridge-health";
import { authEndpoint } from '../lib/local-auth';
import { filesEndpoint } from '../lib/budget-files';

import {selectedRequestOperator} from '../lib/selected-request-operator';
import {selectedRequestEndpoint, selectedRequestPath} from '../lib/selected-request-endpoint';

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const path=new URL(request.url).pathname;
    if(path==="/operador" || path.startsWith("/operador/") || path.startsWith("/mcp/"))return directEndpoint(request,env);
    if(['/operacional/confirmar-solicitacao','/operacional/confirmar-solicitacao/','/api/operacional/confirmar-solicitacao'].includes(path))return selectedRequestOperator(request,env);
    if (path===selectedRequestPath || path.startsWith(selectedRequestPath+'/')) return selectedRequestEndpoint(request,env);
    if (/^\/api\/files(?:\/|$)/.test(new URL(request.url).pathname)) return filesEndpoint(request, env);
    if (new URL(request.url).pathname.startsWith('/api/auth/')) return authEndpoint(request, env);
    if (new URL(request.url).pathname === '/api/integrations/bridge') return bridgeEndpoint(request, env);
    if (new URL(request.url).pathname === '/api/integrations/bridge/health') return bridgeHealthEndpoint(request, env);
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
