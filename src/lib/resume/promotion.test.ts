import { describe, expect, it } from "vitest";

import { sampleResume } from "@/test/resume";

import { cloneResume } from "./edit";
import { diffResumes, promotionRefusal } from "./promotion";

describe("diffResumes", () => {
  it("finds nothing between a document and its copy, though every id differs", () => {
    const master = sampleResume();
    expect(diffResumes(master, cloneResume(master))).toEqual([]);
  });

  it("names the line that changed, with both texts", () => {
    const master = sampleResume();
    const copy = cloneResume(master);
    copy.summary.text = "A different summary.";
    const changes = diffResumes(master, copy);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      kind: "changed",
      before: master.summary.text,
      after: "A different summary.",
    });
  });

  it("reports an added bullet as added, with nothing before it", () => {
    const master = sampleResume();
    const copy = cloneResume(master);
    copy.experience[0]!.bullets.push({ id: "bul-new", text: "Wrote a new thing." });
    const added = diffResumes(master, copy).filter((change) => change.kind === "added");
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ before: "", after: "Wrote a new thing." });
  });

  it("reports a removed bullet as removed", () => {
    const master = sampleResume();
    const copy = cloneResume(master);
    const gone = copy.experience[0]!.bullets.pop()!;
    const removed = diffResumes(master, copy).filter((change) => change.kind === "removed");
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({ before: gone.text, after: "" });
  });

  it("does not change the documents it reads", () => {
    const master = sampleResume();
    const copy = cloneResume(master);
    copy.summary.text = "Changed.";
    const before = JSON.stringify([master, copy]);
    diffResumes(master, copy);
    expect(JSON.stringify([master, copy])).toBe(before);
  });
});

describe("promotionRefusal", () => {
  const ok = { hasParent: true, baseContentHash: "a", masterContentHash: "a", changes: 2 };

  it("allows a copy of the Master as it is, with something to promote", () => {
    expect(promotionRefusal(ok)).toBeNull();
  });

  it("refuses a document that is not a copy", () => {
    expect(promotionRefusal({ ...ok, hasParent: false })).toBe("not_a_copy");
    expect(promotionRefusal({ ...ok, baseContentHash: null })).toBe("not_a_copy");
  });

  it("refuses when the Master was edited after the copy was made", () => {
    expect(promotionRefusal({ ...ok, masterContentHash: "b" })).toBe("master_changed");
  });

  it("refuses when there is nothing to promote", () => {
    expect(promotionRefusal({ ...ok, changes: 0 })).toBe("nothing_to_promote");
  });
});
