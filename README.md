# chaoxing-speedrun
基于 DeepSeek API 的学习通油猴助手，支持课程浏览、视频播放与 AI 学习辅助。无需商业题库，自带 API Key 即可使用。

## 安装

1. 在浏览器里安装并启用 [Tampermonkey](https://www.tampermonkey.net/)。
2. 打开 [chaoxing-speedrun.user.js](https://raw.githubusercontent.com/Qcunyu/chaoxing-speedrun/main/chaoxing-speedrun.user.js) 并确认安装。已有旧版时，可以在油猴编辑器里用新版脚本替换旧版源码。
3. 打开学习通的章节详情或作业作答页。进入助手的「设置」，按需要配置视频倍速、静音和答题间隔。练习辅助需要配置自己的 DeepSeek API Key，视频播放无需密钥。

## 使用

- 当前视频任务暂停时会自动续播，包括在播放器里手动点击暂停。连续中断时会短暂退避。视频弹题走原有处理流程。检测到身份验证、正式考试或监考时，脚本暂停自动处理。
- 「设置」会显示实际播放倍速。4×、8× 和 16× 会先以 2× 起播，播放器拒绝高倍速、升档后暂停或进度停滞时，当前视频会降回 2×。课程是否完成以学习通显示的任务点状态为准。
- 普通练习支持单选、多选、判断、填空和简答。请仅在允许自动化的学习练习中使用，脚本可能在答题后提交。题目无法完整读取时，可在「日志」里查看具体题号和原因。
- 使用 Edge 时，可以从助手的「设置」打开性能设置。在「使这些站点保持活动状态」里点「添加站点」，粘贴 `[*.]chaoxing.com`，再点「添加」。助手提供复制站点规则的按钮。

## 本地检查

安装 [Node.js](https://nodejs.org/) 后，在仓库目录运行以下命令检查脚本语法。

```sh
node --check chaoxing-speedrun.user.js
```

## 许可

本项目采用 [MIT 许可证](LICENSE)。学习通隐藏字体的字形映射使用公开资源。[字形表](https://www.forestpolice.org/ttf/2.0/table.json)
