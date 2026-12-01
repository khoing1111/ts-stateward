import { describe, expect, it } from "vitest";
import { codeOnOneLine } from "../src/code-text.js";

describe("codeOnOneLine", () => {
  it("drops the white space next to a `.` or `?.` of a chain broken over lines", () => {
    expect(codeOnOneLine("z\n  .object({ id: z.string() })\n  .strict()")).toBe(
      "z.object({ id: z.string() }).strict()",
    );
    expect(codeOnOneLine("user\n  ?.profile\n  ?.name")).toBe("user?.profile?.name");
    expect(codeOnOneLine("z .object")).toBe("z.object");
    expect(codeOnOneLine("this.\n  repository.find()")).toBe("this.repository.find()");
  });

  it("keeps a spread, a decimal and a conditional as written", () => {
    expect(codeOnOneLine("f(...items)")).toBe("f(...items)");
    expect(codeOnOneLine("ok ? .5 : 1.5")).toBe("ok ? .5 : 1.5");
  });

  it("never joins the text of a string, a template or a comment", () => {
    expect(codeOnOneLine('fail("not set. try again")')).toBe('fail("not set. try again")');
    expect(codeOnOneLine("`a . ${b\n  .c} . d`")).toBe("`a . ${b.c} . d`");
    expect(codeOnOneLine("`${ { a: 1 }.a } . x`")).toBe("`${ { a: 1 }.a } . x`");
  });

  it("removes a line break inside brackets, with a trailing comma, and collapses the rest", () => {
    expect(codeOnOneLine("call(\n  first,\n  second,\n)")).toBe("call(first, second)");
    expect(codeOnOneLine("[\n  1,\n  2\n]")).toBe("[1, 2]");
    expect(codeOnOneLine("const   a =\n\n  1")).toBe("const a = 1");
  });
});
