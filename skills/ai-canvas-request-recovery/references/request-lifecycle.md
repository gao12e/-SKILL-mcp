# AI Canvas MCP request lifecycle

## 1. Read the live contract

Before calling a tool whose parameters are uncertain, use tools_search to find it and tools_describe to read its complete schema. Reuse a complete schema returned by tools_search(detail="schema"). Do not infer API fields from a node card, an earlier project, or a neighboring model.

For schema version 2, read app_get_state or another current-context response and carry its full expectedContext unchanged in the next call. Do not synthesize an envelope from memory. When the host reports CONTEXT_REFRESH_REQUIRED, make no write or generation call until a fresh read provides the replacement context. Re-read immediately after a successful mutation before another write because the canvas revision may have advanced.

Read the selected model capability with media_model_parameters. Confirm the intended kind, input mode, supported image-reference count, ratio, resolution, duration, and audio fields. Omitted capability fields are unconfirmed, not implicitly supported. Send only parameters accepted by the selected tool and declared capability.

For new nodes in the local AI Canvas installation, resolve model IDs from `app_get_state` each session. Project defaults can be stale while unresolved media tasks lock settings. When the user leaves the model open and these connections are available, select `Grok Imagine Video 1.5 · 本机直传` for Grok reference video, `GPT Image 2.5 Flare` for variable-size text-to-image, and `GPT Image 2.5 Flare · 参考图专用` for image editing (check the live reference limit). The local JSON video route depended on a host returning HTTP 412, and the configured image group returned 404 for 2.6 Flare. Preserve explicit user choices and the original provider on recovery.

The local direct video route runs with the manually opened canvas. If its loopback service is unavailable, verify `http://127.0.0.1:19736/health` against the running canvas PID and use `MCP/work/grok-direct/start.ps1` with the existing app. For an interrupted save, use the original recovery action. The bridge can retrieve the same completed payload across restarts.

For `media_generate`, the input schema exposes some fields shared by multiple models. Before submission, intersect those fields with the selected model capability. For example, do not send `imageOutputFormat` merely because the tool schema lists it. If the image model declares a fixed format or fixed dimensions and omits an override field, leave that field out. Keep exact references returned by the asset or canvas query and preserve their intended Picture order.

## 2. Resolve inputs

Run canvas_query(detail=true) for the exact node IDs that will be referenced. Confirm the ID exists in the active canvas, the canonical label matches the current node, its type is suitable, and it has a usable output. For long prompt fields, explicitly select the one node and textField="prompt" when inspection is needed.

For a shotlist workflow, use shotlist_read on stable row IDs. Copy the returned shot mention verbatim. Reference the current shot row only, not the entire shotlist. Keep a separate @{nodeId:label} reference for each image actually used. A connection does not establish image ordering when the model prompt supports ordered image references.

Assign each image a distinct role, such as approved start frame, scene geometry, character identity, or required endpoint. Prefer the approved bound frame and the smallest reference set that maintains continuity. Before a Grok video request, verify that the prompt starting action can physically continue from the actual first frame.

## 3. Submit one planned operation

For a paid media request, use an operation key at the tool-call envelope level, not inside arguments. Use a stable key for that exact intended request. A changed prompt, model, reference, or duration is a newly planned intent and needs a new key only after the earlier intent outcome is known.

Keep prompts and attachments scoped to the current shot. Estimate the serialized request including image encoding, JSON and routing context. Base64 increases raw image size by about one third. Target below 48 MiB to retain headroom under a 64 MiB route limit.

Do not fan out retries or run overlapping submissions for the same shot. A successful tool response or started phase is not proof that the provider delivered media. Read-only results should be targeted and compact. Use exact node IDs or stable shot row IDs, request only fields needed for the decision, and avoid repeating large project or task dumps.

## 4. Recover by evidence

Treat these outcomes distinctly:

