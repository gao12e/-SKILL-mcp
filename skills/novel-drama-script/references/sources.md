# 来源与适配边界

核查日期：2026-11-22。以下为方法参考，不在运行时执行上游脚本。

- https://github.com/muxia0396/novel-to-ai-short-drama-skill/blob/48ee15792cf4191eef3c4d404b144898a7eba293/SKILL.md
  参考原作事实账本、跨集连续性、导演拆镜和台词时长方法。上游默认9:16且必须先指定时长；本适配优先用户已有规格，允许初稿估时，精确时长才要求核准。
- https://github.com/zenstory-ai/drama-skills/blob/7fed9dfcd33c5a3134ff1b51709dd826488b5aab/skills/short-drama-storyboard/SKILL.md
  参考稳定镜号、起止状态、首帧与运动分离及分镜阶段不投产。
- https://github.com/eternityspring/shuohao-skills
  参考剧本管戏、分镜管拍及节拍覆盖检查；不采用固定每镜秒数或特定视频厂商语法作为通用要求。

原创Skill正文未复制上游文件或脚本，不依赖上游其他Skill安装。

## 视听改编、镜头覆盖与剪辑节奏

- [New York Film Academy, “Anatomy of an Adapted Screenplay”](https://www.nyfa.edu/student-resources/anatomy-of-an-adapted-screenplay/) 用于原作取舍、主线识别和视觉化改编思路。具体画面选择仍需尊重原作因果与人物动机。
- [Academy of Motion Picture Arts and Sciences, “Film Editing” activity guide](https://www.oscars.org/sites/oscars/files/complet_film_editing_activities_guide.pdf) 用于理解镜头顺序、长度、动作衔接与剪辑如何引导信息。其练习不规定本剧的固定镜长。
- [Oklahoma State University, “Editing”](https://open.library.okstate.edu/introfilmtv/part/editing/) 用于连续性剪辑、轴线、画面方向及电影时间/故事时间概念。连续性规则服务空间可读性，可为叙事目的有意识改变。
- [Adobe Premiere, “Create J and L cuts”](https://helpx.adobe.com/premiere/desktop/edit-projects/trim-clips/perform-j-cuts-and-l-cuts.html) 用于对白声音先入或延续跨切的工作定义，具体长度需结合表演与信息落点。
- [Blackmagic Design, “The Editor’s Guide to DaVinci Resolve 18”](https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-18-Editors-Guide.pdf) 用于戏剧场景对白和反应镜头的剪辑练习。实际剪点需用本集真实配音和画面校准。
- [StudioBinder, “The Insert Shot in Film”](https://www.studiobinder.com/camera-shots/framing/insert-shot/) 与 [“Shot Reverse Shot: Reaction Shots, Cutaways, and Coverage”](https://www.studiobinder.com/blog/shot-reverse-shot-cutaways-coverage/) 提供行业实践术语，用于规划信息特写和有叙事作用的反应画面。

以上资料用于形成制作检查方法，不产生统一秒数配方。对白长度、动作持续时间、观众理解所需时间须以实际素材回放判断。
