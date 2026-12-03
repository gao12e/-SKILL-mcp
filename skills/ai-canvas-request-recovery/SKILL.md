---
name: ai-canvas-request-recovery
description: Use when calling AI Canvas MCP for media generation or canvas writes, especially after timeouts, context refresh errors, missing references, provider failures, or unknown operation receipts.
---

# AI Canvas Request and Recovery

Use this skill for reliable AI Canvas MCP calls. Read [references/request-lifecycle.md](references/request-lifecycle.md) before any paid media request, write, retry, or recovery.

## Core rules

- Discover and follow the current tool schema. For schema version 2, copy the complete expectedContext returned by the most recent read without editing fields. After any refresh-required response, read state again and rebuild the call from the new context.
- Use exact tool names from the live directory. Do not guess endpoint names or construct MCP arguments from memory; inspect the schema for the specific tool that will be called.
- Resolve every referenced node ID and canonical label from a fresh canvas query immediately before generation. Confirm node type, media readiness, and relevant connections. A visible name or file alias alone does not prove the reference is valid.
- On the tested AI Canvas 0.11.10 media_generate path, a shotlist mention such as @{tableId/shot/rowId:label} is parsed as a literal node ID and rejected as AGENT_MEDIA_REFERENCE_NOT_FOUND before provider submission. Keep shotlist_read as the source of shot facts, include the actual referenced image node with its canonical label, put the shot facts in compact prompt text without the shotlist mention, then bind a successful video output to the stable shot row with canvas_bind_shotlist_frame. Recheck this exception if a future version returns a different error.
- Check the selected model live capability for the requested media and input mode. Pass only fields it declares or the generation tool explicitly supports.
- Treat a generic tool schema as an upper bound, then intersect it with the selected model capability. A field such as `imageOutputFormat` may exist in `media_generate` while remaining invalid for a particular model. Omitted capability fields are unsupported or unconfirmed; use a fixed model default when documented instead of inventing an override.
- Before paid work, check whether the same intended generation already has an operation key, operation ID, pending task, output history, or generated node. Reuse its receipt. Keep one stable operation key for one planned intent.
- A timeout, partial, unknown, or resultAvailable=false means the outcome is unresolved. Read the original operation, pending tasks, relevant history, and canvas nodes. Resume only through the declared recovery route. Do not submit the same intent under another key while the original outcome remains unresolved.
- Distinguish tool-call rejection from provider submission. A validation error such as a missing reference can occur before provider acceptance, but establish that from the receipt or task state before creating a new paid request.
- A locally validated request may still enter an asynchronous provider stage and return AGENT_MEDIA_RECOVERY_PENDING. Treat the returned operation as unresolved even when a new error-status canvas node appears. Query the exact operation and node, inspect only the matching pending-task record, and follow its canResume/manual-review instruction. Do not use a different model, delivery mode, or new key as a workaround for an unknown result.
- Make each request minimal and self-contained. Attach only the current shot necessary references and compact instructions. Keep the estimated serialized request below 48 MiB.
- Keep tool context compact too. Filter canvas reads by exact node or stable shot IDs, select only required shot fields, avoid full-canvas dumps and repeated long prompts, and never pass media bytes or unrelated history into the model context when a node mention is sufficient.
- After writes, read the affected nodes and shot rows back. Confirm the intended binding, model, status, prompt and connections before continuing or cleaning up.

## Completion

A paid request is complete only when the resulting media node or successful operation is visible and matches the intended shot. An attempted call, a started status, a running agent, or an unknown receipt does not count as a completed result. Keep unresolved work explicit and continue only through its original operation or task.