| Observation | Required next action |
|---|---|
| Schema or argument validation error | Read the exact error, refresh context if requested, correct the invalid field or reference, then verify no operation was created before planning a replacement. |
| Reference node missing | Query the active canvas by exact node ID. If absent, locate the intended current media node by stable shot binding and fresh detail. Update the planned reference only after verifying the replacement type, label and role. |
| AGENT_MEDIA_REFERENCE_NOT_FOUND with a shotlist mention on AI Canvas 0.11.10 | This media_generate parser treats the full tableId/shot/rowId path as a literal node ID. Verify the real image node exists, keep shotlist_read content as compact prompt text without inserting its mention, submit with only real media node references, then bind the result to the stable row. The local guard rejects before provider submission. |
| Timeout, partial, unknown, or resultAvailable=false | Query the original receipt by operation key or ID, then inspect media_pending_tasks, relevant history_list entries and current canvas nodes. Do not issue a replacement generation while its outcome is unresolved. |
| canResume=true | Call media_resume_task with the exact original task identity and operation/node identifiers required by the current schema. This retrieves the original operation. |
| canContinueGenerationStage=true | Use media_resume_generation_stage only for the explicitly unsubmitted stage described by the original operation. It can incur cost. |
| Completed media is found | Inspect the actual output, bind it to the correct stable shot row when appropriate, and verify the binding by reading the row again. |
| Original outcome is confirmed failed or no submission occurred | Only then plan a replacement. Correct the identified cause, use a new key for the materially new intent, and send one request. |

When an MCP stdio client fails before reaching a business tool, identify the failing layer before diagnosing the canvas or provider. For an `ExceptionGroup`, inspect the innermost cause because a trailing `BrokenResourceError` can be a consequence of the client session closing after an earlier SDK exception. Compare the client call arguments and result-model field names with the installed SDK signature and returned object. Check the configured child command and its stderr, then verify the host process or local listening endpoint with read-only checks. A live host plus a client-side type or attribute error is a client compatibility failure, not evidence that the application is offline. When text looks corrupted, inspect the actual returned string or JSON-escaped code points before attributing it to the MCP payload; terminal rendering can introduce a separate encoding symptom.

If a locally validated request returns AGENT_MEDIA_RECOVERY_PENDING, inspect its exact operation ID and canvas node, then locate the corresponding pending-task record. When that record reports outcome-unknown, needsReview=true, and canResume=false, retain the request identity and stop paid submissions for that intent until a status or provider-result read resolves it. A canvas error state does not establish provider rejection.

An `outcome-unknown` with `manual_review_only` blocks replacement submission for that same intent until its original receipt or provider result is resolved. It does not by itself block a distinct, planned shot. Give each distinct shot its own operation key, submit one at a time, and inspect each receipt before proceeding. Pause further submissions when current evidence shows a shared provider outage or the distinct shot itself becomes unresolved; do not use new keys to retry an unresolved intent.

If a result is absent from history, that alone does not prove provider non-acceptance. Combine the operation receipt, task recovery state and canvas result query. If the host gives manual_review_only or needsReview=true, preserve the receipt identity and continue read-only verification rather than submitting again.

A malformed local reference can be rejected before a paid provider call. Verify the failed operation record, returned error node and pending task list before deciding it is safe to create a corrected request. An error-status output node alone does not prove that the provider never accepted the request. Never interpret a tool error string alone as proof of whether billing or provider execution occurred.

## 5. Verify and clean

After an operation, query its returned node ID and the intended shotlist row. Verify media kind, success/readiness, actual model and parameters, stable shot association, input references, and edge direction. Inspect generated media at the start, middle, end and any suspect action transition before acceptance.

When archiving an existing node with `file_media_download`, call `begin`, read sequentially from each returned `nextOffset`, and decode the returned `data` field as Base64. Verify each chunk against its returned checksum before appending it to the destination. Close the download after `eof`. Confirm the completed file size equals `totalBytes` and compare SHA-256 when the source filename is a content hash. Do not treat a filename match or a successful write call as proof of an exact archive. If the destination size or hash is wrong, remove only that incomplete file and repeat the read from a fresh `begin`; never regenerate media to repair an archive copy.

Before deleting a node, confirm it has no shot frame/video binding, no connection required by an active generator, no current edit dependency, and no pending task. Delete only confirmed abandoned nodes. Re-query after deletion and verify intended assets and bindings remain available.
