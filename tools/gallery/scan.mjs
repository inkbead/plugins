const VALUE_BEFORE = /(^|[^\w$])(return|typeof|case|in|of|do|else|void|throw|await|yield)$/;
const PATTERN = /^\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/;

/**
 * A script taken apart without running it: `code` has no comments, texts or regular expressions, `plain` has no
 * comments, and `texts` holds each text with its line. `goesOn` marks a piece of a template that a `${…}` follows, so
 * where it ends is not known here.
 */
export function scan(script) {
  const texts = [], templates = [];
  let code = "", plain = "", before = "", i = 0, line = 1;
  const take = (to) => {
    const part = script.slice(i, to);
    for (const c of part) if (c === "\n") line++;
    i += part.length;
    return part;
  };
  const until = (mark, from = i) => { const at = script.indexOf(mark, from); return at < 0 ? script.length : at + (mark === "\n" ? 0 : mark.length); };
  const add = (part) => {
    code += part;
    before = `${before}${part}`.trimEnd().slice(-12);
  };
  const text = (quote) => {
    const from = line;
    let end = i;
    while (end < script.length && script[end] !== quote && !(quote === "`" && script.startsWith("${", end))) end += script[end] === "\\" ? 2 : 1;
    const goesOn = quote === "`" && script[end] === "$", body = take(end);
    texts.push({ text: body, line: from, goesOn });
    plain += body + take(i + (goesOn ? 2 : 1));
    if (goesOn) templates.push(0);
    add(goesOn ? "(" : '""');
  };
  while (i < script.length) {
    const c = script[i], two = script.slice(i, i + 2);
    // A slash after a value divides. Anywhere else it starts a regular expression, which ends on its line; a line may have 400 characters.
    const pattern = c === "/" && (!/[\w$)\]"]$/.test(before) || VALUE_BEFORE.test(before)) ? PATTERN.exec(script.slice(i, i + 400)) : null;
    if (two === "//") take(until("\n"));
    else if (two === "/*") {
      take(until("*/", i + 2));
      code += " ";
      plain += " ";
    } else if (pattern) {
      plain += take(i + pattern[0].length);
      add('""');
    } else if (c === '"' || c === "'" || c === "`") {
      plain += take(i + 1);
      text(c);
    } else if (c === "}" && templates.at(-1) === 0) {
      templates.pop();
      plain += take(i + 1);
      code += ")";
      text("`");
    } else {
      if (templates.length && c === "{") templates[templates.length - 1]++;
      if (templates.length && c === "}") templates[templates.length - 1]--;
      add(c);
      plain += take(i + 1);
    }
  }
  return { code, plain, texts };
}
