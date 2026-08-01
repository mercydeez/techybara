import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";

export default ts.config(
  js.configs.recommended,
  {
    // Type-aware linting on src/ only: test files JSON.parse fixtures and read
    // properties off the result, which is normal test code, not a bug — the
    // type-checked ruleset floods on that pattern. `tsc -p tsconfig.test.json`
    // (npm run typecheck) still type-checks tests; this just doesn't lint them
    // with the stricter any-tracking rules.
    files: ["src/**/*.ts"],
    extends: [...ts.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { project: "./tsconfig.json", tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ["test/**/*.ts"],
    extends: [...ts.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      // Tests parse untyped JSON fixtures (hook settings, receipts) and read
      // properties off the result — `any` there is the honest type, not a bug.
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  { ignores: ["dist/**", "node_modules/**"] },
);
