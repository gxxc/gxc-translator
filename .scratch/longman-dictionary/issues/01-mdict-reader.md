# 01: 真实词典读取跑通（MDict 读取器）

**What to build:** 给定一个只有 `size` / `slice()` 的文件样对象，扩展能读出真实 LDOCE5++ 词典的内容：MDict 2.0 头部、`Encrypted=2` 的 key block 解密、完整 key 列表、按 key 取记录正文、`@@@LINK` 跳转、以及从 MDD 按资源 key 取出一段音频字节。用 `node --test` 验证；真实词典路径由环境变量提供，文件缺失时整组跳过。

**Blocked by:** None (can start immediately)

**Status:** done

- [ ] 内存字节构造的小 MDX 能解析头部、解出 key block 与记录块，全程不依赖 Chrome API
- [ ] 真实 MDX 下 `apple` 能取到正文，`apples` 经 `@@@LINK` 跳到 `apple`，key 总数与实测的 236,547 量级吻合
- [ ] 真实 MDD 下能把 `sound://` 与 `data-src-mp3` 路径转换成资源 key 并取出非空 mp3 字节
- [ ] 查询任意一个词只读取命中的压缩块，不会把整个文件读进内存
- [ ] 真实文件不存在时测试跳过而不是失败
