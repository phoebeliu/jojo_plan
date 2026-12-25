export const plans = {
  document: [
    "交付可直接阅读的正文，说明结论与适用对象",
    "区分已知事实与假设，说明来源和局限",
  ],
  skill: [
    "交付可加载的 SKILL.md，明确输入、步骤与输出",
    "给出可试用的正反例和适用边界",
  ],
  system: [
    "给出可运行程序、启动方式和用户验证步骤",
    "覆盖正常与异常用例，区分实测结果与未验证项",
  ],
};

export function suggestKind(goal: string): keyof typeof plans {
  const lines = goal
    .trim()
    .split(/[，。；\n]/)
    .map((line) => line.trim())
    .filter(Boolean);
  // A greeting or a short description of the background may precede the request.
  const intent =
    lines.find((line) =>
      /帮我|请(?:你)?(?:写|做|创建|开发)|^(?:开发|实现|搭建|构建|写|做|创建|生成|制作|封装)|\b(?:build|create|make|write|develop|implement)\b/i.test(
        line,
      ),
    ) ??
    lines[0] ??
    "";
  if (
    /报告|文档|方案|教程|分享|说明书|需求分析|调研|介绍|总结|如何|怎么|不要|不需要/i.test(
      intent,
    )
  )
    return "document";
  if (
    /\b(?:roadmap|proposal|enhancement plan|improvement plan|how to|explain|do not|don't|without building)\b|\b(?:write|draft|prepare)\b.{0,50}\b(?:report|guide|plan|specification|tutorial|documentation)\b/i.test(
      intent,
    )
  )
    return "document";
  if (
    /\b(?:build|make|write|create|develop|implement)\b.{0,60}\bskills?\b/i.test(
      intent,
    )
  )
    return "skill";
  if (
    /\b(?:build|make|write|create|develop|implement)\b.{0,60}\b(?:app|application|website|api|dashboard|service|tool|system)\b/i.test(
      intent,
    )
  )
    return "system";
  if (
    /技能包|(?:制作|写|创建|生成|做|开发|设计|封装|整理).{0,40}skill\b|skill\.md/i.test(
      intent,
    )
  )
    return "skill";
  if (
    /(开发|实现|搭建|构建|写|做|创建|生成).{0,40}(系统|应用|网站|程序|网页|工具|服务端|接口|\bapp\b|api\b)|系统$|网站$/i.test(
      intent,
    )
  )
    return "system";
  return "document";
}
