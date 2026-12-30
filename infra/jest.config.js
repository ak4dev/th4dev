module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.test.ts"],
  // TypeScript before JavaScript. Jest's own order is the reverse, so a
  // gitignored .js left beside a source by an old `tsc` run was what the
  // tests loaded, however long ago it was compiled.
  moduleFileExtensions: ["ts", "js", "json", "node"],
  transform: {
    "^.+\\.tsx?$": "ts-jest",
  },
};
