import { expect, it } from "vitest";
import { accuracyLabel, searchSubjects, searchLessons, poolSize } from "./studyCatalog";

const bank = [
  { subject: "Math", count: 10, topics: [{ topic: "Algebra", count: 3 }] },
  { subject: "Physics", count: 7 },
];

it("counts the full selection independently of the visible search results", () => {
  expect(searchSubjects(bank, " ALG  math ")).toEqual([bank[0]]);
  expect(poolSize(bank, ["Math", "Physics"], { Math: ["Algebra"] })).toBe(10);
  expect(poolSize(bank, ["Math"], { Math: [] })).toBe(10);
  expect(poolSize(bank, ["Physics"], { Math: ["Algebra"] })).toBe(7);
  expect(poolSize(bank, ["Missing"], {})).toBe(0);
});

it("combines offline, subject and text filters without changing recommendation order", () => {
  const lessons = [
    { id: "b", title: "Binary search", subject: "CSE", topic: "Algorithms" },
    { id: "a", title: "Binary numbers", subject: "Math", topic: "Arithmetic" },
  ];
  const saved = new Set(["b"]);
  expect(searchLessons(lessons, " binary ", null, false, saved)).toEqual(lessons);
  expect(searchLessons(lessons, "binary ALGO", "CSE", true, saved)).toEqual([lessons[0]]);
  expect(searchLessons(lessons, "", "Math", true, saved)).toEqual([]);
  expect(searchLessons(lessons, "", null, false, saved)).toEqual(lessons);
});

it("keeps missing data distinct from a scored zero", () => {
  expect(accuracyLabel(null)).toBe("No answers");
  expect(accuracyLabel(0)).toBe("0%");
  expect(accuracyLabel(2 / 3)).toBe("67%");
});
