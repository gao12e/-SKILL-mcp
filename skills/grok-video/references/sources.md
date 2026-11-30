# 来源与适配说明

核对日期：2026-11-29。此参考汇集改编、剪辑与图生视频提示方法。它不替代目标服务的实时模型schema。

## 方法来源

- [New York Film Academy, Anatomy of an Adapted Screenplay](https://www.nyfa.edu/student-resources/anatomy-of-an-adapted-screenplay/)：人物、主题、关键场景和视觉化取舍。改编时进一步落地为“原文事件—人物目标—可见行动—结果—镜头ID”核对表，属于本技能的制作推论。
- [Oklahoma State University, Editing](https://open.library.okstate.edu/introfilmtv/part/editing/)：整体与局部覆盖、省略剪辑、180度轴线、视线匹配、动作匹配。逐镜记录状态与因果证据是为生成式制作补充的检查格式。
- [Adobe, Cuts in Film](https://www.adobe.com/creativecloud/video/post-production/cuts-in-film.html)：J-cut 与 L-cut 的基本声音剪接用法。是否延续对白仍须服从原配音、表演和信息重心。
- [Runway, Image-to-Video Prompting Guide](https://help.runwayml.com/hc/en-us/articles/48324313115155-Image-to-Video-Prompting-Guide)：输入图提供构图与主体等视觉起点，提示聚焦运动，可按顺序组织动作，并使用片段末帧承接后续运动。这里的经验只用于一般图生视频提示结构，未将 Runway 专属语法移植到 Grok。

## 模型与用户提供材料

- [xAI Video Generation](https://docs.x.ai/developers/model-capabilities/video/generation)、[Image-to-Video](https://docs.x.ai/developers/model-capabilities/video/image-to-video) 与 [Reference-to-Video](https://docs.x.ai/developers/model-capabilities/video/reference-to-video) 是 xAI 模式和字段的官方核验入口。具体参数每次由实际接入服务的schema确认。
- 用户提供的 `D:\bus\manju\grok生图生视频skill.tar.gz` 是直接调用API的旧版 Claude Code skill。其任务续接、输入模式区分、长任务状态管理和避免重复提交值得保留。其 API 数值来自 2026-09-14 的笔记，部分内容当时也标了待验证，因此不作为当前参数依据。

## 推论与适用范围

事件覆盖矩阵、首尾状态账本、按证据归因提示词缺陷、对白秒数以实际录音校准，均为将上述改编/剪辑原则应用到多镜AI制作的流程设计。它们不是任何单一视频模型的保证，也不构成固定秒数公式。项目收到的实际参考图、生成结果和配音优先于示例。
