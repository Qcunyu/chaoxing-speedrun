# 双平台发布工具

GitHub main 是源码来源。发布工具先确认 GitHub Raw 上的版本及字节，再更新 ScriptCat 现有条目 **9309**，最后下载 ScriptCat 的公开安装文件比对版本和 SHA-256。

## 只读验收

在仓库根目录运行。需要 Node.js 24 和 Git。只读验收无需安装 Playwright 或登录。

~~~sh
node tools/release.mjs verify
node --test tools/release.test.mjs
~~~

验收从已提交的 HEAD 读取脚本，因此 Git 的换行转换和未提交的编辑不会影响比对。输出分别说明代码检查、GitHub 发布和 ScriptCat 同步的结果。三处都应显示同一版本和 SHA-256。工具还会核对 GitHub 和 ScriptCat 的 `.meta.js` 是否与完整脚本的文件头一致。元数据仅含文件头，无需与完整安装文件比较哈希。

## 正式发布

1. 先递增用户脚本的 @version，完成语法检查和受影响功能的测试。提交本次发布的改动，确认当前分支为 main。
2. 首次使用时安装工具依赖，在独立 Edge 窗口手动登录 ScriptCat。工具会检查该会话是否具有更新条目 9309 的权限。

~~~sh
npm --prefix tools ci
node tools/release.mjs login
node tools/release.mjs auth-check
~~~

3. 指定这次实际要发布的版本和更新日志。下面以 2.2 为例。

~~~sh
node tools/release.mjs publish --version 2.2 --changelog-file release.md
~~~

GitHub 较旧时，工具通过现有的 Git 凭据普通推送 main。两端已经验收通过时，重复执行直接结束。ScriptCat 已收录的版本即使尚未公开，也会保留供核对。发布后用同一条公开安装路径验收。

发布先核对远端 main 指向的提交号和该提交的 GitHub Raw 文件，再更新 ScriptCat。最后复查 main 的普通 Raw 链接。若分支链接仍命中旧缓存，待缓存更新后执行 `node tools/release.mjs verify` 即可，不要重复写入。

新版本保留现有条目的站点说明、可编辑标签、分类和发布地址。用 `--changelog-file <文件>` 提交 UTF-8 更新日志，默认是「更新至」加版本号。已有的定时同步配置原样保留。

读取临时网络错误最多尝试三次。写入后最多进行六次公开文件验收，遇到超时等无法确认的写入结果也只查验结果。GitHub 推送和 ScriptCat 更新均至多各写入一次。审核状态和明确的接口拒绝由站点处理，可在版本列表核对。

如果当前网络需要代理，可以在启动工具前设置标准的 HTTPS_PROXY 环境变量，并将 NODE_USE_ENV_PROXY 设为 1。Git 和 Playwright 使用原有的 Git 配置及网络授权。工具不会将代理设置写入项目。

## ScriptCat 接口依据

官方前端更新现有用户脚本时向 **PUT /api/v2/scripts/9309/code** 提交 JSON。主要参数为 version、code、content、tags、changelog 和 is_pre_release，选择分类时带 category_id。用户脚本的 definition 为空。前端将业务响应的 code 等于 0 视为请求成功，最终的公开分发结果仍需用安装文件核对。 [更新包装组件](https://github.com/scriptscat/scriptlist-frontend/blob/5b0dc7ef424f2c44751f91e6d5728a1f4a1a871b/src/components/ScriptEditor/ScriptUpdateWrapper.tsx) · [脚本服务](https://github.com/scriptscat/scriptlist-frontend/blob/5b0dc7ef424f2c44751f91e6d5728a1f4a1a871b/src/lib/api/services/scripts/scripts.ts)

该前端使用网页登录会话，API 设置会带浏览器 Cookie。官方代码能看到用于安装、Webhook、OIDC 和网页登录的机制，本次查阅未发现专用于发布的独立 API 令牌。工具复用 Playwright 的 BrowserContext 请求环境，让 Edge 自行携带已授权的站点会话。会话存放在用户主目录下的 .chaoxing-speedrun/scriptcat-release，独立于日常 Edge 资料与 Git 仓库。日常日志只报告状态码和验收结果。 [API 配置](https://github.com/scriptscat/scriptlist-frontend/blob/5b0dc7ef424f2c44751f91e6d5728a1f4a1a871b/src/lib/api/config.ts) · [用户服务](https://github.com/scriptscat/scriptlist-frontend/blob/5b0dc7ef424f2c44751f91e6d5728a1f4a1a871b/src/lib/api/services/user.ts) · [Playwright 会话请求文档](https://playwright.dev/docs/api/class-apirequestcontext)

匿名只读核验可访问版本列表、指定版本源码和公开安装文件。登录查询和同步设置返回 HTTP 401。实际存在的 1.7.1 与 GitHub Raw 的 SHA-256 相同。指定版本不存在时，已观察到 HTTP 400 与业务码 101004 的组合。工具把其他错误作为失败处理。
