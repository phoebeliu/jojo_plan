// Offsets always refer to the exact immutable Markdown string, including CRLF.
export function sections(text: string) {
  const heads: { title: string; start: number; body: number; level: number }[] =
    [];
  let fence = "";
  for (const line of text.matchAll(/^.*(?:\r?\n|$)/gm)) {
    const raw = line[0],
      mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (fence) {
      if (
        mark &&
        mark[0] === fence[0] &&
        mark.length >= fence.length &&
        raw.trim() === mark
      )
        fence = "";
      continue;
    }
    if (mark) {
      fence = mark;
      continue;
    }
    const h = /^(#{1,6})[ \t]+([^\r\n]+)/.exec(raw);
    if (h)
      heads.push({
        title: h[2].trim(),
        start: line.index!,
        body: line.index! + raw.length,
        level: h[1].length,
      });
  }
  return heads
    .map((h, i) => ({ ...h, end: heads[i + 1]?.start ?? text.length }))
    .filter((h) => h.level > 1 && text.slice(h.body, h.end).trim().length > 0);
}

export function spliceSection(text: string, index: number, reply: string) {
  const range = sections(text)[index];
  if (!range) return null;
  const old = text.slice(range.body, range.end);
  const body = reply.trim();
  if (
    !body ||
    /^ {0,3}#{1,6}\s/m.test(body) ||
    body === old.trim() ||
    body.length > Math.max(4000, old.length * 4)
  )
    return null;
  // An unclosed fence could turn the rest of the document into a code block.
  if (
    !sections(body + "\n## __end__\nmarker").some(
      (h) => h.start === body.length + 1,
    )
  )
    return null;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  return (
    text.slice(0, range.body) +
    body.replace(/\r?\n/g, newline) +
    old.slice(old.trimEnd().length) +
    text.slice(range.end)
  );
}
export function changedRange(before: string, after: string) {
  const a = before.split("\n"),
    b = after.split("\n");
  let left = 0,
    right = 0;
  while (left < a.length && left < b.length && a[left] === b[left]) left++;
  while (
    right < Math.min(a.length, b.length) - left &&
    a[a.length - 1 - right] === b[b.length - 1 - right]
  )
    right++;
  return {
    before: a.slice(left, a.length - right).join("\n"),
    after: b.slice(left, b.length - right).join("\n"),
    start: left + 1,
  };
}
