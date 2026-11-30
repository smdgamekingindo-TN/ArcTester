import { describe, expect, it } from "vitest";
import { folderMoveWouldCreateCycle } from "./adminDriveFilesRoutes.js";

describe("Google Drive folder move safety", () => {
  it("rejects moving a folder into itself", () => {
    expect(folderMoveWouldCreateCycle("folder-a", ["folder-a", "root"])).toBe(true);
  });

  it("rejects moving a folder into any nested descendant", () => {
    expect(folderMoveWouldCreateCycle("folder-a", ["folder-c", "folder-b", "folder-a", "root"])).toBe(true);
  });

  it("allows moving a folder to a sibling or ancestor", () => {
    expect(folderMoveWouldCreateCycle("folder-a", ["folder-b", "root"])).toBe(false);
    expect(folderMoveWouldCreateCycle("folder-a", ["root"])).toBe(false);
  });
});
