/**
 * Playground — `/playground` (the route lazy-loads ./PlaygroundPage). Public surface: the MCP
 * client helpers, for anything else that wants to talk to `/mcp` from the browser.
 */
export {
  buildCurl,
  connectMcp,
  mcpEndpointUrl,
  runTool,
  type McpAuth,
} from "./mcp-client"
