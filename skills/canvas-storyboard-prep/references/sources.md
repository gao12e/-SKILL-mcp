# 来源

- AI Canvas 官方控制Skill：https://github.com/Tenney95/AI-Canvas-tauri/blob/a30681d6ace626be32b9f3ccccf4da9d8e3e3c47/.agents/skills/ai-canvas/SKILL.md
  使用发现schema、项目绑定、回读和原操作回执的原则；当前直接使用已连接MCP，不强制调用仓库CLI，优先最新expectedContext信封。
- 静态首帧与分镜：https://github.com/zenstory-ai/drama-skills/blob/7fed9dfcd33c5a3134ff1b51709dd826488b5aab/skills/short-drama-storyboard/SKILL.md
- 图片提示词：https://github.com/zenstory-ai/drama-skills/blob/7fed9dfcd33c5a3134ff1b51709dd826488b5aab/skills/short-drama-image-prompts/SKILL.md
- 视频提示词：https://github.com/zenstory-ai/drama-skills/blob/7fed9dfcd33c5a3134ff1b51709dd826488b5aab/skills/short-drama-video-prompts/SKILL.md
- AI视频提示词实战指南（2026）：https://genra.ai/zh/blog/ai-video-prompts-that-actually-work-2026-guide
  参考 SAECS 检查维度、动作时间顺序、图生视频聚焦变化、多镜头锚点与按实际失败定向迭代；模型特定说法以当前schema和实际验片为准。

本适配新增AI Canvas图片/视频节点映射、重跑复用和只准备不生成边界。未复制上游代码，未绑定任何收费生成工具，不继承自动投产流程。
