/** Tool registry and the executor that turns failures into legacy tool errors. */
import type { McpToolName } from "@shared/api/mcp"
import { HttpError } from "../../core/http"
import type { ToolContext } from "../context"
import {
  errorOutput,
  ToolError,
  type ToolArgs,
  type ToolOutput,
} from "../result"
import { pullTool, pushTool } from "./agents"
import {
  copyTool,
  deleteTool,
  listTool,
  mkdirTool,
  moveTool,
  searchTool,
  statTool,
} from "./files"
import {
  shareCreateTool,
  shareListTool,
  shareRevokeTool,
  trashEmptyTool,
  trashListTool,
  trashRestoreTool,
} from "./sharing"
import {
  imageDeleteTool,
  imageListTool,
  imageUploadTool,
  publishSiteTool,
  sitesConfigTool,
  sitesDeleteTool,
  sitesListTool,
} from "./sites"
import { downloadTool, uploadTool, zipTool } from "./transfer"

type ToolHandler = (ctx: ToolContext, args: ToolArgs) => Promise<ToolOutput>

const HANDLERS: Record<McpToolName, ToolHandler> = {
  list: listTool,
  upload: uploadTool,
  download: downloadTool,
  zip: zipTool,
  mkdir: mkdirTool,
  delete: deleteTool,
  search: searchTool,
  move: moveTool,
  copy: copyTool,
  stat: statTool,
  share_create: shareCreateTool,
  share_list: shareListTool,
  share_revoke: shareRevokeTool,
  trash_list: trashListTool,
  trash_restore: trashRestoreTool,
  trash_empty: trashEmptyTool,
  sites_list: sitesListTool,
  sites_config: sitesConfigTool,
  sites_delete: sitesDeleteTool,
  pull: pullTool,
  push: pushTool,
  publish_site: publishSiteTool,
  image_upload: imageUploadTool,
  image_list: imageListTool,
  image_delete: imageDeleteTool,
}

function isToolName(name: string): name is McpToolName {
  return Object.prototype.hasOwnProperty.call(HANDLERS, name)
}

/**
 * Run one tool. Validation and service errors (HttpError) become `isError` results carrying the
 * legacy message, exactly what the wrapped Open API call used to answer; anything unexpected is
 * logged and reported the same way instead of failing the JSON-RPC request.
 */
export async function runTool(
  ctx: ToolContext,
  name: string,
  args: ToolArgs
): Promise<ToolOutput> {
  if (!isToolName(name)) return errorOutput(`Unknown tool: ${name}`)
  try {
    return await HANDLERS[name](ctx, args)
  } catch (error) {
    if (error instanceof ToolError || error instanceof HttpError)
      return errorOutput(error.message)
    console.log(
      JSON.stringify({
        level: "error",
        msg: "mcp tool failed",
        tool: name,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
    )
    return errorOutput(
      error instanceof Error && error.message
        ? error.message
        : "Internal Server Error"
    )
  }
}
