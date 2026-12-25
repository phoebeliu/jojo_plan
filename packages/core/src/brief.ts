// Shared by the model adapter, review gate and existing-draft UI.
export const refersToHost = (text: string) =>
  /jojo[\s_-]*plan|替身计划|(?:当前|这个|本)(?:应用|软件|APP)|\bthis app\b/i.test(
    text,
  );
export const needsRoadmap = (text: string) =>
  /(?:增强|改进|优化|升级|改版|迭代|改善|提升).{0,15}(?:计划|方案|路线图)|(?:enhancement|improvement|upgrade|redesign)\s+(?:plan|roadmap)|\broadmap\b/i.test(
    text,
  ) && !/翻译|润色|摘要|summari[sz]e|translate/i.test(text);

export function briefContext(intent: string) {
  const items = [];
  if (refersToHost(intent))
    items.push(
      "产品事实（随当前版本提供）：Jojo Plan / 替身计划就是用户正在使用的本地个人 AI 桌面应用，服务于需要交付文档、可复用 Skill 和软件的个人。已上线：空白首页用一句话开始，可编辑示例和本地类型建议，发送前显示模型与范围，可粘贴材料或读取本地文本文件，启动时可继续上次工作；左侧最近对话，右侧文档全文，可切换专注阅读；可查看上稿、比较改动、指定一个小节修订、导出 Markdown 和可编辑 Word，同项目已批准文档可手动引用。可查看智能体和后台任务。已批准 Skill 可运行样例。系统研发有研究、PRD、设计、架构、测试设计、研发与终审，阶段需人工确认，程序支持隔离 Docker 预览。已确认的个人准则可参与任务。当前限制：标准库 Node.js/Python、预览网络隔离、没有通用自主搜索或并行团队保证。产品目标是减少重复解释和人工推进，优先交付可使用的成果。以上是产品说明，不是对用户行为或实测效果的证明。",
    );
  if (needsRoadmap(intent))
    items.push(
      "直接给出可执行的优先改进方案。用户未指定篇幅时只写三项，全文控制在 600 至 900 字内，不重复总结、不虚设指标或工期。已有功能不要再列为待开发项，明确还缺哪一步。开头给出最重要的产品判断，接着写具体用户摩擦、修改前后行为、优先级 P0/P1 和取舍。每项配可复现的验收场景（当用户执行什么动作，应看到什么结果），再写依赖与风险。缺数据时明确标为假设，给出建议和验证方法。不要把调研、列需求和制定计划交回用户。",
    );
  return items.join("\n");
}

export function planGaps(intent: string, text: string): string[] {
  if (!needsRoadmap(intent)) return [];
  const gaps = [];
  if (
    !/\bP[0-3]\b|P[0-3][：、一-龥]|首要改|优先做|先做|最高优先级|第一优先|first priority|high priority/i.test(
      text,
    )
  )
    gaps.push("具体改动的优先顺序");
  if (
    !/(?:验收|验证场景|测试场景|acceptance|given\b|when\b)[\s\S]{0,250}(?:点击|输入|打开|提交|选择|发送|启动|刷新|切换|运行|修改|关闭|when\b|user\b)[^。\n]{0,100}(?:显示|应当|看到|得到|仍能|无需|不再|应能|返回|出现|保留|自动|\d+\s*(?:秒|次|步|%)|should|then\b|can\b|must\b)/i.test(
      text,
    )
  )
    gaps.push("可复现的验收场景");
  return gaps;
}
