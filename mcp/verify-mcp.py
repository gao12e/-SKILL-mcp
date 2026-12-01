import asyncio
import json
import sys
import tomllib
from datetime import timedelta
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    server_name = sys.argv[1]
    config = tomllib.loads(Path(r"C:\Users\ASUS\.codex\config.toml").read_text(encoding="utf-8-sig"))
    server = config["mcp_servers"][server_name]
    params = StdioServerParameters(command=server["command"], args=server["args"])
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write, read_timeout_seconds=timedelta(seconds=45)) as session:
            initialized = await session.initialize()
            tool_list = await session.list_tools()
            names = [tool.name for tool in tool_list.tools]
            print(json.dumps({"server": server_name, "server_info": initialized.serverInfo.model_dump(), "tool_count": len(names), "tools": names}, ensure_ascii=True))
            if server_name == "blender":
                result = await session.call_tool("get_scene_info", {})
                if result.isError:
                    raise RuntimeError(str(result.content))
                print(json.dumps({"scene_read": True}, ensure_ascii=True))
                paths = await session.call_tool("execute_blender_code", {"code": "import bpy, json, os, tempfile; print(json.dumps({'config': bpy.utils.user_resource('CONFIG'), 'scripts': bpy.utils.user_resource('SCRIPTS'), 'temp': tempfile.gettempdir(), 'render': bpy.context.scene.render.filepath}, ensure_ascii=False))"})
                if paths.isError:
                    raise RuntimeError(str(paths.content))
                print(json.dumps({"blender_paths_read": True}, ensure_ascii=True))
            else:
                result = await session.call_tool("tools_search", {"query": "project_list", "detail": "schema"})
                if result.isError:
                    raise RuntimeError(str(result.content))
                for content in result.content:
                    if getattr(content, "type", None) == "text" and "\ufffd" in content.text:
                        raise RuntimeError("MCP tool text contains Unicode replacement characters")
                discovery = json.loads(result.content[0].text)
                discovered_names = [tool["name"] for tool in discovery["tools"]]
                print(json.dumps({"canvas_discovery": True, "matched_tools": discovered_names}, ensure_ascii=True))
                projects = await session.call_tool("tools_call", {"name": "project_list", "arguments": {"limit": 10}})
                if projects.isError:
                    raise RuntimeError(str(projects.content))
                project_data = json.loads(projects.content[0].text)
                print(json.dumps({"project_read": True, "project_count": project_data["returned"], "current_project_id": project_data["currentProjectId"]}, ensure_ascii=True))


asyncio.run(main())
