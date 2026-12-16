import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

// Feature-domain modules that own all Tauri IPC access.
const TAURI_GATEWAYS = [
  "src/lib/runtime.ts",
  "src/notes/api.ts",
  "src/categories/api.ts",
  "src/settings/api.ts",
  "src/app/runtime-api.ts",
  "src/clipboard/api.ts",
];

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**", "temp/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // Dependency direction: only the domain api/runtime gateways may talk
    // to Tauri; App.tsx (the composition root) is exempt for now.
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...TAURI_GATEWAYS, "src/App.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tauri-apps/*"],
              message:
                "只有各功能域的 api.ts / runtime.ts 可以 import @tauri-apps/*；请把 IPC 调用下沉到对应域的 api 模块。",
            },
          ],
        },
      ],
    },
  },
  {
    // Feature domains must not import each other; composition happens in App.
    files: ["src/notes/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../settings/*", "../categories/*", "../clipboard/*", "../app/*"],
              allowTypeImports: true,
              message: "功能域之间禁止互相 import；组合逻辑放 App 或提取共享模块。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/categories/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../settings/*", "../notes/*", "../clipboard/*", "../app/*"],
              allowTypeImports: true,
              message: "功能域之间禁止互相 import；组合逻辑放 App 或提取共享模块。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/settings/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../notes/*", "../categories/*", "../clipboard/*", "../app/*"],
              allowTypeImports: true,
              message: "功能域之间禁止互相 import；组合逻辑放 App 或提取共享模块。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/clipboard/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../notes/*", "../categories/*", "../settings/*", "../app/*"],
              allowTypeImports: true,
              message: "功能域之间禁止互相 import；组合逻辑放 App 或提取共享模块。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/app/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../notes/*", "../categories/*", "../settings/*", "../clipboard/*"],
              allowTypeImports: true,
              message: "功能域之间禁止互相 import；组合逻辑放 App 或提取共享模块。",
            },
          ],
        },
      ],
    },
  },
);
