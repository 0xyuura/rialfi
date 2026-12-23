import { describe, expect, it } from "vitest";
import { brokenRules, checkPostRules, needsChecklist, parsePostNeeds, rulesForJudges, wordCount } from "../src/post-rules";

const GOOD =
  "A public chain is a glass office: great for trust, useless for your passport. @RialoHQ REX is the closed room next to it. Your ID goes in encrypted, the check runs inside, and the chain only sees one answer that anyone can verify without seeing the ID itself.";

const keys = (text: string, needs = parsePostNeeds({}, ["@RialoHQ"]), extra = {}) => brokenRules({ text, ...extra }, needs).map((r) => r.key);

describe("post rules", () => {
  it("passes a plain, written-out post", () => {
    expect(keys(GOOD)).toEqual([]);
  });

  it("counts words without links, mentions and hashtags", () => {
    expect(wordCount("hello @RialoHQ world https://t.co/abc #rialo")).toBe(2);
  });

  it("rejects em dashes and en dashes, naming where", () => {
    const r = brokenRules({ text: GOOD.replace("office:", "office —") }, parsePostNeeds({}, ["@RialoHQ"]));
    expect(r.map((x) => x.key)).toEqual(["dash"]);
    expect(r[0]!.detail).toMatch(/1 found/);
    expect(keys(GOOD.replace("office:", "office –"))).toEqual(["dash"]);
  });

  it("needs the mention and enough words", () => {
    expect(keys("Rialo is neat and you should read about REX today")).toEqual(["mention:rialohq", "length"]);
  });

  it("rejects stock phrases, bait, price talk, styled letters, shouting, emoji, shorteners", () => {
    expect(keys(`${GOOD} A real game changer, let's dive in.`)).toEqual(["slop"]);
    expect(keys(`${GOOD} Like and retweet if you agree.`)).toEqual(["bait"]);
    expect(keys(`${GOOD} Wen token? To the moon.`)).toEqual(["price"]);
    expect(keys(`${GOOD} 𝐑𝐄𝐗 rocks.`)).toEqual(["styled"]);
    expect(keys(GOOD.toUpperCase().replace("@RIALOHQ", "@RialoHQ"))).toEqual(["styled"]);
    expect(keys(`${GOOD} 🔥🔥🚀🚀`)).toEqual(["emoji"]);
    expect(keys(`${GOOD} Wow! Really! Yes!`)).toEqual(["emoji"]);
    expect(keys(`${GOOD} Read https://bit.ly/x`)).toEqual(["shortener"]);
  });

  it("allows only the hashtags the campaign asks for, and at most three tags", () => {
    expect(keys(`${GOOD} #crypto`)).toEqual(["hashtags"]);
    const needs = parsePostNeeds({ hashtags: ["Rialo"] }, ["@RialoHQ"]);
    expect(keys(`${GOOD} #Rialo`, needs)).toEqual([]);
    expect(keys(GOOD, needs)).toEqual(["hashtag:rialo"]);
    expect(keys(`${GOOD} cc @a @b @c`)).toEqual(["tags"]);
  });

  it("checks quote, link and media needs", () => {
    const needs = parsePostNeeds({ quoteFrom: "@RialoHQ", link: "rialo.io", media: true }, ["@RialoHQ"]);
    expect(keys(GOOD, needs)).toEqual(["quote", "link", "media"]);
    expect(keys(GOOD, needs, { quotedPostId: "1", quotedAuthor: "RialoHQ", links: ["https://www.rialo.io/posts/rex"], hasOriginalMedia: true })).toEqual([]);
    expect(keys(GOOD, needs, { quotedPostId: "1", quotedAuthor: "someone", links: ["https://docs.rialo.io/x"], hasOriginalMedia: true })).toEqual(["quote"]);
    const exact = parsePostNeeds({ quotePost: "https://twitter.com/RialoHQ/status/12345" }, []);
    expect(keys(GOOD.replace("@RialoHQ ", ""), exact, { quotedPostId: "12345" })).toEqual([]);
    expect(keys(GOOD.replace("@RialoHQ ", ""), exact, { quotedPostId: "999" })).toEqual(["quote"]);
    expect(keys(GOOD, parsePostNeeds({ link: "any" }, ["@RialoHQ"]), { links: ["https://x.com/a/status/1"] })).toEqual(["link"]);
    const link = parsePostNeeds({ link: "rialo.io" }, ["@RialoHQ"]);
    expect(keys(`${GOOD} Read docs.rialo.io/rex first.`, link)).toEqual([]);
    expect(keys(`${GOOD} Read rialo.io.`, link)).toEqual([]);
    expect(keys(`${GOOD} Read notrialo.io and fakerialo.io/x.`, link)).toEqual(["link"]);
  });

  it("optional suggestions are never checked", () => {
    const needs = parsePostNeeds({ optional: ["Quote a post from @RialoHQ"], minWords: 40 }, ["@RialoHQ"]);
    expect(needs.optional).toEqual(["Quote a post from @RialoHQ"]);
    expect(needsChecklist(needs).map((n) => n.kind)).toEqual(["mention", "length"]);
    expect(checkPostRules({ text: GOOD }, needs).some((r) => r.key === "quote")).toBe(false);
    expect(rulesForJudges(needs)).toMatch(/Optional \(a post without these must not lose points/);
  });

  it("lists the checklist and the judges' rules", () => {
    const needs = parsePostNeeds({ quoteFrom: "RialoHQ", link: "rialo.io", media: true, minWords: 50 }, ["@RialoHQ"]);
    expect(needsChecklist(needs).map((n) => n.kind)).toEqual(["quote", "mention", "link", "media", "length"]);
    expect(rulesForJudges(needs)).toMatch(/em dashes/);
    expect(checkPostRules({ text: GOOD }, needs).find((r) => r.key === "length")!.label).toMatch(/50 words/);
  });
});
